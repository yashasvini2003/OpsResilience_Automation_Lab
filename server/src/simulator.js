import db from './db.js';
import { ingestOperationalMessage } from './automation.js';

const scenarios = [
  {
    serviceName: 'payments-mq',
    rawMessage: 'OPS4101W payments-mq queue depth threshold exceeded',
    severity: 'Medium',
    recoveryMode: 'restart'
  },
  {
    serviceName: 'batch-scheduler',
    rawMessage: 'OPS4201E batch-scheduler heartbeat missed during batch window',
    severity: 'High',
    recoveryMode: 'restart'
  },
  {
    serviceName: 'system-alerting',
    rawMessage: 'OPS4301A system-alerting unavailable after restart validation',
    severity: 'Critical',
    recoveryMode: 'failover'
  },
  {
    serviceName: 'payments-mq',
    rawMessage: 'OPS4100I payments-mq health check complete',
    severity: 'Low',
    recoveryMode: 'restart'
  }
];

function randomElement(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function generateOperationalEvent() {
  const scenario = randomElement(scenarios);
  const service = db.prepare(`
    SELECT * FROM monitored_services WHERE service_name = ?
  `).get(scenario.serviceName);

  const result = ingestOperationalMessage(db, {
    ...scenario,
    sourceNode: service.active_node
  });
  const outcome = result.incident
    ? `${result.incident.severity} incident ${result.incident.id} processed`
    : 'informational health event recorded';
  console.log(`[Simulator] ${scenario.serviceName}: ${outcome}`);
}

console.log('Starting operational event simulator. Press Ctrl+C to stop.');
generateOperationalEvent();
setInterval(generateOperationalEvent, 12_000);
