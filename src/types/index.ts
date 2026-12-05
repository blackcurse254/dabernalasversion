/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface User {
  id: string;
  phone: string;
  name: string;
  username: string;
  avatar: string;
  balance: number;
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
  type: 'deposit' | 'withdraw' | 'card_purchase' | 'game_prize' | 'wheel_prize' | 'wheel_purchase';
  amount: number;
  status: 'successful' | 'pending' | 'failed';
  title: string;
  description: string;
  date: string;
  trackingCode: string;
  sheba?: string;
}

export type TicketMatrix = number[][]; // 3 rows x 9 cols

export interface Ticket {
  id: string;
  userId: string;
  userName: string;
  roomId: string;
  matrix: TicketMatrix;
  marked: boolean[][];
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
  line1Prize: number; // جایزه فعلی متناسب با کارت‌های فروخته‌شده
  line2Prize: number;
  tombolaPrize: number; // جایزه فعلی متناسب با کارت‌های فروخته‌شده
  baseLine1Prize?: number; // جایزه در ظرفیت کامل
  baseLine2Prize?: number;
  baseTombolaPrize?: number; // جایزه در ظرفیت کامل
  status: 'waiting' | 'playing' | 'ended';
  roundId?: string;
  isPaused?: boolean;
  isEnabled?: boolean;
  countdown: number; // Countdown in seconds (e.g. 172 for 02:52)
  drawnNumbers: number[];
  currentDrawnNumber: number | null;
  tickets: Ticket[];
  connectedPlayers: { id: string; name: string; avatar: string }[];
  participants: Participant[];
  winners: {
    line1?: { userId: string; name: string; prize: number; ticketId?: string; atNumber: number };
    line2?: { userId: string; name: string; prize: number; ticketId?: string; atNumber: number };
    tombola?: { userId: string; name: string; prize: number; ticketId?: string; atNumber: number };
  };
}

export type TabType = 'home' | 'wheel' | 'wallet' | 'rules' | 'profile';

export type AdminPermission =
  | 'manage_rooms'
  | 'live_spectate'
  | 'manage_users_wallet'
  | 'manage_site_settings'
  | 'manage_admins';

export interface AdminAccount {
  id: string;
  name: string;
  username: string;
  phone: string;
  isSuperAdmin: boolean;
  isActive: boolean;
  permissions: AdminPermission[];
  createdAt: string;
  lastLoginAt?: string;
}

export interface SiteSettings {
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

export interface RoomChatMessage {
  id: string;
  userId: string;
  userName: string;
  text: string;
  time: string;
}

export interface AdminOverviewStats {
  totalUsers: number;
  onlinePlayers: number;
  totalRooms: number;
  activePlayingRooms: number;
  totalSoldCards: number;
  totalTransactionsVolume: number;
  pendingWithdrawals: number;
  totalAdmins: number;
}

