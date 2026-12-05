/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { ArrowRight, AlertCircle } from 'lucide-react';
import confetti from 'canvas-confetti';
import { User } from '../types';
import { spinWheel } from '../services/api';
import { SoundEngine } from '../utils/audio';

interface LuckyWheelViewProps {
  user: User | null;
  wheelEnabled?: boolean;
  wheelSpinPrice?: number;
  onUpdateUser: (user: Partial<User>) => void;
  onOpenDeposit: () => void;
  onOpenAuth: () => void;
  onBack: () => void;
}

interface Sector {
  label: string;
  color: string;
  textColor: string;
}

// Exact 12 segments synced 1-to-1 with server /api/wheel/spin prizePool
const SECTORS_12: Sector[] = [
  { label: 'چرخش مجدد', color: '#10B981', textColor: '#FFFFFF' },
  { label: 'پوچ', color: '#06B6D4', textColor: '#FFFFFF' },
  { label: '۱۰ هزار', color: '#EAB308', textColor: '#000000' },
  { label: 'پوچ', color: '#10B981', textColor: '#FFFFFF' },
  { label: '۵ هزار', color: '#EC4899', textColor: '#FFFFFF' },
  { label: 'پوچ', color: '#06B6D4', textColor: '#FFFFFF' },
  { label: '۱۰ هزار', color: '#EAB308', textColor: '#000000' },
  { label: 'پوچ', color: '#EC4899', textColor: '#FFFFFF' },
  { label: '۵ هزار', color: '#8B5CF6', textColor: '#FFFFFF' },
  { label: 'چرخش مجدد', color: '#10B981', textColor: '#FFFFFF' },
  { label: '۲۵ هزار', color: '#EC4899', textColor: '#FFFFFF' },
  { label: '۲ شانس', color: '#06B6D4', textColor: '#FFFFFF' },
];

