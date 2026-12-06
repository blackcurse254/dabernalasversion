import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { io } from 'socket.io-client';

const bootstrapSecret = 'disposable-security-test-bootstrap';
const password = 'disposable-manager-test-password';

async function startServer(t, env = {}) {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'test',
      DOTENV_CONFIG_PATH: '/dev/null',
      DATABASE_URL: '',
      AMOOT_TOKEN: '',
      ADMIN_PASSWORD: '',
      ADMIN_BOOTSTRAP_SECRET: bootstrapSecret,
      OTP_SECRET: 'disposable-security-test-session-signing-secret',
      ENABLE_TEST_OTP: 'true',
      ENABLE_TEST_PAYMENTS: 'true',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const exited = once(child, 'exit');
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  };
  t.after(stop);
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw new Error(output);
    if (await fetch(base + '/api/health').then((res) => res.ok, () => false)) {
      return { base, stop };
    }
    await delay(100);
  }
  throw new Error(output);
}

async function api(base, method, path, body, token, expected = 200) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(base + '/api' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  assert.equal(response.status, expected, `${method} ${path}: ${raw}`);
  return response.headers.get('content-type')?.includes('application/json') ? JSON.parse(raw) : raw;
}

async function makePlayer(base, phone) {
  const { previewCode } = await api(base, 'POST', '/auth/send-otp', { phone });
  assert.match(previewCode, /^\d{5}$/);
  return api(base, 'POST', '/auth/verify-otp', { phone, code: previewCode });
}

async function bootstrap(base) {
  const details = { name: 'Root', username: 'root', phone: '09120000100', password };
  await api(base, 'POST', '/admin/auth/bootstrap', details, undefined, 403);
  return api(base, 'POST', '/admin/auth/bootstrap', { ...details, bootstrapSecret });
}

function event(socket, name, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(name, handler);
      reject(new Error(`Timed out waiting for ${name}`));
    }, 3000);
    function handler(value) {
      if (!predicate(value)) return;
      clearTimeout(timeout);
      socket.off(name, handler);
      resolve(value);
    }
    socket.on(name, handler);
  });
}

async function connect(t, base, token) {
  const socket = io(base, { auth: { token }, autoConnect: false, reconnection: false });
  t.after(() => socket.disconnect());
  const connected = event(socket, 'connect');
  socket.connect();
  await connected;
  return socket;
}

test('OTP challenges require issuance, enforce a guess limit, and are single-use', async (t) => {
  const { base } = await startServer(t);
  const phone = '09120000201';
  await api(base, 'POST', '/auth/verify-otp', { phone, code: '12345' }, undefined, 400);
  const challenge = await api(base, 'POST', '/auth/send-otp', { phone });
  await api(base, 'POST', '/auth/send-otp', { phone }, undefined, 429);
  const wrongCode = challenge.previewCode === '10000' ? '10001' : '10000';
  for (let attempt = 0; attempt < 5; attempt++) {
    await api(base, 'POST', '/auth/verify-otp', { phone, code: wrongCode }, undefined, 400);
  }
  await api(base, 'POST', '/auth/verify-otp', { phone, code: challenge.previewCode }, undefined, 400);

  const secondPhone = '09120000202';
  const { previewCode } = await api(base, 'POST', '/auth/send-otp', { phone: secondPhone });
  const { token, user } = await api(base, 'POST', '/auth/verify-otp', { phone: secondPhone, code: previewCode });
  await api(base, 'POST', '/auth/verify-otp', { phone: secondPhone, code: previewCode }, undefined, 400);
  assert.equal((await api(base, 'GET', '/auth/me', undefined, token)).user.id, user.id);
  assert.equal((await api(base, 'GET', '/auth/me', undefined, token + 'é')).user, null);
  await api(base, 'GET', '/admin/overview', undefined, token, 401);
});

