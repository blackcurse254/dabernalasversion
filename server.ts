/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { readdir, readFile } from 'fs/promises';
import { Server as SocketIOServer, Socket } from 'socket.io';
import dotenv from 'dotenv';
import { Pool } from 'pg';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.OTP_SECRET || crypto.randomBytes(32).toString('hex');
let database: Pool | null = null;
if (process.env.DATABASE_URL) {
  try {
    database = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    });
  } catch (err) {
    console.warn('[AI Studio] PostgreSQL Pool initialization failed — using in-memory store:', err);
    database = null;
  }
}
const allowedOrigins = new Set(
  (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

if (isProduction && !process.env.OTP_SECRET) {
  console.warn('[AI Studio] OTP_SECRET not set — using ephemeral session secret.');
}
if (!database) {
  console.warn('[AI Studio] DATABASE_URL not configured — running with in-memory store.');
}

function normalizeDigits(val: unknown): string {
  return String(val ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();
}

function normalizeIranPhone(val: unknown): string {
  let digits = normalizeDigits(val).replace(/\D/g, '');
  if (digits.startsWith('0098') && digits.length === 14) {
    digits = '0' + digits.slice(4);
  } else if (digits.startsWith('98') && digits.length === 12) {
    digits = '0' + digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('9')) {
    digits = '0' + digits;
  }
  return digits;
}

function signSessionToken(userId: string): string {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days
  const payload = `${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!userId || !Number.isFinite(exp) || Date.now() > exp) return null;

  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${userId}.${expStr}`)
    .digest('hex');
  if (expected.length !== sig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  return userId;
}

function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const computed = crypto.scryptSync(password, salt, 64).toString('hex');
  if (computed.length !== storedHash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(storedHash));
}

function signAdminToken(adminId: string): string {
  const exp = Date.now() + 12 * 60 * 60 * 1000; // 12 hours
  const payload = `adm.${adminId}.${exp}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'adm') return null;
  const [, adminId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!adminId || !Number.isFinite(exp) || Date.now() > exp) return null;

  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`adm.${adminId}.${expStr}`)
    .digest('hex');
  if (expected.length !== sig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  return adminId;
}

const app = express();
app.use(express.json());

// Same-origin / explicit host CORS (avoid wildcard * on authenticated routes)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host === host || allowedOrigins.has(parsedOrigin.origin)) {
        res.header('Access-Control-Allow-Origin', origin);
        res.header('Vary', 'Origin');
      }
    } catch {
      // ignore invalid origin header
    }
  }
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && database) {
    const originalEnd = res.end.bind(res);
    let ending = false;
    res.end = ((...args: Parameters<typeof res.end>) => {
      if (ending) return res;
      ending = true;
      scheduleStatePersistence();
      void flushPersistentState()
        .then(() => originalEnd(...args))
        .catch((error: unknown) => {
          console.error('Failed to persist an API mutation to PostgreSQL:', error);
          if (!res.headersSent) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.removeHeader('Content-Length');
            return originalEnd(JSON.stringify({ error: 'ذخیره اطلاعات در پایگاه داده انجام نشد. دوباره تلاش کنید.' }));
          }
          return originalEnd(...args);
        });
      return res;
    }) as typeof res.end;
  }
  next();
});

const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: (origin, callback) => {
      const isAllowed = !origin || !isProduction || allowedOrigins.size === 0 || allowedOrigins.has(origin);
      callback(isAllowed ? null : new Error('Origin is not allowed.'), isAllowed);
    },
    methods: ['GET', 'POST'],
  },
});

app.get('/api/health', async (_req: Request, res: Response) => {
  if (!database) {
    return res
      .status(200)
      .json({ status: 'degraded', database: 'not_configured' });
  }

  try {
    await database.query('SELECT 1');
    return res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    console.error('PostgreSQL health check failed:', error);
    return res.status(200).json({ status: 'degraded', database: 'unavailable' });
  }
});

// ==========================================
// DATA TYPES & MODELS
// ==========================================

export interface User {
  id: string;
  phone: string;
  name: string;
  username: string;
  avatar: string;
  balance: number; // in Tomans
  spinsLeft: number;
  createdAt: string;
  isBanned?: boolean;
  stats: {
    gamesPlayed: number;
    wins: number;
    totalWon: number;
    lineWins: number;
  };
}

export interface Transaction {
  id: string;
  userId: string;
  type: 'deposit' | 'withdraw' | 'card_purchase' | 'game_prize' | 'wheel_prize';
  amount: number;
  status: 'successful' | 'pending' | 'failed';
  title: string;
  description: string;
  date: string;
  trackingCode: string;
  sheba?: string;
}

export type TicketMatrix = number[][]; // 3 rows x 9 columns. 0 represents blank cell.

export interface Ticket {
  id: string;
  userId: string;
  userName: string;
  roomId: string;
  matrix: TicketMatrix; // 3x9
  marked: boolean[][]; // 3x9 booleans
  hasWonLine1?: boolean;
  hasWonLine2?: boolean;
  hasWonTombola?: boolean;
}

export interface Participant {
  id: string;
  name: string;
  avatar: string;
  cardsCount: number;
}

export interface GameRoom {
  id: string;
  name: string;
  cardPrice: number;
  maxCards: number; // 30 cards capacity
  line1Prize: number;
  line2Prize: number;
  tombolaPrize: number;
  status: 'waiting' | 'playing' | 'ended';
  isPaused?: boolean;
  isEnabled?: boolean;
  countdown: number;
  drawnNumbers: number[];
  currentDrawnNumber: number | null;
  tickets: Ticket[];
  connectedPlayers: { id: string; name: string; avatar: string }[];
  participants: Participant[];
  winners: {
    line1?: { userId: string; name: string; prize: number; ticketId: string; atNumber: number };
    line2?: { userId: string; name: string; prize: number; ticketId: string; atNumber: number };
    tombola?: { userId: string; name: string; prize: number; ticketId: string; atNumber: number };
  };
}

export type AdminPermission =
  | 'manage_rooms'
  | 'live_spectate'
  | 'manage_users_wallet'
  | 'manage_site_settings'
  | 'manage_admins';

const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_rooms',
  'live_spectate',
  'manage_users_wallet',
  'manage_site_settings',
  'manage_admins',
];

interface AdminAccountRecord {
  id: string;
  name: string;
  username: string;
  phone: string;
  passwordHash: string;
  passwordSalt: string;
  isSuperAdmin: boolean;
  isActive: boolean;
  permissions: AdminPermission[];
  createdAt: string;
  lastLoginAt?: string;
}

interface SiteSettings {
  siteTitle: string;
  siteSubtitle: string;
  announcementText: string;
  showAnnouncement: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationEnabled: boolean;
  wheelEnabled: boolean;
  wheelSpinPrice: number;
  supportTelegram: string;
  minDeposit: number;
  minWithdraw: number;
  rulesText: string;
}

interface RoomChatMessage {
  id: string;
  userId: string;
  userName: string;
  text: string;
  time: string;
}

// In-Memory Database (Clean Production Ready)
const users: Map<string, User> = new Map();
const otpStore: Map<string, { code: string; expiresAt: number }> = new Map();
const transactions: Transaction[] = [];
const processedDepositCodes: Set<string> = new Set();
const admins: Map<string, AdminAccountRecord> = new Map();
const adminOtpStore: Map<string, { code: string; expiresAt: number }> = new Map();
const roomChats: Map<string, RoomChatMessage[]> = new Map();

const siteSettings: SiteSettings = {
  siteTitle: 'دبرنا لند',
  siteSubtitle: 'آنلاین زنده VIP',
  announcementText: 'اطلاعیه مهم دبرنا لند: تسویه حساب‌های پایا ۲۴ ساعته و بدون محدودیت مبلغ انجام می‌شود.',
  showAnnouncement: true,
  maintenanceMode: false,
  maintenanceMessage: 'سایت در حال بروزرسانی فنی است. لطفاً دقایقی دیگر مجدداً تلاش فرمایید.',
  registrationEnabled: true,
  wheelEnabled: true,
  wheelSpinPrice: 10000,
  supportTelegram: '@DebernaLand_Support',
  minDeposit: 10000,
  minWithdraw: 50000,
  rulesText:
    'هر برگه دبرنا شامل ۲۷ خانه (۳ ردیف در ۹ ستون) و ۱۵ عدد بین ۱ تا ۹۰ است. اولین بازیکن با تکمیل یک سطر کامل برنده جایزه خط اول و اولین بازیکن با تکمیل تمام ۱۵ عدد برنده جایزه بزرگ دبرنا پر می‌شود.',
};

// Optional ENV-backed Super Admin seed (only when ADMIN_PASSWORD is configured in process.env)
if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length >= 4) {
  const envUsername = normalizeDigits(process.env.ADMIN_USERNAME || 'superadmin').toLowerCase();
  const envPhone = normalizeIranPhone(process.env.ADMIN_PHONE || '09120000000');
  const { hash, salt } = hashPassword(process.env.ADMIN_PASSWORD.trim());
  admins.set('admin_env_root', {
    id: 'admin_env_root',
    name: 'مدیر کل سیستم',
    username: envUsername,
    phone: /^09\d{9}$/.test(envPhone) ? envPhone : '09120000000',
    passwordHash: hash,
    passwordSalt: salt,
    isSuperAdmin: true,
    isActive: true,
    permissions: [...ALL_ADMIN_PERMISSIONS],
    createdAt: new Date().toLocaleDateString('fa-IR'),
  });
}

function sanitizeAdmin(record: AdminAccountRecord) {
  return {
    id: record.id,
    name: record.name,
    username: record.username,
    phone: record.phone,
    isSuperAdmin: record.isSuperAdmin,
    isActive: record.isActive,
    permissions: record.permissions,
    createdAt: record.createdAt,
    lastLoginAt: record.lastLoginAt,
  };
}

// ==========================================
// TOMBOLA TICKET GENERATOR (Standard 3x9, 1-90)
// ==========================================

function generateTombolaTicket(): TicketMatrix {
  const matrix: number[][] = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
  ];

  const getRandomNumbersInRange = (min: number, max: number, count: number): number[] => {
    const pool: number[] = [];
    for (let i = min; i <= max; i++) pool.push(i);
    const result: number[] = [];
    for (let c = 0; c < count; c++) {
      const idx = Math.floor(Math.random() * pool.length);
      result.push(pool[idx]);
      pool.splice(idx, 1);
    }
    return result.sort((a, b) => a - b);
  };

  const colCounts = [1, 1, 1, 1, 1, 1, 1, 1, 1];
  let extraNeeded = 6;
  while (extraNeeded > 0) {
    const col = Math.floor(Math.random() * 9);
    if (colCounts[col] < 3) {
      colCounts[col]++;
      extraNeeded--;
    }
  }

  const columnNumbers: number[][] = [];
  for (let c = 0; c < 9; c++) {
    const min = c === 0 ? 1 : c * 10;
    const max = c === 8 ? 90 : c * 10 + 9;
    columnNumbers.push(getRandomNumbersInRange(min, max, colCounts[c]));
  }

  const rowCounts = [0, 0, 0];

  for (let c = 0; c < 9; c++) {
    if (colCounts[c] === 3) {
      matrix[0][c] = columnNumbers[c][0];
      matrix[1][c] = columnNumbers[c][1];
      matrix[2][c] = columnNumbers[c][2];
      rowCounts[0]++;
      rowCounts[1]++;
      rowCounts[2]++;
    }
  }

  for (let c = 0; c < 9; c++) {
    if (colCounts[c] === 2) {
      const rows = [0, 1, 2].sort((a, b) => rowCounts[a] - rowCounts[b]);
      const r1 = rows[0];
      const r2 = rows[1];
      matrix[r1][c] = columnNumbers[c][0];
      matrix[r2][c] = columnNumbers[c][1];
      rowCounts[r1]++;
      rowCounts[r2]++;
    }
  }

  for (let c = 0; c < 9; c++) {
    if (colCounts[c] === 1) {
      const rows = [0, 1, 2].sort((a, b) => rowCounts[a] - rowCounts[b]);
      const r = rows[0];
      matrix[r][c] = columnNumbers[c][0];
      rowCounts[r]++;
    }
  }

  for (let c = 0; c < 9; c++) {
    const present: { r: number; val: number }[] = [];
    for (let r = 0; r < 3; r++) {
      if (matrix[r][c] > 0) {
        present.push({ r, val: matrix[r][c] });
      }
    }
    present.sort((a, b) => a.val - b.val);
    for (let i = 0; i < present.length; i++) {
      matrix[present[i].r][c] = present[i].val;
    }
  }

  return matrix;
}

// ==========================================
// GAME ROOMS STATE & ENGINE
// ==========================================

const rooms: Map<string, GameRoom> = new Map();

const initialRoomConfigs: Partial<GameRoom>[] = [
  {
    id: 'room_5k',
    name: 'اتاق ۵،۰۰۰ تومانی',
    cardPrice: 5000,
    maxCards: 30,
    line1Prize: 12750, // جایزه دبرنا خطی
    line2Prize: 0,
    tombolaPrize: 114750, // جایزه دبرنا پر
  },
  {
    id: 'gold_vip',
    name: 'اتاق دبرنا طلایی',
    cardPrice: 50000,
    maxCards: 30,
    line1Prize: 127500,
    line2Prize: 0,
    tombolaPrize: 1147500,
  },
  {
    id: 'room_10k',
    name: 'اتاق ۱۰،۰۰۰ تومانی',
    cardPrice: 10000,
    maxCards: 30,
    line1Prize: 25500,
    line2Prize: 0,
    tombolaPrize: 229500,
  },
  {
    id: 'room_20k',
    name: 'اتاق ۲۰،۰۰۰ تومانی',
    cardPrice: 20000,
    maxCards: 30,
    line1Prize: 51000,
    line2Prize: 0,
    tombolaPrize: 459000,
  },
  {
    id: 'room_50k',
    name: 'اتاق ۵۰،۰۰۰ تومانی',
    cardPrice: 50000,
    maxCards: 30,
    line1Prize: 127500,
    line2Prize: 0,
    tombolaPrize: 1147500,
  },
];

initialRoomConfigs.forEach((cfg) => {
  rooms.set(cfg.id!, {
    id: cfg.id!,
    name: cfg.name!,
    cardPrice: cfg.cardPrice!,
    maxCards: 30,
    line1Prize: cfg.line1Prize!,
    line2Prize: cfg.line2Prize!,
    tombolaPrize: cfg.tombolaPrize!,
    status: 'waiting',
    isPaused: false,
    isEnabled: true,
    countdown: 180,
    drawnNumbers: [],
    currentDrawnNumber: null,
    tickets: [],
    connectedPlayers: [],
    participants: [],
    winners: {},
  });
});

// Shuffled bag of 1..90
function createShuffledBag(): number[] {
  const bag: number[] = [];
  for (let i = 1; i <= 90; i++) bag.push(i);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

// Room game interval management
const roomBags: Map<string, number[]> = new Map();

interface PersistentState {
  version: 1;
  users: User[];
  transactions: Transaction[];
  admins: AdminAccountRecord[];
  rooms: GameRoom[];
  roomBags: Record<string, number[]>;
  processedDepositCodes: string[];
  siteSettings: SiteSettings;
  roomChats: Record<string, RoomChatMessage[]>;
}

let stateRevision = 0;
let persistedRevision = 0;
let stateWriteTimer: NodeJS.Timeout | undefined;
let stateWriteQueue: Promise<void> = Promise.resolve();

function createPersistentState(): PersistentState {
  return {
    version: 1,
    users: Array.from(users.values()),
    transactions,
    admins: Array.from(admins.values()),
    rooms: Array.from(rooms.values()).map((room) => ({ ...room, connectedPlayers: [] })),
    roomBags: Object.fromEntries(roomBags),
    processedDepositCodes: Array.from(processedDepositCodes),
    siteSettings,
    roomChats: Object.fromEntries(roomChats),
  };
}

function scheduleStatePersistence() {
  if (!database) return;
  stateRevision++;
  if (stateWriteTimer) return;

  stateWriteTimer = setTimeout(() => {
    stateWriteTimer = undefined;
    void flushPersistentState().catch((error: unknown) => {
      console.error('Failed to persist application state to PostgreSQL:', error);
      if (!stateWriteTimer) {
        stateWriteTimer = setTimeout(() => {
          stateWriteTimer = undefined;
          scheduleStatePersistence();
        }, 1000);
        stateWriteTimer.unref();
      }
    });
  }, 150);
  stateWriteTimer.unref();
}

async function flushPersistentState() {
  if (!database) return;
  if (stateWriteTimer) {
    clearTimeout(stateWriteTimer);
    stateWriteTimer = undefined;
  }

  const db = database;
  stateWriteQueue = stateWriteQueue.catch(() => undefined).then(async () => {
    while (persistedRevision < stateRevision) {
      const revision = stateRevision;
      const state = JSON.stringify(createPersistentState());
      await db.query(
        `INSERT INTO application_state (id, state, updated_at)
         VALUES (1, $1::jsonb, now())
         ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at`,
        [state]
      );
      persistedRevision = revision;
    }
  });
  await stateWriteQueue;
}

async function loadPersistentState() {
  if (!database) return;

  const result = await database.query<{ state: PersistentState }>(
    'SELECT state FROM application_state WHERE id = 1'
  );
  if (result.rows.length === 0) {
    stateRevision = 1;
    await flushPersistentState();
    return;
  }

  const state = result.rows[0].state;
  if (
    state?.version !== 1 ||
    !Array.isArray(state.users) ||
    !Array.isArray(state.transactions) ||
    !Array.isArray(state.admins) ||
    !Array.isArray(state.rooms)
  ) {
    throw new Error('The saved application state has an unsupported or invalid format.');
  }

  users.clear();
  for (const user of state.users) users.set(user.id, user);
  transactions.splice(0, transactions.length, ...state.transactions);
  admins.clear();
  for (const admin of state.admins) admins.set(admin.id, admin);
  rooms.clear();
  for (const room of state.rooms) {
    rooms.set(room.id, { ...room, connectedPlayers: [] });
  }
  roomBags.clear();
  for (const [roomId, bag] of Object.entries(state.roomBags || {})) roomBags.set(roomId, bag);
  processedDepositCodes.clear();
  for (const code of state.processedDepositCodes || []) processedDepositCodes.add(code);
  Object.assign(siteSettings, state.siteSettings || {});
  roomChats.clear();
  for (const [roomId, messages] of Object.entries(state.roomChats || {})) roomChats.set(roomId, messages);
  stateRevision = 1;
  persistedRevision = 1;
}

async function runDatabaseMigrations() {
  if (!database) return;

  await database.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const migrationFiles = (await readdir(path.join(__dirname, 'database', 'migrations')))
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();

  for (const name of migrationFiles) {
    const client = await database.connect();
    try {
      await client.query('BEGIN');
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (applied.rowCount === 0) {
        const sql = await readFile(path.join(__dirname, 'database', 'migrations', name), 'utf8');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Database migration ${name} failed.`, { cause: error });
    } finally {
      client.release();
    }
  }
}

