const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

const MESSAGE_RULES = [
  { pattern: /security|unauthorized|integrity/i, severity: 'Critical' },
  { pattern: /unavailable|outage|failover|critical/i, severity: 'Critical' },
  { pattern: /abend|heartbeat missed|timeout|high cpu|queue depth/i, severity: 'High' },
  { pattern: /degraded|threshold|retry|warning/i, severity: 'Medium' },
  { pattern: /recovered|healthy|started|complete/i, severity: 'Low' }
];

const nowISO = () => new Date().toISOString();

function durationMs(startedAt) {
  return Math.max(1, Date.now() - new Date(startedAt).getTime());
}

export function classifyMessage(rawMessage, requestedSeverity) {
  if (requestedSeverity && SEVERITIES.includes(requestedSeverity)) {
    return requestedSeverity;
  }

  const matchedRule = MESSAGE_RULES.find((rule) => rule.pattern.test(rawMessage));
  return matchedRule?.severity ?? 'Medium';
}

export function parseMessageId(rawMessage) {
  const firstToken = rawMessage.trim().split(/\s+/)[0];
  return /^[A-Z][A-Z0-9]{4,11}$/.test(firstToken) ? firstToken : 'OPS0000I';
}

function requireService(db, serviceName) {
  const service = db
    .prepare('SELECT * FROM monitored_services WHERE service_name = ?')
    .get(serviceName);
  if (!service) {
    throw new Error(`Unknown monitored service: ${serviceName}`);
  }
  return service;
}

function recordAction(db, {
  incidentId,
  serviceName,
  actionType,
  policyName,
  outcome,
  startedAt,
  details
}) {
  const completedAt = nowISO();
  const result = db.prepare(`
    INSERT INTO automation_actions
      (incident_id, service_name, action_type, policy_name, outcome,
       started_at, completed_at, duration_ms, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    incidentId ?? null,
    serviceName,
    actionType,
    policyName,
    outcome,
    startedAt,
    completedAt,
    durationMs(startedAt),
    details
  );

  return db.prepare('SELECT * FROM automation_actions WHERE id = ?').get(result.lastInsertRowid);
}

function resolveIncident(db, incidentId, automationStatus) {
  db.prepare(`
    UPDATE incidents
    SET status = 'Resolved', resolved_at = ?, automation_status = ?
    WHERE id = ?
  `).run(nowISO(), automationStatus, incidentId);
}

function createIncident(db, {
  sourceNode,
  severity,
  rawMessage,
  messageId,
  serviceName
}) {
  const result = db.prepare(`
    INSERT INTO incidents
      (server_name, severity, status, description, created_at, change_suggested,
       message_id, service_name, automation_status)
    VALUES (?, ?, 'Open', ?, ?, ?, ?, ?, 'Policy evaluation started')
  `).run(
    sourceNode,
    severity,
    rawMessage,
    nowISO(),
    ['High', 'Critical'].includes(severity) ? 1 : 0,
    messageId,
    serviceName
  );
  return Number(result.lastInsertRowid);
}

export function ingestOperationalMessage(db, {
  rawMessage,
  serviceName,
  sourceNode,
  severity: requestedSeverity,
  recoveryMode = 'restart'
}) {
  if (!rawMessage?.trim()) {
    throw new Error('rawMessage is required');
  }
  if (!['restart', 'failover', 'escalate'].includes(recoveryMode)) {
    throw new Error('recoveryMode must be restart, failover, or escalate');
  }

  const service = requireService(db, serviceName);
  const activeSource = sourceNode || service.active_node;
  const severity = classifyMessage(rawMessage, requestedSeverity);
  const messageId = parseMessageId(rawMessage);
  const messageCreatedAt = nowISO();

  const workflow = db.transaction(() => {
    const messageResult = db.prepare(`
      INSERT INTO operational_messages
        (message_id, service_name, source_node, severity, raw_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(messageId, serviceName, activeSource, severity, rawMessage, messageCreatedAt);

    // Informational messages are retained for observability without opening incidents.
    if (severity === 'Low') {
      db.prepare(`
        UPDATE monitored_services
        SET last_heartbeat = ?, status = 'Healthy'
        WHERE service_name = ?
      `).run(messageCreatedAt, serviceName);
      return {
        messageId: Number(messageResult.lastInsertRowid),
        incident: null,
        actions: []
      };
    }

    const incidentId = createIncident(db, {
      sourceNode: activeSource,
      severity,
      rawMessage,
      messageId,
      serviceName
    });
    const actions = [];

    db.prepare(`
      UPDATE monitored_services
      SET status = 'Degraded', last_heartbeat = ?
      WHERE service_name = ?
    `).run(messageCreatedAt, serviceName);

    const checkStartedAt = nowISO();
    actions.push(recordAction(db, {
      incidentId,
      serviceName,
      actionType: 'HEALTH_CHECK',
      policyName: 'OPS-ALERT-001',
      outcome: 'Failed',
      startedAt: checkStartedAt,
      details: `Health check confirmed ${serviceName} was degraded on ${activeSource}.`
    }));

    if (recoveryMode === 'escalate') {
      const escalationStartedAt = nowISO();
      actions.push(recordAction(db, {
        incidentId,
        serviceName,
        actionType: 'ESCALATE',
        policyName: 'OPS-ALERT-001',
        outcome: 'Manual intervention required',
        startedAt: escalationStartedAt,
        details: 'Automation stopped at the configured safety boundary and escalated the incident.'
      }));
      db.prepare(`
        UPDATE incidents
        SET status = 'In Progress', automation_status = 'Escalated safely'
        WHERE id = ?
      `).run(incidentId);
    } else {
      const restartStartedAt = nowISO();
      const restartSucceeded = recoveryMode === 'restart';
      actions.push(recordAction(db, {
        incidentId,
        serviceName,
        actionType: 'RESTART_SERVICE',
        policyName: 'OPS-RECOVERY-001',
        outcome: restartSucceeded ? 'Succeeded' : 'Failed',
        startedAt: restartStartedAt,
        details: restartSucceeded
          ? `Simulation adapter restarted ${serviceName} on ${activeSource}.`
          : `Restart validation failed on ${activeSource}; failover policy was activated.`
      }));

      if (restartSucceeded) {
        db.prepare(`
          UPDATE monitored_services
          SET status = 'Healthy', last_recovery_at = ?, recovery_count = recovery_count + 1
          WHERE service_name = ?
        `).run(nowISO(), serviceName);
        resolveIncident(db, incidentId, 'Recovered automatically by restart policy');
      } else {
        const failoverStartedAt = nowISO();
        db.prepare(`
          UPDATE monitored_services
          SET active_node = standby_node,
              status = 'Healthy',
              last_recovery_at = ?,
              recovery_count = recovery_count + 1
          WHERE service_name = ?
        `).run(nowISO(), serviceName);
        actions.push(recordAction(db, {
          incidentId,
          serviceName,
          actionType: 'FAILOVER_TO_STANDBY',
          policyName: 'OPS-RECOVERY-002',
          outcome: 'Succeeded',
          startedAt: failoverStartedAt,
          details: `Simulation adapter moved the active role from ${activeSource} to ${service.standby_node}.`
        }));
        resolveIncident(db, incidentId, 'Recovered automatically by failover policy');
      }
    }

    return {
      messageId: Number(messageResult.lastInsertRowid),
      incident: db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId),
      actions
    };
  });

  return workflow();
}