test('socket actions use the session and send cards and wallet updates privately', async (t) => {
  const { base } = await startServer(t);
  const player = await makePlayer(base, '09120000301');
  const other = await makePlayer(base, '09120000302');
  const root = await bootstrap(base);
  const { rooms: [room] } = await api(base, 'GET', '/rooms');
  const owner = await connect(t, base, player.token);
  const observer = await connect(t, base, other.token);
  const guest = await connect(t, base);

  const ownerJoined = event(owner, 'room:state');
  const observerJoined = event(observer, 'room:state');
  owner.emit('join:room', { roomId: room.id });
  observer.emit('join:room', { roomId: room.id });
  await Promise.all([ownerJoined, observerJoined]);

  const rejected = event(guest, 'error:message');
  guest.emit('buy:ticket', { roomId: room.id, count: 1 });
  await rejected;

  const balance = event(owner, 'user:balance_updated');
  const otherUpdates = [];
  observer.on('user:balance_updated', (update) => otherUpdates.push(update));
  await api(base, 'POST', `/admin/users/${player.user.id}/adjust-balance`,
    { type: 'credit', amount: 1_000_000 }, root.token);
  assert.equal((await balance).userId, player.user.id);

  const bought = event(owner, 'ticket:bought');
  const otherRoom = event(observer, 'room:state');
  owner.emit('buy:ticket', { roomId: room.id, count: 1, userId: other.user.id });
  const purchase = await bought;
  assert.equal(purchase.tickets[0].userId, player.user.id);
  assert.deepEqual((await otherRoom).tickets, []);
  assert.deepEqual((await api(base, 'GET', '/rooms')).rooms[0].tickets, []);
  assert.deepEqual(otherUpdates, []);

  const chat = event(owner, 'chat:broadcast');
  observer.emit('chat:message', { roomId: room.id, text: 'hello', userId: player.user.id });
  assert.equal((await chat).userId, other.user.id);

  const adminSnapshot = event(guest, 'admin:spectate_snapshot');
  guest.emit('admin:spectate_room', { roomId: room.id, token: root.token });
  assert.equal((await adminSnapshot).room.tickets[0].id, purchase.tickets[0].id);

  const disconnected = event(owner, 'disconnect');
  await api(base, 'POST', `/admin/users/${player.user.id}/toggle-ban`, {}, root.token);
  await disconnected;
  await api(base, 'GET', '/wallet/transactions', undefined, player.token, 401);
  await api(base, 'POST', `/admin/users/${player.user.id}/toggle-ban`, {}, root.token);
  await api(base, 'GET', '/wallet/transactions', undefined, player.token, 401);
});

test('admin permissions constrain delegation and account changes invalidate sessions', async (t) => {
  const { base } = await startServer(t);
  const root = await bootstrap(base);
  async function createManager(username, phone, permissions, token = root.token, expected = 200) {
    return api(base, 'POST', '/admin/managers', { name: username, username, phone, password, permissions }, token, expected);
  }
  const { manager } = await createManager('delegate', '09120000401', ['manage_admins']);
  const { manager: finance } = await createManager('finance', '09120000402', ['manage_users_wallet']);
  const { token } = await api(base, 'POST', '/admin/auth/login-password', { username: 'delegate', password });
  await createManager('higher', '09120000403', ['manage_users_wallet'], token, 403);
  await api(base, 'PUT', `/admin/managers/${finance.id}`, { password: 'changed-password' }, token, 403);
  await api(base, 'GET', '/admin/users', undefined, token, 403);
  const overview = await api(base, 'GET', '/admin/overview', undefined, token);
  assert.deepEqual(overview.recentTransactions, []);
  assert.ok(overview.rooms.every((room) => room.tickets.length === 0));
  await api(base, 'PUT', `/admin/managers/${manager.id}`, { password: 'changed-password' }, root.token);
  await api(base, 'GET', '/admin/overview', undefined, token, 401);
});

