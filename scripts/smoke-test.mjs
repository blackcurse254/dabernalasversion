import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const port = 43127;
const baseUrl = process.argv[2] || process.env.SMOKE_TEST_BASE_URL;
if (baseUrl) {
  const base = baseUrl.replace(/\/+$/, '');
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', database: 'connected' });

  const rooms = await fetch(`${base}/api/rooms`);
  assert.equal(rooms.status, 200);
  const body = await rooms.json();
  assert.ok(Array.isArray(body.rooms) && body.rooms.length > 0);

  const socket = await fetch(`${base}/socket.io/?EIO=4&transport=polling&t=${Date.now()}`, {
    headers: { Origin: new URL(base).origin },
  });
  assert.equal(socket.status, 200);
  assert.match(await socket.text(), /^0\{/);

  console.log('Smoke test passed: production health, database, rooms, and Socket.IO are responding.');
} else {
  const server = spawn(
    process.execPath,
    ['--import', 'tsx', 'server.ts'],
    {
      env: { ...process.env, NODE_ENV: 'development', PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let serverOutput = '';
  server.stdout.setEncoding('utf8').on('data', (chunk) => { serverOutput += chunk; });
  server.stderr.setEncoding('utf8').on('data', (chunk) => { serverOutput += chunk; });

  try {
    let health;
    for (let attempt = 0; attempt < 40; attempt++) {
      if (server.exitCode !== null) throw new Error(`Server exited before starting:\n${serverOutput}`);
      try {
        health = await fetch(`http://127.0.0.1:${port}/api/health`);
        break;
      } catch {
        await delay(250);
      }
    }

    assert.ok(health, `Server did not start:\n${serverOutput}`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'degraded', database: 'not_configured' });

    const rooms = await fetch(`http://127.0.0.1:${port}/api/rooms`);
    assert.equal(rooms.status, 200);
    const body = await rooms.json();
    assert.ok(Array.isArray(body.rooms) && body.rooms.length > 0);

    const socket = await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&t=${Date.now()}`, {
      headers: { Origin: `http://127.0.0.1:${port}` },
    });
    assert.equal(socket.status, 200);
    assert.match(await socket.text(), /^0\{/);

    console.log('Smoke test passed: API health, room listing, and Socket.IO are responding.');
  } finally {
    server.kill();
    await Promise.race([
      new Promise((resolve) => server.once('exit', resolve)),
      delay(5000).then(() => { throw new Error('Server did not exit after the smoke test.'); }),
    ]);
  }
}