function startGameForRoom(roomId: string) {
  const room = rooms.get(roomId);
  if (!room || room.status === 'playing') return;
  if (room.tickets.length === 0) {
    room.status = 'waiting';
    room.isPaused = false;
    room.countdown = 180;
    io.to(roomId).emit('room:state', room);
    io.emit('lobby:rooms_update', Array.from(rooms.values()));
    return;
  }

  room.status = 'playing';
  room.isPaused = false;
  room.countdown = 0;
  room.drawnNumbers = [];
  room.currentDrawnNumber = null;
  room.winners = {};
  roomBags.set(roomId, createShuffledBag());

  io.to(roomId).emit('room:state', room);
  io.emit('lobby:rooms_update', Array.from(rooms.values()));
}

function resetRoomToWaiting(roomId: string) {
  const room = rooms.get(roomId);
  if (!room) return;

  room.status = 'waiting';
  room.isPaused = false;
  room.countdown = 180;
  room.drawnNumbers = [];
  room.currentDrawnNumber = null;
  room.tickets = [];
  room.participants = [];
  room.winners = {};
  roomBags.delete(roomId);

  io.to(roomId).emit('room:state', room);
  io.emit('lobby:rooms_update', Array.from(rooms.values()));
}

function drawNextBallForRoom(roomId: string): boolean {
  const room = rooms.get(roomId);
  if (!room || room.status !== 'playing') return false;

  const bag = roomBags.get(roomId);
  if (!bag || bag.length === 0) {
    room.status = 'ended';
    room.countdown = 12;
    io.to(roomId).emit('room:game_ended', { roomId, winners: room.winners });
    io.to(roomId).emit('room:state', room);
    io.emit('lobby:rooms_update', Array.from(rooms.values()));
    return false;
  }

  const nextBall = bag.pop()!;
  room.drawnNumbers.push(nextBall);
  room.currentDrawnNumber = nextBall;

  checkTicketWins(room, nextBall);

  io.to(roomId).emit('room:number_drawn', {
    roomId,
    number: nextBall,
    drawnNumbers: room.drawnNumbers,
    winners: room.winners,
  });

  if (room.winners.tombola || bag.length === 0) {
    room.status = 'ended';
    room.countdown = 12;
    io.to(roomId).emit('room:game_ended', {
      roomId,
      winners: room.winners,
    });
    io.to(roomId).emit('room:state', room);
    io.emit('lobby:rooms_update', Array.from(rooms.values()));
  } else {
    io.to(roomId).emit('room:state', room);
  }
  return true;
}