test('sandbox intent and withdrawal retries apply each balance change once', async (t) => {
  const { base } = await startServer(t);
  const { user, token } = await makePlayer(base, '09120000501');
  const other = await makePlayer(base, '09120000502');
  const root = await bootstrap(base);
  const { trackingCode } = await api(base, 'POST', '/wallet/deposit', { amount: 50000 }, token);
  async function verify(useToken, expected = 200) {
    return api(base, 'POST', '/wallet/deposit/verify', { trackingCode, amount: 90000, status: 'successful' }, useToken, expected);
  }
  await verify(other.token, 404);
  const results = await Promise.all([verify(token), verify(token)]);
  assert.equal(results[0].transaction.amount, 50000);
  assert.equal(results[1].transaction.id, results[0].transaction.id);
  assert.equal(results[1].balance, 50000);

  await api(base, 'PUT', '/admin/site/settings', { minWithdraw: 10000 }, root.token);
  const request = { amount: 20000, sheba: '1'.repeat(24), requestId: crypto.randomUUID() };
  const [first, second] = await Promise.all([
    api(base, 'POST', '/wallet/withdraw', request, token),
    api(base, 'POST', '/wallet/withdraw', request, token),
  ]);
  assert.equal(first.transaction.id, second.transaction.id);
  assert.equal(second.balance, 30000);
  const resolve = `/admin/transactions/${first.transaction.id}/resolve`;
  await api(base, 'POST', resolve, { decision: 'invalid' }, root.token, 400);
  const resolutions = await Promise.allSettled([
    api(base, 'POST', resolve, { decision: 'reject' }, root.token),
    api(base, 'POST', resolve, { decision: 'reject' }, root.token),
  ]);
  assert.equal(resolutions.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(resolutions.filter((result) => result.status === 'rejected').length, 1);
  await api(base, 'POST', '/wallet/withdraw', { ...request, amount: 25000 }, token, 409);
  assert.equal((await api(base, 'GET', '/auth/me', undefined, token)).user.balance, 50000);
  assert.equal((await api(base, 'GET', '/auth/me', undefined, token)).user.id, user.id);
});

test('ticket purchase retries return the original cards without charging twice', async (t) => {
  const { base } = await startServer(t);
  const { user, token } = await makePlayer(base, '09120000801');
  const root = await bootstrap(base);
  await api(base, 'POST', `/admin/users/${user.id}/adjust-balance`,
    { type: 'credit', amount: 100000 }, root.token);

  const { rooms } = await api(base, 'GET', '/rooms');
  const room = rooms.find((item) => item.id === 'room_5k');
  assert.ok(room);
  const socket = await connect(t, base, token);
  const joined = event(socket, 'room:state');
  socket.emit('join:room', { roomId: room.id });
  await joined;

  const requestId = crypto.randomUUID();
  const firstEvent = event(socket, 'ticket:bought', (value) => value.requestId === requestId);
  socket.emit('buy:ticket', { roomId: room.id, count: 1, requestId });
  const first = await firstEvent;
  assert.equal(first.tickets.length, 1);
  assert.equal(first.balance, 95000);

  const started = event(socket, 'room:state', (value) => value.status === 'playing');
  socket.emit('start:game_now', { roomId: room.id });
  await started;

  const replayEvent = event(socket, 'ticket:bought', (value) => value.requestId === requestId);
  socket.emit('buy:ticket', { roomId: room.id, count: 1, requestId });
  const replay = await replayEvent;
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.tickets.map((ticket) => ticket.id), first.tickets.map((ticket) => ticket.id));
  assert.equal(replay.balance, 95000);

  const conflict = event(socket, 'error:message', (value) => value.requestId === requestId);
  socket.emit('buy:ticket', { roomId: room.id, count: 2, requestId });
  assert.match((await conflict).message, /شناسه/);

  const wallet = await api(base, 'GET', '/wallet/transactions', undefined, token);
  assert.equal(wallet.transactions.filter((tx) => tx.type === 'card_purchase').length, 1);
  const snapshot = (await api(base, 'GET', '/rooms')).rooms.find((item) => item.id === room.id);
  assert.equal(snapshot.participants.reduce((sum, player) => sum + player.cardsCount, 0), 1);
});

test('wheel spin retries return the original result and apply one paid spin', async (t) => {
  const { base } = await startServer(t);
  const { user, token } = await makePlayer(base, '09120000802');
  const root = await bootstrap(base);
  await api(base, 'POST', `/admin/users/${user.id}/adjust-balance`,
    { type: 'credit', amount: 100000 }, root.token);

  const requestId = crypto.randomUUID();
  const request = { requestId };
  const [first, replay] = await Promise.all([
    api(base, 'POST', '/wheel/spin', request, token),
    api(base, 'POST', '/wheel/spin', request, token),
  ]);
  assert.deepEqual(replay.prize, first.prize);
  assert.equal(replay.user.balance, first.user.balance);
  assert.equal(replay.user.spinsLeft, first.user.spinsLeft);

  const wallet = await api(base, 'GET', '/wallet/transactions', undefined, token);
  assert.equal(wallet.transactions.filter((tx) => tx.type === 'wheel_purchase').length, 1);
  assert.ok(wallet.transactions.filter((tx) => tx.type === 'wheel_prize').length <= 1);
});

