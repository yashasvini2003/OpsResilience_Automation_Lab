import db from './db.js';
import { ingestOperationalMessage, runDrExercise } from './automation.js';

const reset = db.transaction(() => {
  db.prepare('DELETE FROM automation_actions').run();
  db.prepare('DELETE FROM operational_messages').run();
  db.prepare('DELETE FROM dr_exercises').run();
  db.prepare('DELETE FROM changes').run();
  db.prepare('DELETE FROM incidents').run();
  db.prepare(`
    UPDATE monitored_services
    SET active_node = primary_node,
        status = 'Healthy',
        last_heartbeat = ?,
        last_recovery_at = NULL,
        recovery_count = 0
  `).run(new Date().toISOString());
});

reset();

ingestOperationalMessage(db, {
  rawMessage: 'OPS1001E payments-mq heartbeat missed; automated restart requested',
  serviceName: 'payments-mq',
  sourceNode: 'tor-z01',
  severity: 'High',
  recoveryMode: 'restart'
});

ingestOperationalMessage(db, {
  rawMessage: 'OPS2001A batch-scheduler unavailable; restart validation failed',
  serviceName: 'batch-scheduler',
  sourceNode: 'tor-z03',
  severity: 'Critical',
  recoveryMode: 'failover'
});

ingestOperationalMessage(db, {
  rawMessage: 'OPS3001W system-alerting degraded; recovery blocked by safety policy',
  serviceName: 'system-alerting',
  sourceNode: 'tor-z05',
  severity: 'High',
  recoveryMode: 'escalate'
});

runDrExercise(db, { serviceName: 'payments-mq' });

console.log('Seeded monitored services, automation actions, incidents and a DR exercise.');