// Global 1-second game tick
function startGameEngine() {
  setInterval(() => {
    rooms.forEach((room, roomId) => {
      if (room.isPaused || room.isEnabled === false) return;

      if (room.status === 'waiting') {
        const totalCards = room.participants.reduce((sum, p) => sum + p.cardsCount, 0);

        if ((totalCards >= room.maxCards || room.countdown <= 0) && totalCards > 0 && room.tickets.length > 0) {
          startGameForRoom(roomId);
        } else if (room.countdown <= 0) {
          room.countdown = 180;
          io.to(roomId).emit('room:countdown', { roomId, countdown: room.countdown });
          io.emit('lobby:rooms_update', Array.from(rooms.values()));
        } else {
          room.countdown--;
          io.to(roomId).emit('room:countdown', { roomId, countdown: room.countdown });
        }
      } else if (room.status === 'playing') {
        const bag = roomBags.get(roomId);
        if (bag && bag.length > 0) {
          room.countdown = (room.countdown || 0) + 1;
          if (room.countdown % 3 === 0) {
            drawNextBallForRoom(roomId);
          }
        } else {
          room.status = 'ended';
          room.countdown = 12;
          io.to(roomId).emit('room:game_ended', { roomId, winners: room.winners });
          io.emit('lobby:rooms_update', Array.from(rooms.values()));
        }
      } else if (room.status === 'ended') {
        if (room.countdown > 0) {
          room.countdown--;
        } else {
          resetRoomToWaiting(roomId);
        }
      }
    });
  }, 1000).unref();

  if (database) {
    setInterval(scheduleStatePersistence, 10000).unref();
  }
}

function checkTicketWins(room: GameRoom, drawnNum: number) {
  const drawnSet = new Set(room.drawnNumbers);

  room.tickets.forEach((ticket) => {
    // Count drawn numbers per row
    const rowMarks: number[] = [0, 0, 0];
    let totalMarks = 0;

    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 9; c++) {
        const val = ticket.matrix[r][c];
        if (val > 0 && drawnSet.has(val)) {
          ticket.marked[r][c] = true;
          rowMarks[r]++;
          totalMarks++;
        }
      }
    }

    // Line 1 Check: Any 1 row has 5 marks
    if (!room.winners.line1 && !ticket.hasWonLine1) {
      if (rowMarks.some((m) => m === 5)) {
        ticket.hasWonLine1 = true;
        room.winners.line1 = {
          userId: ticket.userId,
          name: ticket.userName,
          prize: room.line1Prize,
          ticketId: ticket.id,
          atNumber: drawnNum,
        };
        // Award user
        awardUser(ticket.userId, room.line1Prize, `جایزه سطر اول (خط ۱) در ${room.name}`);
      }
    }

    // Line 2 Check: Any 2 rows have 5 marks
    if (!room.winners.line2 && !ticket.hasWonLine2) {
      const fullRows = rowMarks.filter((m) => m === 5).length;
      if (fullRows >= 2) {
        ticket.hasWonLine2 = true;
        room.winners.line2 = {
          userId: ticket.userId,
          name: ticket.userName,
          prize: room.line2Prize,
          ticketId: ticket.id,
          atNumber: drawnNum,
        };
        awardUser(ticket.userId, room.line2Prize, `جایزه دو سطر (خط ۲) در ${room.name}`);
      }
    }

    // Tombola (Full Ticket) Check: All 15 marks
    if (!room.winners.tombola && !ticket.hasWonTombola) {
      if (totalMarks === 15) {
        ticket.hasWonTombola = true;
        room.winners.tombola = {
          userId: ticket.userId,
          name: ticket.userName,
          prize: room.tombolaPrize,
          ticketId: ticket.id,
          atNumber: drawnNum,
        };
        awardUser(ticket.userId, room.tombolaPrize, `جایزه دبرنا کامل (تومبالا) در ${room.name}`);
      }
    }
  });
}

function awardUser(userId: string, amount: number, title: string) {
  const user = users.get(userId);
  if (!user) return;

  user.balance += amount;
  user.stats.wins += 1;
  user.stats.totalWon += amount;

  const tx: Transaction = {
    id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    userId,
    type: 'game_prize',
    amount,
    status: 'successful',
    title,
    description: 'واریز آنی به کیف پول',
    date: 'لحظاتی پیش',
    trackingCode: `PRIZE-${Math.floor(100000 + Math.random() * 900000)}`,
  };
  transactions.unshift(tx);

  io.emit('user:balance_updated', { userId, balance: user.balance, stats: user.stats });
}

// ==========================================
// REST API ENDPOINTS
// ==========================================

// Helper to get authenticated user from Bearer token
function getAuthenticatedUser(req: Request): User | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token === 'undefined' || token === 'null') return null;

  const userId = verifySessionToken(token);
  if (!userId) return null;
  return users.get(userId) || null;
}

// 1. Send OTP (Test Mode when AMOOT_TOKEN is unset; live AmootSMS when configured)
app.post('/api/auth/send-otp', async (req: Request, res: Response) => {
  const phone = normalizeIranPhone(req.body?.phone);
  if (!/^09\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'شماره موبایل وارد شده معتبر نمی‌باشد. فرمت صحیح: 09xxxxxxxxx' });
  }

  // Generate 5-digit OTP using crypto.randomInt
  const code = String(crypto.randomInt(10000, 100000));
  otpStore.set(phone, {
    code,
    expiresAt: Date.now() + 2 * 60 * 1000, // 2 mins
  });

  if (process.env.AMOOT_TOKEN) {
    try {
      const smsRes = await fetch('https://portal.amootsms.com/rest/SendWithPattern', {
        method: 'POST',
        headers: {
          Authorization: process.env.AMOOT_TOKEN,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          Mobile: phone,
          PatternCodeID: '1',
          PatternValues: code,
        }),
      });
      if (!smsRes.ok) {
        return res.status(502).json({ error: 'خطا در ارسال پیامک از سامانه پیامکی' });
      }
      return res.json({
        success: true,
        testMode: false,
        message: 'کد تایید ۵ رقمی از طریق پیامک ارسال شد',
        provider: 'AmootSMS',
      });
    } catch {
      return res.status(502).json({ error: 'خطا در برقراری ارتباط با سرویس پیامک' });
    }
  }

  // Test Mode (Sandbox)
  console.log(`[SMS Test Mode] OTP ${code} for ${phone}`);
  return res.json({
    success: true,
    testMode: true,
    message: 'کد تایید ۵ رقمی در حالت تست صادر شد',
    previewCode: code,
    provider: 'حالت تست (Test Mode)',
  });
});