test('admin wallet adjustments are idempotent for the same request ID', async (t) => {
  const { base } = await startServer(t);
  const { user } = await makePlayer(base, '09120000803');
  const root = await bootstrap(base);
  const requestId = crypto.randomUUID();
  const adjustment = { type: 'credit', amount: 25000, note: 'test adjustment', requestId };

  const [first, replay] = await Promise.all([
    api(base, 'POST', `/admin/users/${user.id}/adjust-balance`, adjustment, root.token),
    api(base, 'POST', `/admin/users/${user.id}/adjust-balance`, adjustment, root.token),
  ]);
  assert.equal(first.transaction.id, replay.transaction.id);
  assert.equal(first.user.balance, 25000);
  assert.equal(replay.user.balance, 25000);

  await api(base, 'POST', `/admin/users/${user.id}/adjust-balance`,
    { ...adjustment, amount: 30000 }, root.token, 409);
});

test('winner credits are unique within a round and repeat in a new round', async (t) => {
  const { base } = await startServer(t);
  const { user, token } = await makePlayer(base, '09120000804');
  const root = await bootstrap(base);
  await api(base, 'POST', `/admin/users/${user.id}/adjust-balance`,
    { type: 'credit', amount: 100000 }, root.token);

  const roomId = 'room_5k';
  const socket = await connect(t, base, token);
  const joined = event(socket, 'room:state');
  socket.emit('join:room', { roomId });
  await joined;

  async function buyOne(requestId) {
    const bought = event(socket, 'ticket:bought', (value) => value.requestId === requestId);
    socket.emit('buy:ticket', { roomId, count: 1, requestId });
    await bought;
  }
  async function playRound() {
    await api(base, 'POST', `/admin/rooms/${roomId}/control`, { action: 'start_now' }, root.token);
    let snapshot;
    for (let draw = 0; draw < 90; draw++) {
      snapshot = (await api(base, 'GET', '/rooms')).rooms.find((room) => room.id === roomId);
      if (snapshot.status !== 'playing') break;
      await api(base, 'POST', `/admin/rooms/${roomId}/control`, { action: 'draw_next' }, root.token);
    }
    snapshot = (await api(base, 'GET', '/rooms')).rooms.find((room) => room.id === roomId);
    assert.equal(snapshot.status, 'ended');
    assert.ok(snapshot.winners.line1);
    assert.ok(snapshot.winners.line2);
    assert.ok(snapshot.winners.tombola);
    const prizes = (await api(base, 'GET', '/wallet/transactions', undefined, token))
      .transactions.filter((tx) => tx.type === 'game_prize');
    assert.equal(prizes.length % 3, 0);
    const roundPrizes = prizes.filter((tx) => tx.id.startsWith(`prize:${roomId}:${snapshot.roundId}:`));
    assert.equal(roundPrizes.length, 3);
    assert.equal(new Set(roundPrizes.map((tx) => tx.id)).size, 3);
    return { roundId: snapshot.roundId, prizeIds: roundPrizes.map((tx) => tx.id) };
  }

  const firstRequestId = crypto.randomUUID();
  await buyOne(firstRequestId);
  const firstRound = await playRound();
  await api(base, 'POST', `/admin/rooms/${roomId}/control`, { action: 'reset' }, root.token);

  const secondRequestId = crypto.randomUUID();
  await buyOne(secondRequestId);
  const secondRound = await playRound();
  assert.notEqual(secondRound.roundId, firstRound.roundId);
  assert.ok(firstRound.prizeIds.every((id) => !secondRound.prizeIds.includes(id)));

  const finalTransactions = (await api(base, 'GET', '/wallet/transactions', undefined, token))
    .transactions.filter((tx) => tx.type === 'game_prize');
  assert.equal(finalTransactions.length, 6);
});

