/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Plus, Landmark, Users, Sparkles, ChevronLeft, Crown, Coins } from 'lucide-react';
import { User, GameRoom } from '../types';
import { PWAInstallBanner } from '../components/PWAInstallBanner';

interface DashboardViewProps {
  user: User | null;
  rooms: GameRoom[];
  onOpenDeposit: () => void;
  onGoToLobby: () => void;
  onNavigateTab: (tab: 'wheel' | 'wallet' | 'rules' | 'profile') => void;
  onOpenAuth: () => void;
  onSelectRoom: (roomId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  rooms,
  onOpenDeposit,
  onGoToLobby,
  onNavigateTab,
  onOpenAuth,
  onSelectRoom,
}) => {
  const enabledRooms = rooms.filter((r) => r.isEnabled !== false);

  return (
    <div className="space-y-4 pb-24 pt-1 max-w-6xl mx-auto px-3 sm:px-4 animate-fade-in text-right">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* Right Column (in RTL): Profile, Vault & Start Game */}
        <div className="lg:col-span-7 space-y-4">
          {/* 1. User Profile Card (Royal Black & Gold Foil Style) */}
          <div className="card-3d rounded-3xl p-4 sm:p-5 flex items-center justify-between gap-3 border border-amber-500/30 shadow-2xl">
            <div className="flex items-center gap-3 min-w-0">
              {/* 3D Gold Ball Avatar */}
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full ball-3d p-0.5 shadow-xl flex items-center justify-center shrink-0 border border-amber-300">
                <div className="w-full h-full rounded-full bg-[#120e04] flex items-center justify-center text-amber-300 font-black text-xl">
                  {user?.name ? user.name[0] : 'د'}
                </div>
              </div>

              <div className="text-right min-w-0">
                <h2 className="text-sm sm:text-lg font-black text-white truncate">
                  {user ? user.name : 'کاربر دبرنا لند'}
                </h2>
                <span className="text-[11px] text-amber-400 font-mono font-bold truncate block">
                  {user ? `@${user.username}` : 'میهمان'}
                </span>
              </div>
            </div>

            <div className="shrink-0">
              {!user ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAuth();
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl btn-3d-gold text-slate-950 font-black text-xs shadow-md"
                >
                  ورود با پیامک
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateTab('profile')}
                  className="min-h-[44px] text-[11px] px-3 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/50 font-bold inline-flex items-center gap-1"
                >
                  <Crown className="w-3 h-3 text-amber-400" />
                  <span>پروفایل</span>
                </button>
              )}
            </div>
          </div>

          {/* 2. Middle Luxury Casino Gold Vault Card */}
          <div className="rounded-3xl p-4 sm:p-6 shadow-2xl flex items-center justify-between gap-3 relative overflow-hidden bg-gradient-to-r from-[#2d2006] via-[#3a2907] to-[#1c1303] border-2 border-amber-500/70 glow-gold">
            <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-amber-400/10 pointer-events-none" />

            {/* Right (in RTL): موجودی حساب & Amount & 3D Gold Bank Badge */}
            <div className="relative z-10 flex items-center gap-3 text-right min-w-0">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full ball-3d text-slate-950 flex items-center justify-center shadow-xl shrink-0 border border-amber-200">
                <Landmark className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />
              </div>

              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-amber-300/90 flex items-center gap-1">
                  <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="truncate">موجودی کیف پول</span>
                </div>
                <div className="text-xl sm:text-3xl font-black font-mono tabular-nums mt-0.5 text-[#FFE600] drop-shadow-[0_2px_10px_rgba(255,230,0,0.4)] truncate">
                  {user ? user.balance.toLocaleString('fa-IR') : '۰'}{' '}
                  <span className="text-xs font-bold font-sans text-amber-200/80 mr-1">تومان</span>
                </div>
              </div>
            </div>

            {/* Left (in RTL): + افزایش (3D Green Chip Button) */}
            <button
              onClick={onOpenDeposit}
              className="relative z-10 min-h-[44px] px-4 sm:px-6 rounded-2xl btn-3d-green font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 text-white active:scale-95 shadow-xl shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>افزایش</span>
            </button>
          </div>

          {/* 3. 3D Luxury Gold Start Game Button */}
          <button
            type="button"
            onClick={onGoToLobby}
            className="w-full rounded-3xl p-5 sm:p-7 text-center transition-all flex flex-col items-center justify-center space-y-1 relative overflow-hidden btn-3d-gold border-2 border-amber-300/50 shadow-2xl active:scale-[0.98]"
          >
            <div className="flex items-center justify-center gap-2 text-lg sm:text-2xl font-black text-slate-950 drop-shadow-sm">
              <span>شروع بازی در دبرنا لند</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-900 font-bold opacity-90">
              ورود زنده به تالارهای بازی و رقابت با بازیکنان آنلاین
            </p>
          </button>

          {/* PWA Web App Install Banner (shows only when installable/iOS & not dismissed) */}
          <PWAInstallBanner />
        </div>

        {/* Left Column (in RTL): Live Rooms Fast Access */}
        <div className="lg:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold text-white px-1">
            <span className="flex items-center gap-1 text-amber-300 font-bold">
              <Sparkles className="w-4 h-4 text-amber-400" />
              اتاق‌های زنده دبرنا لند
            </span>
            <button
              onClick={onGoToLobby}
              className="min-h-[36px] text-amber-400 hover:text-amber-300 hover:underline flex items-center gap-1 font-bold"
            >
              <span>مشاهده همه</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            {enabledRooms.slice(0, 4).map((room) => (
              <div
                key={room.id}
                className="card-3d-interactive rounded-2xl p-3.5 border border-amber-500/25 text-right flex flex-col justify-between space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-black text-white truncate">{room.name}</span>
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b] shrink-0" />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2">
                  <span>
                    قیمت کارت:{' '}
                    <span className="font-bold font-mono tabular-nums text-amber-400">
                      {room.cardPrice.toLocaleString('fa-IR')} ت
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-400 flex items-center gap-1 shrink-0 font-mono">
                    <Users className="w-3 h-3 text-amber-400/70" />
                    {room.status === 'playing'
                      ? 'در حال قرعه‌کشی'
                      : `شروع تا ${(room.countdown ?? 0).toLocaleString('fa-IR')}ث`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectRoom(room.id)}
                  className="w-full min-h-[44px] rounded-xl btn-3d-green text-white text-xs font-black"
                >
                  ورود به اتاق
                </button>
              </div>
            ))}
            {enabledRooms.length === 0 && (
              <div className="sm:col-span-2 lg:col-span-1 card-3d rounded-2xl p-4 text-center">
                <p className="text-sm font-bold text-slate-200">فعلاً اتاق بازی فعالی وجود ندارد.</p>
                <p className="mt-1 text-xs text-slate-400">کمی بعد دوباره سر بزنید.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
