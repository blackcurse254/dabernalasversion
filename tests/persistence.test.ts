import assert from 'node:assert/strict';
import test from 'node:test';
import { createStatePersistence, PersistedState, StateStore } from '../src/server/persistence';

function createMemoryStore() {
  let state: PersistedState | null = null;
  const store: StateStore = {
    async load() {
      return state;
    },
    async save(nextState) {
      state = structuredClone(nextState);
    },
  };
  return store;
}

test('saves and restores the complete application snapshot', async () => {
  const store = createMemoryStore();
  const persistence = createStatePersistence(store);
  const state: PersistedState = {
    schemaVersion: 1,
    users: [{ id: 'user-1', balance: 1250 }],
    transactions: [{ id: 'tx-1', amount: 250 }],
    admins: [{ id: 'admin-1' }],
    processedDepositCodes: ['deposit-1'],
    roomChats: [['room-1', [{ id: 'message-1' }]]],
    siteSettings: { siteTitle: 'Deberna' },
    rooms: [{ id: 'room-1', status: 'playing' }],
    roomBags: [['room-1', [3, 5, 8]]],
  };

  await persistence.save(state);

  assert.deepEqual(await persistence.load(), state);
});

test('keeps snapshots ordered when saves overlap', async () => {
  const savedBalances: number[] = [];
  let unblockFirstSave!: () => void;
  let saveCount = 0;
  const persistence = createStatePersistence({
    async load() {
      return null;
    },
    async save(state) {
      saveCount += 1;
      if (saveCount === 1) {
        await new Promise<void>((resolve) => {
          unblockFirstSave = resolve;
        });
      }
      savedBalances.push(Number((state.users[0] as { balance: number }).balance));
    },
  });
  const snapshot = (balance: number): PersistedState => ({
    schemaVersion: 1,
    users: [{ balance }],
    transactions: [],
    admins: [],
    processedDepositCodes: [],
    roomChats: [],
    siteSettings: {},
    rooms: [],
    roomBags: [],
  });

  const first = persistence.save(snapshot(100));
  await Promise.resolve();
  const second = persistence.save(snapshot(200));
  unblockFirstSave();
  await Promise.all([first, second]);

  assert.deepEqual(savedBalances, [100, 200]);
});

test('reports database write errors to the caller', async () => {
  const persistence = createStatePersistence({
    async load() {
      return null;
    },
    async save() {
      throw new Error('database unavailable');
    },
  });

  await assert.rejects(persistence.save({
    schemaVersion: 1,
    users: [],
    transactions: [],
    admins: [],
    processedDepositCodes: [],
    roomChats: [],
    siteSettings: {},
    rooms: [],
    roomBags: [],
  }), /database unavailable/);
});