// 2. Verify OTP
app.post('/api/auth/verify-otp', (req: Request, res: Response) => {
  const phone = normalizeIranPhone(req.body?.phone);
  const code = normalizeDigits(req.body?.code).replace(/\D/g, '');

  if (!/^09\d{9}$/.test(phone) || !code) {
    return res.status(400).json({ error: 'شماره موبایل و کد الزامی هستند' });
  }

  const isTestMode = !process.env.AMOOT_TOKEN;
  const stored = otpStore.get(phone);
  const isFixedTestCode = isTestMode && (code === '12345' || code === '123456');

  if (!isFixedTestCode) {
    if (!stored || Date.now() > stored.expiresAt) {
      otpStore.delete(phone);
      return res.status(400).json({ error: 'کد تایید منقضی شده یا یافت نشد. لطفاً مجدداً درخواست دهید.' });
    }
    if (stored.code !== code) {
      return res.status(400).json({ error: 'کد وارد شده صحیح نمی‌باشد' });
    }
  }

  // Find or create user
  let user: User | undefined;
  for (const u of users.values()) {
    if (u.phone === phone) {
      user = u;
      break;
    }
  }

  if (!user) {
    if (!siteSettings.registrationEnabled) {
      return res.status(403).json({ error: 'ثبت‌نام کاربر جدید در حال حاضر توسط مدیریت متوقف شده است.' });
    }
    const newId = `user_${Date.now()}_${crypto.randomInt(100, 999)}`;
    user = {
      id: newId,
      phone,
      name: `کاربر ${phone.slice(-4)}`,
      username: `player_${phone.slice(-4)}`,
      avatar: '',
      balance: 0, // Initial balance is zero
      spinsLeft: 0,
      createdAt: 'امروز',
      isBanned: false,
      stats: {
        gamesPlayed: 0,
        wins: 0,
        totalWon: 0,
        lineWins: 0,
      },
    };
    users.set(newId, user);
  } else if (user.isBanned) {
    return res.status(403).json({ error: 'حساب کاربری شما توسط مدیریت مسدود شده است.' });
  }

  // Clear OTP
  otpStore.delete(phone);

  const token = signSessionToken(user.id);

  return res.json({
    success: true,
    token,
    user,
  });
});

// 3. Current User Me
app.get('/api/auth/me', (req: Request, res: Response) => {
  const user = getAuthenticatedUser(req);
  return res.json({ user });
});

// 4. Update Profile
app.post('/api/auth/update-profile', (req: Request, res: Response) => {
  const authedUser = getAuthenticatedUser(req);
  if (!authedUser) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری خود شوید' });

  const { name, username, avatar } = req.body || {};
  if (typeof name === 'string' && name.trim()) authedUser.name = name.trim().slice(0, 60);
  if (typeof username === 'string' && username.trim()) authedUser.username = username.trim().slice(0, 40);
  if (typeof avatar === 'string' && /^https?:\/\//i.test(avatar.trim())) {
    authedUser.avatar = avatar.trim();
  }

  return res.json({ success: true, user: authedUser });
});

// 5. Wallet Transactions
app.get('/api/wallet/transactions', (req: Request, res: Response) => {
  const authedUser = getAuthenticatedUser(req);
  if (!authedUser) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری خود شوید' });

  const userTxs = transactions.filter((t) => t.userId === authedUser.id);
  return res.json({ transactions: userTxs });
});

// 6. Deposit Simulation
app.post('/api/wallet/deposit', (req: Request, res: Response) => {
  const authedUser = getAuthenticatedUser(req);
  if (!authedUser) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری خود شوید' });
  if (authedUser.isBanned) return res.status(403).json({ error: 'حساب کاربری شما مسدود شده است' });

  const { amount, gateway } = req.body || {};
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount < siteSettings.minDeposit) {
    return res.status(400).json({ error: `حداقل مبلغ شارژ ${siteSettings.minDeposit.toLocaleString('fa-IR')} تومان می‌باشد` });
  }

  const trackingCode = `PAY-${Math.floor(100000 + Math.random() * 900000)}`;
  return res.json({
    success: true,
    paymentUrl: `/gateway-checkout?tracking=${trackingCode}&amount=${numAmount}&gateway=${gateway || 'zibal'}`,
    trackingCode,
    amount: numAmount,
  });
});

// 7. Verify Deposit (Callback)
app.post('/api/wallet/deposit/verify', (req: Request, res: Response) => {
  const authedUser = getAuthenticatedUser(req);
  if (!authedUser) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری خود شوید' });
  if (authedUser.isBanned) return res.status(403).json({ error: 'حساب کاربری شما مسدود شده است' });

  const { amount, trackingCode, status } = req.body || {};
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount < siteSettings.minDeposit) {
    return res.status(400).json({ error: 'مبلغ تراکنش نامعتبر است' });
  }

  const cleanCode = String(trackingCode || '').trim();
  if (cleanCode && processedDepositCodes.has(cleanCode)) {
    return res.status(400).json({ error: 'این کد پیگیری قبلاً ثبت و پردازش شده است.' });
  }
  if (cleanCode) processedDepositCodes.add(cleanCode);

  if (status === 'successful') {
    authedUser.balance += numAmount;
    const tx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: authedUser.id,
      type: 'deposit',
      amount: numAmount,
      status: 'successful',
      title: 'شارژ موفق کیف پول',
      description: 'درگاه آنلاین بانکی شتاب',
      date: 'هم‌اکنون',
      trackingCode: cleanCode || `ZBL-${Math.floor(100000 + Math.random() * 900000)}`,
    };
    transactions.unshift(tx);

    return res.json({ success: true, balance: authedUser.balance, transaction: tx });
  } else {
    const tx: Transaction = {
      id: `tx_${Date.now()}`,
      userId: authedUser.id,
      type: 'deposit',
      amount: numAmount,
      status: 'failed',
      title: 'تراکنش ناموفق',
      description: 'انصراف کاربر یا خطای بانکی',
      date: 'هم‌اکنون',
      trackingCode: cleanCode || 'ERR-001',
    };
    transactions.unshift(tx);

    return res.json({ success: false, error: 'پرداخت لغو شد یا با خطا مواجه گردید' });
  }
});

// 8. Withdraw Request
app.post('/api/wallet/withdraw', (req: Request, res: Response) => {
  const authedUser = getAuthenticatedUser(req);
  if (!authedUser) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری خود شوید' });
  if (authedUser.isBanned) return res.status(403).json({ error: 'حساب کاربری شما مسدود شده است' });

  const { amount, sheba, cardHolder } = req.body || {};
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount < siteSettings.minWithdraw) {
    return res.status(400).json({ error: `حداقل مبلغ برداشت ${siteSettings.minWithdraw.toLocaleString('fa-IR')} تومان است` });
  }
  if (authedUser.balance < numAmount) {
    return res.status(400).json({ error: 'موجودی کیف پول شما کافی نمی‌باشد' });
  }
  const cleanSheba = normalizeDigits(sheba).replace(/\D/g, '');
  if (cleanSheba.length !== 24) {
    return res.status(400).json({ error: 'شماره شبا نامعتبر است (۲۴ رقم بدون IR)' });
  }

  authedUser.balance -= numAmount;
  const tx: Transaction = {
    id: `tx_${Date.now()}`,
    userId: authedUser.id,
    type: 'withdraw',
    amount: numAmount,
    status: 'pending',
    title: 'درخواست برداشت وجه (پایا)',
    description: `به نام ${cardHolder || authedUser.name} - شبا: IR${cleanSheba}`,
    date: 'هم‌اکنون',
    trackingCode: `WTH-${Math.floor(100000 + Math.random() * 900000)}`,
    sheba: `IR${cleanSheba}`,
  };
  transactions.unshift(tx);

  return res.json({
    success: true,
    message: 'درخواست برداشت با موفقیت ثبت شد و در چرخه پایا واریز خواهد شد',
    balance: authedUser.balance,
    transaction: tx,
  });
});