export const LuckyWheelView: React.FC<LuckyWheelViewProps> = ({
  user,
  wheelEnabled = true,
  wheelSpinPrice = 10000,
  onUpdateUser,
  onOpenDeposit,
  onOpenAuth,
  onBack,
}) => {
  const [isSpinning, setIsSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [wonPrize, setWonPrize] = useState<{ label: string; value: number; type: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; label: string; date: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const tickIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const spinTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spinRequestIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (tickIntervalRef.current) clearInterval(tickIntervalRef.current);
      if (spinTimeoutRef.current) clearTimeout(spinTimeoutRef.current);
    };
  }, []);

  const handleSpin = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!wheelEnabled) {
      setError('گردونه شانس در حال حاضر توسط مدیریت غیرفعال شده است.');
      return;
    }
    if (isSpinning) return;

    if (user.spinsLeft <= 0 && user.balance < wheelSpinPrice) {
      setError(
        `شما شانس رایگان ندارید و موجودی کافی برای خرید شانس (${wheelSpinPrice.toLocaleString('fa-IR')} تومان) موجود نیست.`
      );
      return;
    }

    setError(null);
    setWonPrize(null);
    setIsSpinning(true);

    try {
      const requestId = spinRequestIdRef.current || crypto.randomUUID();
      spinRequestIdRef.current = requestId;
      const res = await spinWheel(user.id, requestId);
      spinRequestIdRef.current = null;
      const sliceDeg = 360 / SECTORS_12.length;
      const targetIndex =
        typeof res.prize?.index === 'number' &&
        res.prize.index >= 0 &&
        res.prize.index < SECTORS_12.length
          ? res.prize.index
          : 0;

      // Exact cumulative rotation math so pointer always lands dead-center on targetIndex across repeated spins
      const extraRounds = 5 + Math.floor(Math.random() * 2);
      const currentMod = ((rotation % 360) + 360) % 360;
      const desiredMod = (360 - (targetIndex * sliceDeg + sliceDeg / 2)) % 360;
      const deltaMod = (desiredMod - currentMod + 360) % 360;
      const targetRotation = rotation + extraRounds * 360 + deltaMod;

      let ticks = 0;
      if (tickIntervalRef.current) clearInterval(tickIntervalRef.current);
      tickIntervalRef.current = setInterval(() => {
        SoundEngine.playTick();
        ticks++;
        if (ticks > 28 && tickIntervalRef.current) {
          clearInterval(tickIntervalRef.current);
        }
      }, 150);

      setRotation(targetRotation);

      if (spinTimeoutRef.current) clearTimeout(spinTimeoutRef.current);
      spinTimeoutRef.current = setTimeout(() => {
        if (tickIntervalRef.current) clearInterval(tickIntervalRef.current);
        setIsSpinning(false);

        const prizeInfo = {
          label: res.prize.label,
          value: res.prize.value,
          type: res.prize.type,
        };
        setWonPrize(prizeInfo);
        setHistory((prev) => [
          {
            id: `h_${Date.now()}`,
            label: res.prize.label,
            date: 'هم‌اکنون',
          },
          ...prev,
        ]);

        onUpdateUser({
          balance: res.user.balance,
          spinsLeft: res.user.spinsLeft,
        });

        if (prizeInfo.type !== 'empty') {
          SoundEngine.playWinFanfare();
          try {
            confetti({
              particleCount: 90,
              spread: 70,
              origin: { y: 0.6 },
            });
          } catch {
            // ignore
          }
        }
      }, 4500);
    } catch (err: unknown) {
      setIsSpinning(false);
      setError(err instanceof Error ? err.message : 'خطا در چرخاندن گردونه');
    }
  };

  return (
    <div className="space-y-4 pb-6 pt-1 max-w-5xl mx-auto px-3 sm:px-4 animate-fade-in text-right">
      {/* Top Header */}
      <div className="relative flex items-center justify-between pb-1">
        <button
          onClick={onBack}
          className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          title="بازگشت"
        >
          <ArrowRight className="w-5 h-5" />
        </button>

        <div className="text-center absolute inset-x-0 pointer-events-none">
          <h1 className="text-base sm:text-lg font-black text-white flex items-center justify-center gap-1.5">
            <span>گردونه شانس</span>
            <span>🎡</span>
          </h1>
        </div>

        <div className="w-[44px]" />
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          {user && user.balance < wheelSpinPrice && user.spinsLeft <= 0 && (
            <button
              onClick={onOpenDeposit}
              className="px-3 py-1.5 rounded-lg btn-3d-green text-white font-black text-[11px] shrink-0"
            >
              شارژ کیف پول
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Wheel Column */}
        <div className="lg:col-span-7 space-y-4">
          {/* Remaining Spins Indicator */}
          <div className="rounded-2xl bg-[#0e162f] border border-slate-800 p-3.5 sm:p-4 shadow-lg flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-400 font-medium">شانس رایگان باقیمانده</div>
              <div className="text-[11px] text-amber-300/80 font-bold mt-0.5">
                تعرفه هر چرخش عادی: {wheelSpinPrice.toLocaleString('fa-IR')} تومان
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-lg">🎯</span>
              <div className="w-9 h-9 rounded-full bg-[#f4a222] text-slate-950 font-black text-sm flex items-center justify-center shadow-md font-mono">
                {(user ? user.spinsLeft : 0).toLocaleString('fa-IR')}
              </div>
            </div>
          </div>

          {/* 12-Segment Wheel Card */}
          <div className="rounded-3xl card-3d border border-amber-500/30 p-5 sm:p-6 shadow-2xl flex flex-col items-center justify-center relative overflow-hidden glow-gold">
            <div className="relative w-60 h-60 xs:w-64 xs:h-64 sm:w-72 sm:h-72 flex items-center justify-center mb-6 max-w-full">
              {/* Top Gold Pointer */}
              <div className="absolute -top-3.5 z-30 flex flex-col items-center">
                <div className="w-5 h-6 bg-amber-400 border-2 border-amber-100 rounded-b shadow-xl transform rotate-180" />
              </div>

              {/* Wheel Frame */}
              <div
                className="w-full h-full rounded-full overflow-hidden shadow-2xl relative border-4 border-amber-500/50"
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transition: isSpinning ? 'transform 4.5s cubic-bezier(0.12, 0.8, 0.15, 1)' : 'none',
                }}
              >
                <svg viewBox="0 0 100 100" className="w-full h-full">
                  {SECTORS_12.map((sector, i) => {
                    const angle = 360 / 12;
                    const startAngle = i * angle;
                    const endAngle = (i + 1) * angle;

                    const x1 = 50 + 50 * Math.cos((Math.PI * (startAngle - 90)) / 180);
                    const y1 = 50 + 50 * Math.sin((Math.PI * (startAngle - 90)) / 180);
                    const x2 = 50 + 50 * Math.cos((Math.PI * (endAngle - 90)) / 180);
                    const y2 = 50 + 50 * Math.sin((Math.PI * (endAngle - 90)) / 180);

                    const pathData = `M 50 50 L ${x1} ${y1} A 50 50 0 0 1 ${x2} ${y2} Z`;

                    const midAngle = startAngle + angle / 2;
                    const tx = 50 + 33 * Math.cos((Math.PI * (midAngle - 90)) / 180);
                    const ty = 50 + 33 * Math.sin((Math.PI * (midAngle - 90)) / 180);

                    return (
                      <g key={i}>
                        <path d={pathData} fill={sector.color} stroke="#070B14" strokeWidth="0.7" />
                        <text
                          x={tx}
                          y={ty}
                          fill={sector.textColor}
                          fontSize="3.2"
                          fontWeight="bold"
                          textAnchor="middle"
                          dominantBaseline="middle"
                          transform={`rotate(${midAngle + 90}, ${tx}, ${ty})`}
                        >
                          {sector.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {/* Center Gold Hub */}
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full ball-3d border-2 border-amber-200 shadow-xl flex items-center justify-center text-slate-950 text-xl">
                  🎰
                </div>
              </div>
            </div>

            <button
              onClick={handleSpin}
              disabled={isSpinning || !wheelEnabled}
              className="w-full min-h-[48px] h-14 rounded-2xl btn-3d-gold text-slate-950 font-black text-base sm:text-lg flex items-center justify-center gap-2 shadow-2xl active:scale-[0.98] transition-all disabled:opacity-50"
            >
              <span>🎲</span>
              <span>
                {!wheelEnabled
                  ? 'گردونه موقتاً غیرفعال است'
                  : isSpinning
                  ? 'در حال چرخش...'
                  : user && user.spinsLeft > 0
                  ? 'بچرخون! (شانس رایگان)'
                  : `بچرخون! (${wheelSpinPrice.toLocaleString('fa-IR')} تومان)`}
              </span>
            </button>

            {wonPrize && (
              <div className="mt-4 p-3 rounded-xl bg-gradient-to-r from-[#241a05] via-[#352607] to-[#140e03] border-2 border-amber-400 text-center text-xs text-white shadow-xl glow-gold w-full">
                نتیجه گردونه: <span className="font-black text-[#FFE600] text-sm mr-1">{wonPrize.label}</span>
              </div>
            )}
          </div>
        </div>

        {/* Prize History Column */}
        <div className="lg:col-span-5 rounded-2xl card-3d border border-amber-500/25 p-5 shadow-lg space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-amber-300 pb-2 border-b border-amber-500/20">
            <span>تاریخچه جوایز این نشست</span>
            <span>📜</span>
          </div>

          {history.length > 0 ? (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {history.map((h) => (
                <div key={h.id} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-400">{h.label}</span>
                  <span className="text-[11px] text-slate-500">{h.date}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center justify-center space-y-2">
              <span className="text-3xl opacity-60">🎡</span>
              <p>هنوز گردونه رو نچرخوندی!</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
