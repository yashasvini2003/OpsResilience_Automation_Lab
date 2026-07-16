import express from 'express';
import cors from 'cors';
import defaultDb from './db.js';
import { ingestOperationalMessage, runDrExercise } from './automation.js';

const nowISO = () => new Date().toISOString();
const ALLOWED_STATUSES = ['Open', 'In Progress', 'Resolved'];

function integerLimit(value, fallback = 20, maximum = 100) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, maximum);
}

export function createApp(db = defaultDb) {
  const app = express();

  app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/incidents', (req, res) => {
    const { status, severity, serverName, serviceName } = req.query;
    let query = 'SELECT * FROM incidents WHERE 1=1';
    const params = [];

    if (status) {
      query += ' AND status = ?';
      params.push(status);
    }
    if (severity) {
      query += ' AND severity = ?';
      params.push(severity);
    }
    if (serverName) {
      query += ' AND server_name = ?';
      params.push(serverName);
    }
    if (serviceName) {
      query += ' AND service_name = ?';
      params.push(serviceName);
    }

    query += ' ORDER BY datetime(created_at) DESC';
    res.json(db.prepare(query).all(...params));
  });

  app.post('/api/incidents', (req, res) => {
    const { serverName, severity, description, changeSuggested = 0 } = req.body;
    if (!serverName || !severity) {
      return res.status(400).json({ error: 'serverName and severity are required' });
    }

    const result = db.prepare(`
      INSERT INTO incidents
        (server_name, severity, status, description, created_at, change_suggested)
      VALUES (?, ?, 'Open', ?, ?, ?)
    `).run(
      String(serverName).slice(0, 80),
      String(severity).slice(0, 20),
      String(description || '').slice(0, 500),
      nowISO(),
      changeSuggested ? 1 : 0
    );

    return res.status(201).json(
      db.prepare('SELECT * FROM incidents WHERE id = ?').get(result.lastInsertRowid)
    );
  });

  app.patch('/api/incidents/:id', (req, res) => {
    const { status } = req.body;
    if (!ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${ALLOWED_STATUSES.join(', ')}` });
    }

    const existing = db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    const resolvedAt = status === 'Resolved' ? nowISO() : null;
    db.prepare(`
      UPDATE incidents SET status = ?, resolved_at = ? WHERE id = ?
    `).run(status, resolvedAt, req.params.id);
    return res.json(db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id));
  });

  app.get('/api/services', (_req, res) => {
    res.json(db.prepare(`
      SELECT * FROM monitored_services ORDER BY service_name
    `).all());
  });

  app.get('/api/messages', (req, res) => {
    const limit = integerLimit(req.query.limit);
    res.json(db.prepare(`
      SELECT * FROM operational_messages ORDER BY id DESC LIMIT ?
    `).all(limit));
  });

  app.get('/api/actions', (req, res) => {
    const limit = integerLimit(req.query.limit);
    res.json(db.prepare(`
      SELECT * FROM automation_actions ORDER BY id DESC LIMIT ?
    `).all(limit));
  });

  app.post('/api/messages', (req, res, next) => {
    try {
      const result = ingestOperationalMessage(db, req.body);
      return res.status(201).json(result);
    } catch (error) {
      return next(error);
    }
  });

  app.post('/api/simulations/failure', (req, res, next) => {
    try {
      const { serviceName, recoveryMode = 'restart' } = req.body;
      const service = db.prepare(`
        SELECT * FROM monitored_services WHERE service_name = ?
      `).get(serviceName);
      if (!service) {
        return res.status(404).json({ error: 'Monitored service not found' });
      }

      const scenarioMessages = {
        restart: `OPS1001E ${serviceName} heartbeat missed; automated restart requested`,
        failover: `OPS2001A ${serviceName} unavailable; restart validation failed`,
        escalate: `OPS3001W ${serviceName} degraded; recovery blocked by safety policy`
      };
      if (!scenarioMessages[recoveryMode]) {
        return res.status(400).json({ error: 'recoveryMode must be restart, failover, or escalate' });
      }

      const result = ingestOperationalMessage(db, {
        rawMessage: scenarioMessages[recoveryMode],
        serviceName,
        sourceNode: service.active_node,
        severity: recoveryMode === 'failover' ? 'Critical' : 'High',
        recoveryMode
      });
      return res.status(201).json(result);
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/dr-exercises', (req, res) => {
    const limit = integerLimit(req.query.limit, 10, 50);
    res.json(db.prepare(`
      SELECT * FROM dr_exercises ORDER BY id DESC LIMIT ?
    `).all(limit));
  });

  app.post('/api/dr-exercises', (req, res, next) => {
    try {
      const exercise = runDrExercise(db, req.body);
      return res.status(201).json(exercise);
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/stats', (_req, res) => {
    const totalIncidents = db.prepare('SELECT COUNT(*) AS count FROM incidents').get().count;
    const openIncidents = db.prepare(
      "SELECT COUNT(*) AS count FROM incidents WHERE status != 'Resolved'"
    ).get().count;
    const resolvedIncidents = db.prepare(
      "SELECT COUNT(*) AS count FROM incidents WHERE status = 'Resolved'"
    ).get().count;

    const bySeverity = Object.fromEntries(
      db.prepare(`
        SELECT severity, COUNT(*) AS count FROM incidents GROUP BY severity
      `).all().map((row) => [row.severity, row.count])
    );

    const resolutionRows = db.prepare(`
      SELECT created_at, resolved_at FROM incidents WHERE resolved_at IS NOT NULL
    `).all();
    const mttrHours = resolutionRows.length === 0
      ? null
      : Number((resolutionRows.reduce((total, row) => (
        total + (new Date(row.resolved_at) - new Date(row.created_at))
      ), 0) / resolutionRows.length / 3_600_000).toFixed(3));

    const incidentsPerDay = db.prepare(`
      SELECT DATE(created_at) AS day, COUNT(*) AS count
      FROM incidents
      GROUP BY DATE(created_at)
      ORDER BY day DESC
      LIMIT 7
    `).all().reverse();

    const recoveryActions = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN outcome = 'Succeeded' THEN 1 ELSE 0 END) AS succeeded
      FROM automation_actions
      WHERE action_type IN ('RESTART_SERVICE', 'FAILOVER_TO_STANDBY', 'DR_FAILOVER', 'DR_FAILBACK')
    `).get();
    const automationSuccessRate = recoveryActions.total
      ? Number(((recoveryActions.succeeded / recoveryActions.total) * 100).toFixed(1))
      : null;
    const passedDrExercises = db.prepare(`
      SELECT COUNT(*) AS count FROM dr_exercises WHERE validation_status = 'Passed'
    `).get().count;
    const healthyServices = db.prepare(`
      SELECT COUNT(*) AS count FROM monitored_services WHERE status = 'Healthy'
    `).get().count;

    res.json({
      totalIncidents,
      openIncidents,
      resolvedIncidents,
      bySeverity,
      mttrHours,
      incidentsPerDay,
      recoveryActions: recoveryActions.total,
      automationSuccessRate,
      passedDrExercises,
      healthyServices
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'ops-resilience-api', timestamp: nowISO() });
  });

  app.use((error, _req, res, _next) => {
    const isInputError = /required|Unknown monitored service|recoveryMode/i.test(error.message);
    res.status(isInputError ? 400 : 500).json({ error: error.message });
  });

  return app;
}