// 9. Wheel Spin
app.post('/api/wheel/spin', (req: Request, res: Response) => {
  const authedUser = getAuthenticatedUser(req);
  if (!authedUser) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری خود شوید' });
  if (authedUser.isBanned) return res.status(403).json({ error: 'حساب کاربری شما مسدود شده است' });
  if (!siteSettings.wheelEnabled) {
    return res.status(403).json({ error: 'گردونه شانس موقتاً توسط مدیریت غیرفعال شده است' });
  }
  const user = authedUser;
  const spinCost = Math.max(0, siteSettings.wheelSpinPrice);

  if (user.spinsLeft <= 0 && user.balance < spinCost) {
    return res.status(400).json({ error: `شما شانس رایگان ندارید و موجودی کافی برای خرید شانس (${spinCost.toLocaleString('fa-IR')} تومان) موجود نیست` });
  }

  if (user.spinsLeft > 0) {
    user.spinsLeft--;
  } else {
    user.balance -= spinCost;
  }

  // 12 Wheel sectors matching LuckyWheelView SECTORS_12 1-to-1
  const prizePool = [
    { index: 0, type: 'spin', value: 1, label: '۱ شانس مجدد' },
    { index: 1, type: 'empty', value: 0, label: 'پوچ' },
    { index: 2, type: 'cash', value: 10000, label: '۱۰،۰۰۰ تومان' },
    { index: 3, type: 'empty', value: 0, label: 'پوچ' },
    { index: 4, type: 'cash', value: 5000, label: '۵،۰۰۰ تومان' },
    { index: 5, type: 'empty', value: 0, label: 'پوچ' },
    { index: 6, type: 'cash', value: 10000, label: '۱۰،۰۰۰ تومان' },
    { index: 7, type: 'empty', value: 0, label: 'پوچ' },
    { index: 8, type: 'cash', value: 5000, label: '۵،۰۰۰ تومان' },
    { index: 9, type: 'spin', value: 1, label: '۱ شانس مجدد' },
    { index: 10, type: 'cash', value: 25000, label: '۲۵،۰۰۰ تومان' },
    { index: 11, type: 'spin', value: 2, label: '۲ شانس مجدد' },
  ];

  // Weighted random pick
  const weights = [10, 12, 10, 12, 14, 12, 10, 10, 14, 7, 5, 4];
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let randomVal = Math.random() * totalWeight;

  let selectedPrize = prizePool[0];
  for (let i = 0; i < prizePool.length; i++) {
    if (randomVal < weights[i]) {
      selectedPrize = prizePool[i];
      break;
    }
    randomVal -= weights[i];
  }

  // Apply prize
  if (selectedPrize.type === 'cash') {
    user.balance += selectedPrize.value;
    transactions.unshift({
      id: `tx_${Date.now()}`,
      userId: user.id,
      type: 'wheel_prize',
      amount: selectedPrize.value,
      status: 'successful',
      title: 'جایزه گردونه شانس',
      description: `برد ${selectedPrize.label}`,
      date: 'هم‌اکنون',
      trackingCode: `WHL-${Math.floor(100000 + Math.random() * 900000)}`,
    });
  } else if (selectedPrize.type === 'spin') {
    user.spinsLeft += selectedPrize.value;
  }

  return res.json({
    success: true,
    prize: selectedPrize,
    user: {
      balance: user.balance,
      spinsLeft: user.spinsLeft,
    },
  });
});

// 10. List Rooms & Public Site Settings
app.get('/api/rooms', (req: Request, res: Response) => {
  return res.json({ rooms: Array.from(rooms.values()) });
});

app.get('/api/site/settings', (req: Request, res: Response) => {
  return res.json({ settings: siteSettings });
});

// ==========================================
// ADMIN AUTHENTICATION & RBAC ENDPOINTS
// ==========================================

function getAuthenticatedAdmin(req: Request): AdminAccountRecord | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const adminId = verifyAdminToken(token);
  if (!adminId) return null;
  const record = admins.get(adminId);
  if (!record || !record.isActive) return null;
  return record;
}

function hasAdminPermission(admin: AdminAccountRecord, perm?: AdminPermission | AdminPermission[]): boolean {
  if (!perm) return true;
  if (admin.isSuperAdmin) return true;
  if (Array.isArray(perm)) {
    return perm.some((p) => admin.permissions.includes(p));
  }
  return admin.permissions.includes(perm);
}

function requireAdmin(req: Request, res: Response, perm?: AdminPermission | AdminPermission[]): AdminAccountRecord | null {
  const admin = getAuthenticatedAdmin(req);
  if (!admin) {
    res.status(401).json({ error: 'نشست مدیریت معتبر نیست. لطفاً دوباره وارد پنل شوید.' });
    return null;
  }
  if (!hasAdminPermission(admin, perm)) {
    res.status(403).json({ error: 'شما دسترسی مجاز به این بخش را ندارید.' });
    return null;
  }
  return admin;
}

// Check if first-run Super Admin setup is needed
app.get('/api/admin/auth/status', (req: Request, res: Response) => {
  return res.json({
    needsBootstrap: admins.size === 0 && !process.env.ADMIN_PASSWORD,
    envConfigured: Boolean(process.env.ADMIN_PASSWORD),
  });
});

// One-time atomic first-run Super Admin claim (locks immediately once any admin exists)
app.post('/api/admin/auth/bootstrap', (req: Request, res: Response) => {
  if (admins.size > 0 || process.env.ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'مدیر کل قبلاً راه‌اندازی شده است. لطفاً از بخش ورود استفاده کنید.' });
  }

  const name = String(req.body?.name || '').trim().slice(0, 60);
  const username = normalizeDigits(req.body?.username).toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 32);
  const phone = normalizeDigits(req.body?.phone).replace(/\D/g, '');
  const password = String(req.body?.password || '');

  if (!name || !username || username.length < 3) {
    return res.status(400).json({ error: 'نام و نام کاربری معتبر (حداقل ۳ کاراکتر انگلیسی) الزامی است.' });
  }
  if (!/^09\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'شماره موبایل معتبر ۱۱ رقمی (شروع با 09) وارد کنید.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'رمز عبور مدیر کل باید حداقل ۶ کاراکتر باشد.' });
  }

  const { hash, salt } = hashPassword(password);
  const adminId = `admin_root_${Date.now()}`;
  const rootAdmin: AdminAccountRecord = {
    id: adminId,
    name,
    username,
    phone,
    passwordHash: hash,
    passwordSalt: salt,
    isSuperAdmin: true,
    isActive: true,
    permissions: [...ALL_ADMIN_PERMISSIONS],
    createdAt: 'امروز',
    lastLoginAt: 'هم‌اکنون',
  };
  admins.set(adminId, rootAdmin);

  const token = signAdminToken(adminId);
  return res.json({
    success: true,
    token,
    admin: sanitizeAdmin(rootAdmin),
  });
});

// Admin Login Method 1: Username (or registered phone) + Password
app.post('/api/admin/auth/login-password', (req: Request, res: Response) => {
  const rawIdentifier = normalizeDigits(req.body?.username).toLowerCase();
  const phoneIdentifier = normalizeIranPhone(rawIdentifier);
  const password = String(req.body?.password || '');
  const normalizedPwd = normalizeDigits(password);

  if (!rawIdentifier || !password) {
    return res.status(400).json({ error: 'نام کاربری (یا موبایل) و رمز عبور الزامی هستند.' });
  }

  let matched: AdminAccountRecord | undefined;
  for (const adm of admins.values()) {
    if (
      adm.username.toLowerCase() === rawIdentifier ||
      (phoneIdentifier && adm.phone === phoneIdentifier)
    ) {
      matched = adm;
      break;
    }
  }

  const passwordValid =
    matched &&
    (verifyPassword(password, matched.passwordHash, matched.passwordSalt) ||
      (normalizedPwd !== password &&
        verifyPassword(normalizedPwd, matched.passwordHash, matched.passwordSalt)));

  if (!matched || !passwordValid) {
    return res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
  }

  if (!matched.isActive) {
    return res.status(403).json({ error: 'حساب مدیریتی شما غیرفعال شده است.' });
  }

  matched.lastLoginAt = 'هم‌اکنون';
  const token = signAdminToken(matched.id);
  return res.json({
    success: true,
    token,
    admin: sanitizeAdmin(matched),
  });
});

// Admin Login Method 2: Registered Admin Phone + SMS OTP
app.post('/api/admin/auth/send-otp', async (req: Request, res: Response) => {
  const phone = normalizeIranPhone(req.body?.phone);
  if (!/^09\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'شماره موبایل معتبر ۱۱ رقمی وارد نمایید.' });
  }

  let matched: AdminAccountRecord | undefined;
  for (const adm of admins.values()) {
    if (adm.phone === phone) {
      matched = adm;
      break;
    }
  }

  if (!matched) {
    return res.status(403).json({ error: 'این شماره موبایل به عنوان مدیر در سیستم ثبت نشده است.' });
  }
  if (!matched.isActive) {
    return res.status(403).json({ error: 'حساب مدیریتی این شماره غیرفعال شده است.' });
  }

  const code = String(crypto.randomInt(10000, 100000));
  adminOtpStore.set(phone, {
    code,
    expiresAt: Date.now() + 2 * 60 * 1000,
  });

  if (process.env.AMOOT_TOKEN) {
    try {
      const smsRes = await fetch('https://portal.amootsms.com/rest/SendWithPattern', {
        method: 'POST',
        headers: {
          Authorization: process.env.AMOOT_TOKEN,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          Mobile: phone,
          PatternCodeID: '1',
          PatternValues: code,
        }),
      });
      if (!smsRes.ok) {
        return res.status(502).json({ error: 'خطا در ارسال پیامک تایید مدیریت' });
      }
      return res.json({
        success: true,
        testMode: false,
        message: 'کد تایید ۵ رقمی به شماره موبایل مدیر ارسال شد.',
      });
    } catch {
      return res.status(502).json({ error: 'خطا در برقراری ارتباط با سرویس پیامک' });
    }
  }

  console.log(`[Admin SMS Test Mode] OTP ${code} for ${phone}`);
  return res.json({
    success: true,
    testMode: true,
    previewCode: code,
    message: 'کد تایید مدیریت در حالت تست صادر شد.',
  });
});