test('room prizes scale with sold cards and stay fixed for the active round', async (t) => {
  const { base } = await startServer(t);
  const { user, token } = await makePlayer(base, '09120000701');
  const root = await bootstrap(base);
  await api(base, 'POST', `/admin/users/${user.id}/adjust-balance`,
    { type: 'credit', amount: 1_000_000 }, root.token);

  const initial = await api(base, 'GET', '/rooms');
  const room = initial.rooms.find((item) => item.id === 'room_5k');
  assert.ok(room);
  assert.equal(room.line1Prize, 0);
  assert.equal(room.tombolaPrize, 0);
  assert.equal(room.baseLine1Prize, 12_750);
  assert.equal(room.baseTombolaPrize, 114_750);

  const socket = await connect(t, base, token);
  const joined = event(socket, 'room:state');
  socket.emit('join:room', { roomId: room.id });
  await joined;

  async function buyCards(count) {
    const bought = event(socket, 'ticket:bought');
    socket.emit('buy:ticket', { roomId: room.id, count });
    await bought;
    const snapshot = await api(base, 'GET', '/rooms');
    return snapshot.rooms.find((item) => item.id === room.id);
  }

  let current = await buyCards(1);
  assert.equal(current.line1Prize, 425);
  assert.equal(current.tombolaPrize, 3_825);
  assert.equal(current.line1Prize + current.tombolaPrize, 4_250);

  current = await buyCards(6);
  current = await buyCards(3);
  assert.equal(current.participants.reduce((sum, player) => sum + player.cardsCount, 0), 10);
  assert.equal(current.line1Prize, 4_250);
  assert.equal(current.tombolaPrize, 38_250);
  assert.equal(current.line1Prize + current.tombolaPrize, 42_500);

  const started = event(socket, 'room:state', (state) => state.status === 'playing');
  socket.emit('start:game_now', { roomId: room.id });
  await started;

  await api(base, 'PUT', `/admin/rooms/${room.id}`,
    { line1Prize: 6_000, tombolaPrize: 54_000 }, root.token);
  let locked = (await api(base, 'GET', '/rooms')).rooms.find((item) => item.id === room.id);
  assert.equal(locked.line1Prize, 4_250);
  assert.equal(locked.tombolaPrize, 38_250);
  assert.equal(locked.baseLine1Prize, 6_000);
  assert.equal(locked.baseTombolaPrize, 54_000);

  await api(base, 'POST', `/admin/rooms/${room.id}/control`, { action: 'reset' }, root.token);
  current = (await api(base, 'GET', '/rooms')).rooms.find((item) => item.id === room.id);
  assert.equal(current.line1Prize, 0);
  assert.equal(current.tombolaPrize, 0);

  current = await buyCards(1);
  assert.equal(current.line1Prize, 200);
  assert.equal(current.tombolaPrize, 1_800);

  await api(base, 'PUT', `/admin/rooms/${room.id}`,
    { line1Prize: 100_000, tombolaPrize: 100_000 }, root.token, 400);
});

test('PostgreSQL persists wallet changes across restart', { skip: !process.env.SECURITY_TEST_DATABASE_URL }, async (t) => {
  const database = new URL(process.env.SECURITY_TEST_DATABASE_URL);
  assert.equal(database.hostname, '127.0.0.1', 'Use a disposable local PostgreSQL database.');
  const env = { DATABASE_URL: database.href, ENABLE_TEST_PAYMENTS: 'false' };
  const first = await startServer(t, env);
  await assert.rejects(startServer(t, env), /Another instance owns the application state/);
  const { user, token } = await makePlayer(first.base, '09120000601');
  const root = await bootstrap(first.base);
  await api(first.base, 'POST', '/wallet/deposit', { amount: 50000 }, token, 503);
  await api(first.base, 'POST', '/wallet/deposit/verify', { status: 'successful' }, token, 503);
  await api(first.base, 'POST', `/admin/users/${user.id}/adjust-balance`, { type: 'credit', amount: 40000 }, root.token);
  await api(first.base, 'PUT', '/admin/site/settings', { minWithdraw: 10000 }, root.token);
  const request = { amount: 20000, sheba: '2'.repeat(24), requestId: crypto.randomUUID() };
  const withdrawal = await api(first.base, 'POST', '/wallet/withdraw', request, token);
  const adjustment = {
    type: 'credit',
    amount: 10000,
    note: 'persisted idempotency check',
    requestId: crypto.randomUUID(),
  };
  const firstAdjustment = await api(
    first.base,
    'POST',
    `/admin/users/${user.id}/adjust-balance`,
    adjustment,
    root.token,
  );
  await first.stop();

  const second = await startServer(t, { ...env, NODE_ENV: 'production', ENABLE_TEST_OTP: 'true' });
  await api(second.base, 'POST', '/auth/send-otp', { phone: '09120000602' }, undefined, 503);
  await api(second.base, 'POST', '/wallet/deposit/verify', { status: 'successful' }, token, 503);
  const adjustmentReplay = await api(
    second.base,
    'POST',
    `/admin/users/${user.id}/adjust-balance`,
    adjustment,
    root.token,
  );
  assert.equal(adjustmentReplay.transaction.id, firstAdjustment.transaction.id);
  assert.equal(adjustmentReplay.user.balance, 30000);

  const replay = await api(second.base, 'POST', '/wallet/withdraw', request, token);
  assert.equal(replay.balance, 30000);
  assert.equal(replay.transaction.id, withdrawal.transaction.id);
  const list = await api(second.base, 'GET', '/wallet/transactions', undefined, token);
  assert.equal(list.transactions.length, 3);
});
