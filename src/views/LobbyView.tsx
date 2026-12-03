/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowRight, Trophy, Sparkles, Users, Clock, Crown, DoorOpen } from 'lucide-react';
import { GameRoom } from '../types';

interface LobbyViewProps {
  rooms: GameRoom[];
  onSelectRoom: (roomId: string) => void;
  onBack: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  rooms,
  onSelectRoom,
  onBack,
}) => {
  const enabledRooms = rooms.filter((r) => r.isEnabled !== false);
  const goldRoom = enabledRooms.find((r) => r.id === 'gold_vip') || enabledRooms[0];
  const regularRooms = enabledRooms.filter((r) => r.id !== goldRoom?.id);

  return (
    <div className="space-y-4 pb-24 pt-1 max-w-5xl mx-auto px-3 sm:px-4 animate-fade-in text-right">
      {/* Top Header */}
      <div className="relative flex items-center justify-between pb-2 mb-1">
        <button
          onClick={onBack}
          className="w-11 h-11 rounded-xl bg-[#111319] border border-amber-500/30 text-amber-400 hover:text-white flex items-center justify-center transition-colors shadow-sm"
          title="بازگشت به خانه"
          aria-label="بازگشت به خانه"
        >
          <ArrowRight className="w-5 h-5" />
        </button>

        <div className="text-center absolute inset-x-0 pointer-events-none">
          <h1 className="text-base sm:text-lg font-black text-white">تالارهای بازی دبرنا لند</h1>
          <p className="text-[11px] text-slate-400 font-medium">اتاق مورد نظر خود را انتخاب کنید</p>
        </div>

        <div className="w-11" />
      </div>

      {/* 1. 3D Golden VIP Room (Luxury Casino Style) */}
      {goldRoom && (
        <div
          className="rounded-3xl bg-gradient-to-r from-[#173b3d] via-[#17474a] to-[#102b38] border border-teal-300/40 p-4 sm:p-5 shadow-xl flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3.5 relative overflow-hidden transition-all"
        >
          <div className="absolute top-0 right-0 w-36 h-36 bg-teal-300/10 blur-2xl pointer-events-none" />

          {/* Right (in RTL): Gold Trophy Icon, Title & Badges */}
          <div className="flex items-center gap-3 relative z-10 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full ball-3d border border-teal-100/70 flex items-center justify-center text-slate-950 shadow-lg shrink-0">
              <Trophy className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>

            <div className="text-right min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm sm:text-base font-black text-white truncate">
                  {goldRoom.name || 'اتاق دبرنا طلایی VIP'}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black shadow-sm inline-flex items-center gap-0.5 shrink-0">
                  <Crown className="w-3 h-3" />
                  ویژه
                </span>
              </div>
              <div className="text-[11px] text-teal-100 mt-0.5 flex items-center gap-1 font-bold truncate">
                <Sparkles className="w-3.5 h-3.5 text-teal-200 shrink-0" />
                <span className="truncate">
                  جایزه دبرنا پر: {goldRoom.tombolaPrize.toLocaleString('fa-IR')} تومان
                </span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-slate-300 mt-1 font-mono">
                <span className="flex items-center gap-1">
                  <Users className="w-3 h-3" />
                  {(goldRoom.connectedPlayers?.length || 0).toLocaleString('fa-IR')} آنلاین
                </span>
                <span>·</span>
                <span>
                  {goldRoom.status === 'playing'
                    ? 'در حال قرعه‌کشی'
                    : `شروع: ${(goldRoom.countdown ?? 0).toLocaleString('fa-IR')}ث`}
                </span>
              </div>
            </div>
          </div>

          {/* Left (in RTL): 3D Gold Button */}
          <button
            type="button"
            onClick={() => onSelectRoom(goldRoom.id)}
            className="min-h-[48px] px-6 rounded-2xl btn-3d-gold text-slate-950 font-black text-xs sm:text-sm shadow-lg active:scale-95 shrink-0 relative z-10 inline-flex items-center justify-center gap-2"
          >
            <DoorOpen className="w-4 h-4" />
            ورود به تالار
          </button>
        </div>
      )}

      {/* 2. Regular 3D Rooms Grid (Obsidian & Gold Edges) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {regularRooms.map((room) => {
          const isPlaying = room.status === 'playing';
          const soldCards =
            room.tickets?.length ||
            room.participants?.reduce((sum, p) => sum + p.cardsCount, 0) ||
            0;
          const onlineCount = room.connectedPlayers?.length || 0;

          return (
            <div
              key={room.id}
              className="group card-3d-interactive rounded-2xl p-3.5 sm:p-4 shadow-lg flex items-center justify-between gap-3 border border-teal-500/20"
            >
              {/* Right Column (in RTL): Stake Card & Real-time status */}
              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <div className="text-xs sm:text-sm font-black text-white truncate">{room.name}</div>

                {/* 3D Banknote graphic with gold tint */}
                <div className="w-full h-14 sm:h-16 rounded-xl overflow-hidden border border-amber-500/35 bg-gradient-to-r from-[#171308] via-[#241c0a] to-[#120e05] flex items-center justify-between px-2.5 sm:px-3 shadow-inner gap-2">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full ball-3d flex items-center justify-center text-[11px] font-black text-slate-950 border border-amber-300 shrink-0">
                    دبرنا
                  </div>
                  <div className="text-left min-w-0">
                    <div className="text-[10px] text-slate-300">بهای هر کارت</div>
                    <div className="text-xs sm:text-sm font-black text-white font-mono tabular-nums truncate">
                      {room.cardPrice.toLocaleString('fa-IR')}{' '}
                      <span className="text-[9px] text-slate-300 font-sans">تومان</span>
                    </div>
                  </div>
                </div>

                {/* Real-time Status */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                  <span className="flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                    {isPlaying ? (
                      <span className="text-amber-300 font-bold">در حال بازی</span>
                    ) : (
                      <span>شروع: {(room.countdown ?? 0).toLocaleString('fa-IR')}ث</span>
                    )}
                  </span>
                  <span>·</span>
                  <span className="flex items-center gap-1">
                    <Users className="w-3 h-3 text-emerald-400 shrink-0" />
                    {onlineCount.toLocaleString('fa-IR')} آنلاین
                  </span>
                </div>
              </div>

              {/* Left Column (in RTL): Capsule badge + 3D Green "ورود" Button */}
              <div className="flex flex-col items-end gap-2 shrink-0">
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-600/70 font-mono tabular-nums">
                  {soldCards.toLocaleString('fa-IR')} / {room.maxCards.toLocaleString('fa-IR')} کارت
                </span>

                <button
                  type="button"
                  onClick={() => onSelectRoom(room.id)}
                  className="min-h-[44px] px-5 sm:px-6 rounded-xl btn-3d-green text-white font-black text-xs sm:text-sm active:scale-95 shadow-md"
                >
                  ورود
                </button>
              </div>
            </div>
          );
        })}
        {regularRooms.length === 0 && !goldRoom && (
          <div className="md:col-span-2 card-3d rounded-2xl p-6 text-center">
            <div className="mx-auto mb-3 w-12 h-12 rounded-2xl bg-slate-800 text-teal-200 flex items-center justify-center">
              <Clock className="w-6 h-6" />
            </div>
            <h2 className="text-sm font-bold text-white">فعلاً اتاق بازی فعالی وجود ندارد</h2>
            <p className="mt-1 text-xs text-slate-400">لطفاً کمی بعد دوباره بررسی کنید.</p>
          </div>
        )}
      </div>
    </div>
  );
};