app.post('/api/admin/auth/verify-otp', (req: Request, res: Response) => {
  const phone = normalizeIranPhone(req.body?.phone);
  const code = normalizeDigits(req.body?.code).replace(/\D/g, '');

  if (!/^09\d{9}$/.test(phone) || !code) {
    return res.status(400).json({ error: 'شماره موبایل و کد تایید الزامی هستند.' });
  }

  let matched: AdminAccountRecord | undefined;
  for (const adm of admins.values()) {
    if (adm.phone === phone) {
      matched = adm;
      break;
    }
  }

  if (!matched || !matched.isActive) {
    return res.status(403).json({ error: 'شماره موبایل فاقد حساب مدیریتی فعال است.' });
  }

  const isTestMode = !process.env.AMOOT_TOKEN;
  const stored = adminOtpStore.get(phone);
  const isFixedTestCode = isTestMode && (code === '12345' || code === '123456');

  if (!isFixedTestCode) {
    if (!stored || Date.now() > stored.expiresAt) {
      adminOtpStore.delete(phone);
      return res.status(400).json({ error: 'کد تایید منقضی شده یا یافت نشد.' });
    }
    if (stored.code !== code) {
      return res.status(400).json({ error: 'کد وارد شده صحیح نمی‌باشد.' });
    }
  }

  adminOtpStore.delete(phone);
  matched.lastLoginAt = 'هم‌اکنون';
  const token = signAdminToken(matched.id);
  return res.json({
    success: true,
    token,
    admin: sanitizeAdmin(matched),
  });
});

app.get('/api/admin/auth/me', (req: Request, res: Response) => {
  const admin = getAuthenticatedAdmin(req);
  return res.json({ admin: admin ? sanitizeAdmin(admin) : null });
});

// Admin Overview Stats
app.get('/api/admin/overview', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;

  const roomsArr = Array.from(rooms.values());
  const onlineIds = new Set<string>();
  let totalSoldCards = 0;
  let activePlayingRooms = 0;

  roomsArr.forEach((r) => {
    r.connectedPlayers.forEach((p) => onlineIds.add(p.id));
    totalSoldCards += r.tickets.length;
    if (r.status === 'playing') activePlayingRooms++;
  });

  const pendingWithdrawals = transactions.filter((t) => t.type === 'withdraw' && t.status === 'pending').length;
  const totalTransactionsVolume = transactions
    .filter((t) => t.status === 'successful')
    .reduce((sum, t) => sum + t.amount, 0);

  return res.json({
    stats: {
      totalUsers: users.size,
      onlinePlayers: onlineIds.size,
      totalRooms: roomsArr.length,
      activePlayingRooms,
      totalSoldCards,
      totalTransactionsVolume,
      pendingWithdrawals,
      totalAdmins: admins.size,
    },
    rooms: roomsArr,
    recentTransactions: transactions.slice(0, 12),
  });
});

// Rooms CRUD & Live Controls
app.post('/api/admin/rooms', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_rooms');
  if (!admin) return;

  const name = String(req.body?.name || '').trim().slice(0, 60);
  const cardPrice = Math.max(1000, Number(req.body?.cardPrice) || 0);
  const maxCards = Math.max(5, Math.min(100, Math.floor(Number(req.body?.maxCards) || 30)));
  const line1Prize = Math.max(0, Number(req.body?.line1Prize) || 0);
  const line2Prize = Math.max(0, Number(req.body?.line2Prize) || 0);
  const tombolaPrize = Math.max(0, Number(req.body?.tombolaPrize) || 0);
  const countdown = Math.max(30, Math.min(600, Math.floor(Number(req.body?.countdown) || 180)));

  if (!name) {
    return res.status(400).json({ error: 'نام اتاق الزامی است.' });
  }

  const roomId = `room_${Date.now()}_${crypto.randomInt(100, 999)}`;
  const newRoom: GameRoom = {
    id: roomId,
    name,
    cardPrice,
    maxCards,
    line1Prize,
    line2Prize,
    tombolaPrize,
    status: 'waiting',
    isPaused: false,
    isEnabled: true,
    countdown,
    drawnNumbers: [],
    currentDrawnNumber: null,
    tickets: [],
    connectedPlayers: [],
    participants: [],
    winners: {},
  };

  rooms.set(roomId, newRoom);
  io.emit('lobby:rooms_update', Array.from(rooms.values()));
  return res.json({ success: true, room: newRoom });
});

app.put('/api/admin/rooms/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_rooms');
  if (!admin) return;

  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'اتاق مورد نظر یافت نشد.' });

  const { name, cardPrice, maxCards, line1Prize, line2Prize, tombolaPrize, isEnabled } = req.body || {};
  if (typeof name === 'string' && name.trim()) room.name = name.trim().slice(0, 60);
  if (Number.isFinite(Number(cardPrice)) && Number(cardPrice) >= 1000) room.cardPrice = Number(cardPrice);
  if (Number.isFinite(Number(maxCards)) && Number(maxCards) >= 5) room.maxCards = Math.min(100, Math.floor(Number(maxCards)));
  if (Number.isFinite(Number(line1Prize)) && Number(line1Prize) >= 0) room.line1Prize = Number(line1Prize);
  if (Number.isFinite(Number(line2Prize)) && Number(line2Prize) >= 0) room.line2Prize = Number(line2Prize);
  if (Number.isFinite(Number(tombolaPrize)) && Number(tombolaPrize) >= 0) room.tombolaPrize = Number(tombolaPrize);
  if (typeof isEnabled === 'boolean') room.isEnabled = isEnabled;

  io.to(room.id).emit('room:state', room);
  io.emit('lobby:rooms_update', Array.from(rooms.values()));
  return res.json({ success: true, room });
});

app.delete('/api/admin/rooms/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_rooms');
  if (!admin) return;

  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'اتاق یافت نشد.' });
  if (room.status === 'playing' && room.tickets.length > 0) {
    return res.status(400).json({ error: 'امکان حذف اتاقی که بازی فعال با برگه دارد نیست. ابتدا بازی را ریست کنید.' });
  }

  rooms.delete(room.id);
  roomBags.delete(room.id);
  io.emit('lobby:rooms_update', Array.from(rooms.values()));
  return res.json({ success: true });
});

app.post('/api/admin/rooms/:id/control', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_rooms');
  if (!admin) return;

  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'اتاق یافت نشد.' });

  const action = String(req.body?.action || '');
  if (action === 'start_now') {
    if (room.tickets.length === 0) {
      return res.status(400).json({ error: 'برای شروع بازی باید حداقل یک برگه در میز خریداری شده باشد.' });
    }
    startGameForRoom(room.id);
  } else if (action === 'pause') {
    room.isPaused = true;
    io.to(room.id).emit('room:state', room);
    io.emit('lobby:rooms_update', Array.from(rooms.values()));
  } else if (action === 'resume') {
    room.isPaused = false;
    io.to(room.id).emit('room:state', room);
    io.emit('lobby:rooms_update', Array.from(rooms.values()));
  } else if (action === 'draw_next') {
    if (room.status !== 'playing') {
      return res.status(400).json({ error: 'قرعه‌کشی دستی فقط در حالت «در حال بازی» مجاز است.' });
    }
    drawNextBallForRoom(room.id);
  } else if (action === 'reset') {
    resetRoomToWaiting(room.id);
  } else {
    return res.status(400).json({ error: 'دستور کنترلی نامعتبر است.' });
  }

  return res.json({ success: true, room });
});

// Live Spectate Snapshot
app.get('/api/admin/rooms/:id/snapshot', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, ['live_spectate', 'manage_rooms']);
  if (!admin) return;

  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'اتاق یافت نشد.' });

  return res.json({
    room,
    chat: roomChats.get(room.id) || [],
  });
});

// Sub-Admins & RBAC Management
app.get('/api/admin/managers', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_admins');
  if (!admin) return;

  const list = Array.from(admins.values()).map(sanitizeAdmin);
  return res.json({ managers: list });
});

app.post('/api/admin/managers', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_admins');
  if (!admin) return;

  const name = String(req.body?.name || '').trim().slice(0, 60);
  const username = normalizeDigits(req.body?.username).toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 32);
  const phone = normalizeDigits(req.body?.phone).replace(/\D/g, '');
  const password = String(req.body?.password || '');
  const rawPermissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
  const permissions = rawPermissions.filter((p: unknown): p is AdminPermission =>
    ALL_ADMIN_PERMISSIONS.includes(p as AdminPermission)
  );

  if (!name || !username || username.length < 3) {
    return res.status(400).json({ error: 'نام و نام کاربری معتبر (حداقل ۳ کاراکتر انگلیسی) الزامی است.' });
  }
  if (!/^09\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'شماره موبایل ۱۱ رقمی معتبر وارد کنید.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' });
  }
  if (permissions.length === 0) {
    return res.status(400).json({ error: 'حداقل یک دسترسی برای مدیر جدید انتخاب کنید.' });
  }

  for (const existing of admins.values()) {
    if (existing.username.toLowerCase() === username) {
      return res.status(400).json({ error: 'این نام کاربری قبلاً برای مدیر دیگری ثبت شده است.' });
    }
    if (existing.phone === phone) {
      return res.status(400).json({ error: 'این شماره موبایل قبلاً برای مدیر دیگری ثبت شده است.' });
    }
  }

  const { hash, salt } = hashPassword(password);
  const newId = `adm_${Date.now()}_${crypto.randomInt(100, 999)}`;
  const record: AdminAccountRecord = {
    id: newId,
    name,
    username,
    phone,
    passwordHash: hash,
    passwordSalt: salt,
    isSuperAdmin: false,
    isActive: true,
    permissions,
    createdAt: 'هم‌اکنون',
  };
  admins.set(newId, record);

  return res.json({ success: true, manager: sanitizeAdmin(record) });
});

