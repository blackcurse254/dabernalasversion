/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  User,
  Transaction,
  GameRoom,
  AdminAccount,
  AdminPermission,
  SiteSettings,
  AdminOverviewStats,
  RoomChatMessage,
} from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '') || '/api';

let memoryToken: string | null = null;
let adminMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function setAdminAuthToken(token: string | null) {
  adminMemoryToken = token;
}

export function getAdminAuthToken(): string | null {
  return adminMemoryToken;
}

function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  return headers;
}

function getAdminAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (adminMemoryToken) {
    headers.Authorization = `Bearer ${adminMemoryToken}`;
  }
  return headers;
}

async function parseJsonSafe(res: Response) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { error: `خطای ارتباط با سرور (${res.status})` };
  }
}

export async function sendOtp(
  phone: string
): Promise<{ success: boolean; message: string; testMode?: boolean; previewCode?: string; provider?: string }> {
  const res = await fetch(`${API_BASE}/auth/send-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ارسال کد تایید');
  return data;
}

export async function verifyOtp(phone: string, code: string): Promise<{ success: boolean; token: string; user: User }> {
  const res = await fetch(`${API_BASE}/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'کد تایید نادرست است');
  return data;
}

export async function fetchMe(token?: string): Promise<{ user: User | null }> {
  const activeToken = token || memoryToken;
  const res = await fetch(`${API_BASE}/auth/me`, {
    headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت اطلاعات کاربر');
  return data;
}

export async function updateProfile(payload: { userId?: string; name?: string; username?: string; avatar?: string }): Promise<{ success: boolean; user: User }> {
  const res = await fetch(`${API_BASE}/auth/update-profile`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ویرایش پروفایل');
  return data;
}

export async function fetchTransactions(userId?: string): Promise<{ transactions: Transaction[] }> {
  const res = await fetch(`${API_BASE}/wallet/transactions?userId=${encodeURIComponent(userId || '')}`, {
    headers: getAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت تراکنش‌ها');
  return data;
}

export async function requestDeposit(payload: { userId: string; amount: number; gateway: string }): Promise<{ success: boolean; trackingCode: string; amount: number }> {
  const res = await fetch(`${API_BASE}/wallet/deposit`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ثبت درخواست شارژ');
  return data;
}

export async function verifyDeposit(payload: { trackingCode: string; status: 'successful' | 'failed' }): Promise<{ success: boolean; balance?: number; transaction?: Transaction; error?: string }> {
  const res = await fetch(`${API_BASE}/wallet/deposit/verify`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در تایید تراکنش');
  return data;
}

export async function requestWithdraw(payload: { userId: string; amount: number; sheba: string; cardHolder: string; requestId: string }): Promise<{ success: boolean; message: string; balance: number; transaction: Transaction }> {
  const res = await fetch(`${API_BASE}/wallet/withdraw`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ثبت درخواست برداشت');
  return data;
}

export async function spinWheel(userId: string, requestId: string): Promise<{ success: boolean; prize: { index: number; type: string; value: number; label: string }; user: { balance: number; spinsLeft: number }; replayed?: boolean }> {
  const res = await fetch(`${API_BASE}/wheel/spin`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ userId, requestId }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در چرخاندن گردونه');
  return data;
}

export async function fetchRooms(): Promise<{ rooms: GameRoom[] }> {
  const res = await fetch(`${API_BASE}/rooms`);
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت لیست اتاق‌ها');
  return data;
}

export async function fetchSiteSettings(): Promise<{ settings: SiteSettings }> {
  const res = await fetch(`${API_BASE}/site/settings`);
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت تنظیمات سایت');
  return data;
}

// ==========================================
// ADMIN API FUNCTIONS
// ==========================================

export async function fetchAdminAuthStatus(): Promise<{ needsBootstrap: boolean; envConfigured: boolean }> {
  const res = await fetch(`${API_BASE}/admin/auth/status`);
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در بررسی وضعیت مدیریت');
  return data;
}

export async function bootstrapAdmin(payload: {
  name: string;
  username: string;
  phone: string;
  password: string;
  bootstrapSecret: string;
}): Promise<{ success: boolean; token: string; admin: AdminAccount }> {
  const res = await fetch(`${API_BASE}/admin/auth/bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ثبت مدیر کل');
  return data;
}

export async function loginAdminWithPassword(payload: {
  username: string;
  password: string;
}): Promise<{ success: boolean; token: string; admin: AdminAccount }> {
  const res = await fetch(`${API_BASE}/admin/auth/login-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'ورود ناموفق بود');
  return data;
}

export async function sendAdminOtp(phone: string): Promise<{
  success: boolean;
  testMode?: boolean;
  previewCode?: string;
  message: string;
}> {
  const res = await fetch(`${API_BASE}/admin/auth/send-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ارسال پیامک تایید مدیریت');
  return data;
}

export async function verifyAdminOtp(
  phone: string,
  code: string
): Promise<{ success: boolean; token: string; admin: AdminAccount }> {
  const res = await fetch(`${API_BASE}/admin/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'کد تایید مدیریت نادرست است');
  return data;
}

export async function fetchAdminOverview(): Promise<{
  stats: AdminOverviewStats;
  rooms: GameRoom[];
  recentTransactions: Transaction[];
}> {
  const res = await fetch(`${API_BASE}/admin/overview`, {
    headers: getAdminAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت آمار مدیریت');
  return data;
}

export async function createAdminRoom(payload: {
  name: string;
  cardPrice: number;
  maxCards: number;
  line1Prize: number;
  line2Prize: number;
  tombolaPrize: number;
  countdown?: number;
}): Promise<{ success: boolean; room: GameRoom }> {
  const res = await fetch(`${API_BASE}/admin/rooms`, {
    method: 'POST',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ایجاد اتاق جدید');
  return data;
}

export async function updateAdminRoom(
  roomId: string,
  payload: Partial<{
    name: string;
    cardPrice: number;
    maxCards: number;
    line1Prize: number;
    line2Prize: number;
    tombolaPrize: number;
    isEnabled: boolean;
  }>
): Promise<{ success: boolean; room: GameRoom }> {
  const res = await fetch(`${API_BASE}/admin/rooms/${encodeURIComponent(roomId)}`, {
    method: 'PUT',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در بروزرسانی اتاق');
  return data;
}

export async function deleteAdminRoom(roomId: string): Promise<{ success: boolean }> {
  const res = await fetch(`${API_BASE}/admin/rooms/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
    headers: getAdminAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در حذف اتاق');
  return data;
}

export async function controlAdminRoom(
  roomId: string,
  action: 'start_now' | 'pause' | 'resume' | 'draw_next' | 'reset'
): Promise<{ success: boolean; room: GameRoom }> {
  const res = await fetch(`${API_BASE}/admin/rooms/${encodeURIComponent(roomId)}/control`, {
    method: 'POST',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ action }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در اجرای دستور اتاق');
  return data;
}

export async function fetchAdminRoomSnapshot(roomId: string): Promise<{
  room: GameRoom;
  chat: RoomChatMessage[];
}> {
  const res = await fetch(`${API_BASE}/admin/rooms/${encodeURIComponent(roomId)}/snapshot`, {
    headers: getAdminAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت وضعیت زنده اتاق');
  return data;
}

export async function fetchAdminManagers(): Promise<{ managers: AdminAccount[] }> {
  const res = await fetch(`${API_BASE}/admin/managers`, {
    headers: getAdminAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت لیست مدیران');
  return data;
}

export async function createAdminManager(payload: {
  name: string;
  username: string;
  phone: string;
  password: string;
  permissions: AdminPermission[];
}): Promise<{ success: boolean; manager: AdminAccount }> {
  const res = await fetch(`${API_BASE}/admin/managers`, {
    method: 'POST',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در افزودن مدیر جدید');
  return data;
}

export async function updateAdminManager(
  managerId: string,
  payload: Partial<{
    name: string;
    phone: string;
    password: string;
    permissions: AdminPermission[];
    isActive: boolean;
  }>
): Promise<{ success: boolean; manager: AdminAccount }> {
  const res = await fetch(`${API_BASE}/admin/managers/${encodeURIComponent(managerId)}`, {
    method: 'PUT',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ویرایش مدیر');
  return data;
}

export async function deleteAdminManager(managerId: string): Promise<{ success: boolean }> {
  const res = await fetch(`${API_BASE}/admin/managers/${encodeURIComponent(managerId)}`, {
    method: 'DELETE',
    headers: getAdminAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در حذف مدیر');
  return data;
}

export async function fetchAdminUsers(): Promise<{ users: User[]; transactions: Transaction[] }> {
  const res = await fetch(`${API_BASE}/admin/users`, {
    headers: getAdminAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در دریافت لیست کاربران');
  return data;
}

export async function toggleBanUser(userId: string): Promise<{ success: boolean; user: User }> {
  const res = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}/toggle-ban`, {
    method: 'POST',
    headers: getAdminAuthHeaders(),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در تغییر وضعیت کاربر');
  return data;
}

export async function adjustUserBalance(
  userId: string,
  payload: { type: 'credit' | 'debit'; amount: number; note: string; requestId: string }
): Promise<{ success: boolean; user: User; transaction: Transaction }> {
  const res = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}/adjust-balance`, {
    method: 'POST',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در تعدیل موجودی');
  return data;
}

export async function resolveAdminTransaction(
  txId: string,
  decision: 'approve' | 'reject'
): Promise<{ success: boolean; transaction: Transaction }> {
  const res = await fetch(`${API_BASE}/admin/transactions/${encodeURIComponent(txId)}/resolve`, {
    method: 'POST',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ decision }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در تعیین وضعیت تراکنش');
  return data;
}

export async function updateSiteSettings(settings: Partial<SiteSettings>): Promise<{ success: boolean; settings: SiteSettings }> {
  const res = await fetch(`${API_BASE}/admin/site/settings`, {
    method: 'PUT',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(settings),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'خطا در ذخیره تنظیمات سایت');
  return data;
}