export function runDrExercise(db, {
  serviceName,
  rtoTargetSeconds = 30,
  rpoTargetSeconds = 5,
  simulateValidationFailure = false
}) {
  const service = requireService(db, serviceName);
  const startedAt = nowISO();
  const originalActiveNode = service.active_node;
  const recoveryNode = originalActiveNode === service.primary_node
    ? service.standby_node
    : service.primary_node;

  const exercise = db.transaction(() => {
    const failoverStartedAt = nowISO();
    db.prepare(`
      UPDATE monitored_services
      SET active_node = ?, status = ?, last_recovery_at = ?
      WHERE service_name = ?
    `).run(
      recoveryNode,
      simulateValidationFailure ? 'Degraded' : 'Healthy',
      nowISO(),
      serviceName
    );

    const achievedRtoSeconds = durationMs(startedAt) / 1000;
    const achievedRpoSeconds = simulateValidationFailure ? rpoTargetSeconds + 1 : 0;
    const validationPassed = !simulateValidationFailure
      && achievedRtoSeconds <= rtoTargetSeconds
      && achievedRpoSeconds <= rpoTargetSeconds;

    recordAction(db, {
      serviceName,
      actionType: 'DR_FAILOVER',
      policyName: 'DR-EXERCISE-001',
      outcome: validationPassed ? 'Succeeded' : 'Validation failed',
      startedAt: failoverStartedAt,
      details: `Exercise moved ${serviceName} from ${originalActiveNode} to ${recoveryNode}.`
    });

    const failbackStartedAt = nowISO();
    db.prepare(`
      UPDATE monitored_services
      SET active_node = ?, status = 'Healthy', last_heartbeat = ?
      WHERE service_name = ?
    `).run(originalActiveNode, nowISO(), serviceName);

    recordAction(db, {
      serviceName,
      actionType: 'DR_FAILBACK',
      policyName: 'DR-EXERCISE-001',
      outcome: 'Succeeded',
      startedAt: failbackStartedAt,
      details: `Controlled failback restored ${originalActiveNode} as the active node.`
    });

    const completedAt = nowISO();
    const result = db.prepare(`
      INSERT INTO dr_exercises
        (service_name, primary_node, recovery_node, started_at, completed_at,
         rto_target_seconds, achieved_rto_seconds, rpo_target_seconds,
         achieved_rpo_seconds, validation_status, failback_status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Passed', ?)
    `).run(
      serviceName,
      originalActiveNode,
      recoveryNode,
      startedAt,
      completedAt,
      rtoTargetSeconds,
      achievedRtoSeconds,
      rpoTargetSeconds,
      achievedRpoSeconds,
      validationPassed ? 'Passed' : 'Failed',
      validationPassed
        ? 'Health, active-node, RTO and RPO checks passed in the simulation adapter.'
        : 'The exercise intentionally failed validation to demonstrate exception reporting.'
    );

    return db.prepare('SELECT * FROM dr_exercises WHERE id = ?').get(result.lastInsertRowid);
  });

  return exercise();
}