app.put('/api/admin/managers/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_admins');
  if (!admin) return;

  const target = admins.get(req.params.id);
  if (!target) return res.status(404).json({ error: 'مدیر مورد نظر یافت نشد.' });

  if (target.isSuperAdmin && !admin.isSuperAdmin) {
    return res.status(403).json({ error: 'امکان ویرایش مدیر کل سیستم وجود ندارد.' });
  }

  const { name, phone, permissions, isActive, password } = req.body || {};
  if (typeof name === 'string' && name.trim()) target.name = name.trim().slice(0, 60);

  if (typeof phone === 'string' && phone.trim()) {
    const cleanPhone = normalizeDigits(phone).replace(/\D/g, '');
    if (!/^09\d{9}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'شماره موبایل نامعتبر است.' });
    }
    for (const other of admins.values()) {
      if (other.id !== target.id && other.phone === cleanPhone) {
        return res.status(400).json({ error: 'این شماره موبایل متعلق به مدیر دیگری است.' });
      }
    }
    target.phone = cleanPhone;
  }

  if (Array.isArray(permissions) && !target.isSuperAdmin) {
    const validPerms = permissions.filter((p: unknown): p is AdminPermission =>
      ALL_ADMIN_PERMISSIONS.includes(p as AdminPermission)
    );
    if (validPerms.length === 0) {
      return res.status(400).json({ error: 'مدیر باید حداقل یک دسترسی داشته باشد.' });
    }
    target.permissions = validPerms;
  }

  if (typeof isActive === 'boolean' && !target.isSuperAdmin) {
    target.isActive = isActive;
  }

  if (typeof password === 'string' && password.length > 0) {
    if (password.length < 6) {
      return res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
    }
    const { hash, salt } = hashPassword(password);
    target.passwordHash = hash;
    target.passwordSalt = salt;
  }

  return res.json({ success: true, manager: sanitizeAdmin(target) });
});

app.delete('/api/admin/managers/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_admins');
  if (!admin) return;

  const target = admins.get(req.params.id);
  if (!target) return res.status(404).json({ error: 'مدیر یافت نشد.' });
  if (target.isSuperAdmin) {
    return res.status(403).json({ error: 'مدیر کل سیستم قابل حذف نیست.' });
  }
  if (target.id === admin.id) {
    return res.status(400).json({ error: 'نمی‌توانید حساب خودتان را حذف کنید.' });
  }

  admins.delete(target.id);
  return res.json({ success: true });
});

// Users & Wallet Moderation
app.get('/api/admin/users', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_users_wallet');
  if (!admin) return;

  return res.json({
    users: Array.from(users.values()),
    transactions: transactions.slice(0, 100),
  });
});

app.post('/api/admin/users/:id/toggle-ban', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_users_wallet');
  if (!admin) return;

  const target = users.get(req.params.id);
  if (!target) return res.status(404).json({ error: 'کاربر یافت نشد.' });

  target.isBanned = !target.isBanned;
  return res.json({ success: true, user: target });
});

app.post('/api/admin/users/:id/adjust-balance', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_users_wallet');
  if (!admin) return;

  const target = users.get(req.params.id);
  if (!target) return res.status(404).json({ error: 'کاربر یافت نشد.' });

  const type = req.body?.type === 'debit' ? 'debit' : 'credit';
  const amount = Math.floor(Number(req.body?.amount) || 0);
  const note = String(req.body?.note || '').trim().slice(0, 120);

  if (!Number.isFinite(amount) || amount < 1000) {
    return res.status(400).json({ error: 'مبلغ باید حداقل ۱،۰۰۰ تومان باشد.' });
  }
  if (type === 'debit' && target.balance < amount) {
    return res.status(400).json({ error: 'موجودی فعلی کاربر کمتر از مبلغ کسر است.' });
  }

  target.balance = type === 'credit' ? target.balance + amount : target.balance - amount;

  const tx: Transaction = {
    id: `tx_${Date.now()}_${crypto.randomInt(10, 99)}`,
    userId: target.id,
    type: type === 'credit' ? 'deposit' : 'withdraw',
    amount,
    status: 'successful',
    title: type === 'credit' ? 'افزایش موجودی توسط مدیریت' : 'کسر موجودی توسط مدیریت',
    description: note || `تعدیل دستی توسط ${admin.name}`,
    date: 'هم‌اکنون',
    trackingCode: `ADM-${crypto.randomInt(100000, 999999)}`,
  };
  transactions.unshift(tx);

  io.emit('user:balance_updated', { userId: target.id, balance: target.balance, stats: target.stats });
  return res.json({ success: true, user: target, transaction: tx });
});

app.post('/api/admin/transactions/:id/resolve', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_users_wallet');
  if (!admin) return;

  const tx = transactions.find((t) => t.id === req.params.id);
  if (!tx) return res.status(404).json({ error: 'تراکنش یافت نشد.' });
  if (tx.status !== 'pending') {
    return res.status(400).json({ error: 'این تراکنش قبلاً تعیین وضعیت شده است.' });
  }

  const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
  if (decision === 'approve') {
    tx.status = 'successful';
    tx.description = `${tx.description} (تایید شده توسط ${admin.name})`;
  } else {
    tx.status = 'failed';
    tx.description = `${tx.description} (رد و عودت وجه توسط ${admin.name})`;
    const targetUser = users.get(tx.userId);
    if (targetUser && tx.type === 'withdraw') {
      targetUser.balance += tx.amount;
      io.emit('user:balance_updated', {
        userId: targetUser.id,
        balance: targetUser.balance,
        stats: targetUser.stats,
      });
    }
  }

  return res.json({ success: true, transaction: tx });
});

// Site-Wide Settings Update
app.put('/api/admin/site/settings', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res, 'manage_site_settings');
  if (!admin) return;

  const body = req.body || {};
  if (typeof body.siteTitle === 'string' && body.siteTitle.trim()) {
    siteSettings.siteTitle = body.siteTitle.trim().slice(0, 60);
  }
  if (typeof body.siteSubtitle === 'string') {
    siteSettings.siteSubtitle = body.siteSubtitle.trim().slice(0, 80);
  }
  if (typeof body.announcementText === 'string') {
    siteSettings.announcementText = body.announcementText.trim().slice(0, 240);
  }
  if (typeof body.showAnnouncement === 'boolean') {
    siteSettings.showAnnouncement = body.showAnnouncement;
  }
  if (typeof body.maintenanceMode === 'boolean') {
    siteSettings.maintenanceMode = body.maintenanceMode;
  }
  if (typeof body.maintenanceMessage === 'string' && body.maintenanceMessage.trim()) {
    siteSettings.maintenanceMessage = body.maintenanceMessage.trim().slice(0, 240);
  }
  if (typeof body.registrationEnabled === 'boolean') {
    siteSettings.registrationEnabled = body.registrationEnabled;
  }
  if (typeof body.wheelEnabled === 'boolean') {
    siteSettings.wheelEnabled = body.wheelEnabled;
  }
  if (Number.isFinite(Number(body.wheelSpinPrice)) && Number(body.wheelSpinPrice) >= 0) {
    siteSettings.wheelSpinPrice = Math.floor(Number(body.wheelSpinPrice));
  }
  if (typeof body.supportTelegram === 'string' && body.supportTelegram.trim()) {
    siteSettings.supportTelegram = body.supportTelegram.trim().slice(0, 60);
  }
  if (Number.isFinite(Number(body.minDeposit)) && Number(body.minDeposit) >= 1000) {
    siteSettings.minDeposit = Math.floor(Number(body.minDeposit));
  }
  if (Number.isFinite(Number(body.minWithdraw)) && Number(body.minWithdraw) >= 10000) {
    siteSettings.minWithdraw = Math.floor(Number(body.minWithdraw));
  }
  if (typeof body.rulesText === 'string' && body.rulesText.trim()) {
    siteSettings.rulesText = body.rulesText.trim().slice(0, 2000);
  }

  io.emit('site:settings_updated', siteSettings);
  return res.json({ success: true, settings: siteSettings });
});

// ==========================================
// SOCKET.IO REAL-TIME LOGIC
// ==========================================

function removeSocketPlayerFromRoom(socket: Socket, roomId: string, userId: string) {
  const room = rooms.get(roomId);
  if (!room) return;

  socket.leave(roomId);
  const joinedRooms = (socket.data.joinedRooms as Set<string> | undefined);
  joinedRooms?.delete(roomId);

  // Check if any other connected socket in this room still represents userId
  const roomSocketIds = io.sockets.adapter.rooms.get(roomId);
  let stillConnectedElsewhere = false;
  if (roomSocketIds && userId) {
    for (const sid of roomSocketIds) {
      const otherSocket = io.sockets.sockets.get(sid);
      if (otherSocket && otherSocket.data?.userId === userId && otherSocket.data?.joinedRooms?.has(roomId)) {
        stillConnectedElsewhere = true;
        break;
      }
    }
  }

  if (!stillConnectedElsewhere && userId) {
    room.connectedPlayers = room.connectedPlayers.filter((p) => p.id !== userId);
    io.to(roomId).emit('room:players_update', room.connectedPlayers);
    io.emit('lobby:rooms_update', Array.from(rooms.values()));
  }
}

