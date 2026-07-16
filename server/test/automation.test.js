import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/db.js';
import {
  classifyMessage,
  ingestOperationalMessage,
  parseMessageId,
  runDrExercise
} from '../src/automation.js';

function withDatabase(run) {
  const db = createDatabase(':memory:');
  try {
    run(db);
  } finally {
    db.close();
  }
}

test('classifies operational messages and extracts a message identifier', () => {
  assert.equal(classifyMessage('OPS1001E heartbeat missed'), 'High');
  assert.equal(classifyMessage('OPS1002A subsystem unavailable'), 'Critical');
  assert.equal(parseMessageId('OPS1001E heartbeat missed'), 'OPS1001E');
  assert.equal(parseMessageId('message without an identifier'), 'OPS0000I');
});

test('restart policy resolves an incident and records auditable actions', () => {
  withDatabase((db) => {
    const result = ingestOperationalMessage(db, {
      rawMessage: 'OPS1001E payments-mq heartbeat missed',
      serviceName: 'payments-mq',
      sourceNode: 'tor-z01',
      severity: 'High',
      recoveryMode: 'restart'
    });

    assert.equal(result.incident.status, 'Resolved');
    assert.equal(result.incident.automation_status, 'Recovered automatically by restart policy');
    assert.deepEqual(
      result.actions.map((action) => action.action_type),
      ['HEALTH_CHECK', 'RESTART_SERVICE']
    );
    assert.equal(result.actions.at(-1).outcome, 'Succeeded');

    const service = db.prepare(`
      SELECT * FROM monitored_services WHERE service_name = 'payments-mq'
    `).get();
    assert.equal(service.status, 'Healthy');
    assert.equal(service.active_node, service.primary_node);
    assert.equal(service.recovery_count, 1);
  });
});

test('failed restart activates standby and resolves the incident', () => {
  withDatabase((db) => {
    const result = ingestOperationalMessage(db, {
      rawMessage: 'OPS2001A batch-scheduler unavailable',
      serviceName: 'batch-scheduler',
      sourceNode: 'tor-z03',
      severity: 'Critical',
      recoveryMode: 'failover'
    });

    assert.equal(result.incident.status, 'Resolved');
    assert.equal(result.incident.automation_status, 'Recovered automatically by failover policy');
    assert.equal(result.actions.at(-1).action_type, 'FAILOVER_TO_STANDBY');
    assert.equal(result.actions.at(-1).outcome, 'Succeeded');

    const service = db.prepare(`
      SELECT * FROM monitored_services WHERE service_name = 'batch-scheduler'
    `).get();
    assert.equal(service.active_node, service.standby_node);
    assert.equal(service.status, 'Healthy');
  });
});

test('safety policy escalates without executing recovery', () => {
  withDatabase((db) => {
    const result = ingestOperationalMessage(db, {
      rawMessage: 'OPS3001W system-alerting degraded',
      serviceName: 'system-alerting',
      sourceNode: 'tor-z05',
      severity: 'High',
      recoveryMode: 'escalate'
    });

    assert.equal(result.incident.status, 'In Progress');
    assert.equal(result.incident.automation_status, 'Escalated safely');
    assert.equal(result.actions.at(-1).action_type, 'ESCALATE');
  });
});

test('DR exercise validates recovery objectives and performs failback', () => {
  withDatabase((db) => {
    const before = db.prepare(`
      SELECT * FROM monitored_services WHERE service_name = 'payments-mq'
    `).get();
    const exercise = runDrExercise(db, {
      serviceName: 'payments-mq',
      rtoTargetSeconds: 30,
      rpoTargetSeconds: 5
    });
    const after = db.prepare(`
      SELECT * FROM monitored_services WHERE service_name = 'payments-mq'
    `).get();

    assert.equal(exercise.validation_status, 'Passed');
    assert.equal(exercise.failback_status, 'Passed');
    assert.ok(exercise.achieved_rto_seconds <= exercise.rto_target_seconds);
    assert.ok(exercise.achieved_rpo_seconds <= exercise.rpo_target_seconds);
    assert.equal(after.active_node, before.active_node);

    const actionTypes = db.prepare(`
      SELECT action_type FROM automation_actions ORDER BY id
    `).all().map((row) => row.action_type);
    assert.deepEqual(actionTypes, ['DR_FAILOVER', 'DR_FAILBACK']);
  });
});
