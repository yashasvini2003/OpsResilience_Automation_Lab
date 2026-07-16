import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db.js';

test('HTTP API runs a failover scenario and DR exercise end to end', async () => {
  const db = createDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthResponse = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthResponse.status, 200);
    assert.equal((await healthResponse.json()).status, 'ok');

    const failoverResponse = await fetch(`${baseUrl}/api/simulations/failure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serviceName: 'batch-scheduler',
        recoveryMode: 'failover'
      })
    });
    assert.equal(failoverResponse.status, 201);
    const failover = await failoverResponse.json();
    assert.equal(failover.incident.status, 'Resolved');
    assert.equal(failover.actions.at(-1).action_type, 'FAILOVER_TO_STANDBY');

    const drResponse = await fetch(`${baseUrl}/api/dr-exercises`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceName: 'payments-mq' })
    });
    assert.equal(drResponse.status, 201);
    assert.equal((await drResponse.json()).validation_status, 'Passed');

    const statsResponse = await fetch(`${baseUrl}/api/stats`);
    const stats = await statsResponse.json();
    assert.equal(stats.totalIncidents, 1);
    assert.equal(stats.passedDrExercises, 1);
    assert.equal(stats.automationSuccessRate, 75);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    db.close();
  }
});