io.on('connection', (socket: Socket) => {
  socket.data.joinedRooms = new Set<string>();
  socket.onAny(() => {
    setImmediate(scheduleStatePersistence);
  });

  // Join lobby
  socket.on('join:lobby', () => {
    socket.join('lobby');
    socket.emit('lobby:rooms_update', Array.from(rooms.values()));
    socket.emit('site:settings_updated', siteSettings);
  });

  // Admin Live Spectator Subscription (joins room updates WITHOUT adding to connectedPlayers)
  socket.on('admin:spectate_room', ({ roomId, token }: { roomId: string; token: string }) => {
    const adminId = verifyAdminToken(String(token || ''));
    const admin = adminId ? admins.get(adminId) : null;
    if (!admin || !admin.isActive || !hasAdminPermission(admin, ['live_spectate', 'manage_rooms'])) {
      socket.emit('error:message', { message: 'دسترسی بازدید زنده تایید نشد.' });
      return;
    }

    const room = rooms.get(roomId);
    if (!room) return;

    socket.join(roomId);
    socket.emit('admin:spectate_snapshot', {
      room,
      chat: roomChats.get(roomId) || [],
    });
  });

  socket.on('admin:leave_spectate', ({ roomId }: { roomId: string }) => {
    if (roomId) socket.leave(roomId);
  });

  // Join game room
  socket.on('join:room', ({ roomId, userId, userName, userAvatar }: { roomId: string; userId: string; userName: string; userAvatar?: string }) => {
    const room = rooms.get(roomId);
    if (!room || room.isEnabled === false) return;

    socket.join(roomId);
    socket.data.userId = userId;
    (socket.data.joinedRooms as Set<string>).add(roomId);

    // Track connected player
    const existingIdx = room.connectedPlayers.findIndex((p) => p.id === userId);
    if (existingIdx === -1) {
      room.connectedPlayers.push({
        id: userId,
        name: userName || 'بازیکن',
        avatar: userAvatar || '',
      });
    }

    // Send room snapshot
    socket.emit('room:state', room);
    io.to(roomId).emit('room:players_update', room.connectedPlayers);
    io.emit('lobby:rooms_update', Array.from(rooms.values()));
  });

  // Leave room
  socket.on('leave:room', ({ roomId, userId }: { roomId: string; userId: string }) => {
    removeSocketPlayerFromRoom(socket, roomId, userId || socket.data.userId || '');
  });

  // Clean up connectedPlayers on abrupt socket disconnect (mobile background/tab close)
  socket.on('disconnect', () => {
    const userId = String(socket.data.userId || '');
    const joinedRooms = Array.from((socket.data.joinedRooms as Set<string>) || []);
    for (const rId of joinedRooms) {
      removeSocketPlayerFromRoom(socket, rId, userId);
    }
  });

  // Buy Ticket
  socket.on('buy:ticket', ({ roomId, userId, count }: { roomId: string; userId: string; count?: number }) => {
    if (siteSettings.maintenanceMode) {
      socket.emit('error:message', { message: siteSettings.maintenanceMessage });
      return;
    }

    const room = rooms.get(roomId);
    const user = users.get(userId);
    if (!room || !user) {
      socket.emit('error:message', { message: 'اطلاعات اتاق یا کاربر یافت نشد. لطفاً دوباره وارد شوید.' });
      return;
    }
    if (user.isBanned) {
      socket.emit('error:message', { message: 'حساب کاربری شما مسدود شده است.' });
      return;
    }
    if (room.isEnabled === false) {
      socket.emit('error:message', { message: 'این میز در حال حاضر توسط مدیریت غیرفعال شده است.' });
      return;
    }

    if (room.status === 'playing' && room.tickets.length === 0) {
      room.status = 'waiting';
      room.countdown = 180;
    }

    if (room.status === 'playing') {
      socket.emit('error:message', { message: 'بازی در حال قرعه‌کشی است؛ لطفاً تا پایان این دور صبر کنید.' });
      return;
    }

    if (room.status === 'ended') {
      socket.emit('error:message', { message: 'این دور به پایان رسیده است؛ چند ثانیه تا شروع دور جدید صبر کنید.' });
      return;
    }

    socket.join(roomId);

    const ticketsToBuy = Math.max(1, Math.min(6, Math.floor(Number(count) || 1)));
    const currentSold = room.participants.reduce((sum, p) => sum + p.cardsCount, 0);
    if (currentSold + ticketsToBuy > room.maxCards) {
      socket.emit('error:message', { message: 'ظرفیت کارت‌های این اتاق تکمیل شده است.' });
      return;
    }

    const totalCost = room.cardPrice * ticketsToBuy;

    if (user.balance < totalCost) {
      socket.emit('error:message', { message: 'موجودی کیف پول شما برای خرید کارت کافی نیست. ابتدا کیف پول خود را شارژ کنید.' });
      return;
    }

    // Deduct cost
    user.balance -= totalCost;
    user.stats.gamesPlayed += ticketsToBuy;

    const newTickets: Ticket[] = [];
    for (let i = 0; i < ticketsToBuy; i++) {
      const matrix = generateTombolaTicket();
      const ticket: Ticket = {
        id: `tkt_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        userId: user.id,
        userName: user.name,
        roomId,
        matrix,
        marked: [
          [false, false, false, false, false, false, false, false, false],
          [false, false, false, false, false, false, false, false, false],
          [false, false, false, false, false, false, false, false, false],
        ],
      };
      room.tickets.push(ticket);
      newTickets.push(ticket);
    }

    // Record transaction
    transactions.unshift({
      id: `tx_${Date.now()}`,
      userId: user.id,
      type: 'card_purchase',
      amount: totalCost,
      status: 'successful',
      title: `خرید ${ticketsToBuy} کارت دبرنا`,
      description: `اتاق ${room.name}`,
      date: 'هم‌اکنون',
      trackingCode: `TKT-${Math.floor(100000 + Math.random() * 900000)}`,
    });

    // Update participants list
    const pIndex = room.participants.findIndex((p) => p.id === user.id);
    if (pIndex !== -1) {
      room.participants[pIndex].cardsCount += ticketsToBuy;
    } else {
      room.participants.unshift({
        id: user.id,
        name: user.name,
        avatar: user.name.slice(0, 1),
        cardsCount: ticketsToBuy,
      });
    }

    // Notify user with their new tickets and updated balance
    socket.emit('ticket:bought', { roomId, tickets: newTickets, balance: user.balance });

    // Check if 30 cards capacity reached
    const totalCardsSold = room.participants.reduce((sum, p) => sum + p.cardsCount, 0);
    if (totalCardsSold >= room.maxCards) {
      startGameForRoom(roomId);
    } else {
      io.to(roomId).emit('room:state', room);
      socket.emit('room:state', room);
      io.emit('lobby:rooms_update', Array.from(rooms.values()));
    }
  });

  // Fast start room trigger or advance to fresh waiting round after game ends
  socket.on('start:game_now', ({ roomId }: { roomId: string }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    if (room.status === 'ended') {
      resetRoomToWaiting(roomId);
      return;
    }
    if (room.status === 'playing') return;
    if (room.tickets.length === 0) {
      socket.emit('error:message', { message: 'برای شروع بازی ابتدا حداقل یک برگه خریداری کنید.' });
      return;
    }
    startGameForRoom(roomId);
  });

  // In-room chat
  socket.on('chat:message', ({ roomId, userId, userName, text }: { roomId: string; userId: string; userName: string; text: string }) => {
    const cleanText = String(text || '').trim().slice(0, 300);
    if (!cleanText || !roomId) return;

    const msg: RoomChatMessage = {
      id: `msg_${Date.now()}`,
      userId,
      userName,
      text: cleanText,
      time: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
    };

    const existingChat = roomChats.get(roomId) || [];
    existingChat.push(msg);
    if (existingChat.length > 40) existingChat.shift();
    roomChats.set(roomId, existingChat);

    io.to(roomId).emit('chat:broadcast', msg);
  });
});

// ==========================================
// VITE DEV MIDDLEWARE / STATIC PROD SERVING
// ==========================================

let viteServer: { close: () => Promise<void> } | null = null;

async function startServer() {
  if (database) {
    try {
      await runDatabaseMigrations();
      await loadPersistentState();
    } catch (dbErr) {
      console.warn('[AI Studio] Database connection/migration failed — falling back to in-memory store:', dbErr);
      await database.end().catch(() => undefined);
      database = null;
    }
  }
  startGameEngine();

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        ws: {
          server: httpServer,
          path: '/__vite_hmr',
        },
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  httpServer.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`[Deberna Land] Server & Socket.io running on port ${PORT}`);
  });
}

async function shutdown() {
  try {
    await viteServer?.close();
  } catch (viteErr) {
    console.error('Failed to close Vite server cleanly:', viteErr);
  }
  io.close();
  httpServer.closeAllConnections?.();
  httpServer.close(async (error) => {
    if (error) {
      console.error('Failed to close the HTTP server cleanly:', error);
      process.exitCode = 1;
    }

    try {
      await flushPersistentState();
      await database?.end();
    } catch (persistError) {
      console.error('Failed to flush application state during shutdown:', persistError);
      process.exitCode = 1;
    }
    process.exit(process.exitCode ?? 0);
  });
}

export { app };

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exitCode = 1;
  });
}
