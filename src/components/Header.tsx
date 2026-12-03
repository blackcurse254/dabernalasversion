/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Headphones, Gift, Volume2, VolumeX, X, Mic } from 'lucide-react';
import { User, SiteSettings } from '../types';
import { SoundEngine } from '../utils/audio';
import { PWAInstallBanner } from './PWAInstallBanner';

interface HeaderProps {
  user: User | null;
  siteSettings?: SiteSettings;
  isConnected: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  onOpenDeposit: () => void;
  onOpenAuth: () => void;
  onNavigateTab: (tab: 'profile') => void;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  siteSettings,
  isConnected,
  isMuted,
  onToggleMute,
}) => {
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showReferralModal, setShowReferralModal] = useState(false);
  const [isVoiceTesting, setIsVoiceTesting] = useState(false);

  const siteTitle = siteSettings?.siteTitle || 'دبرنا لند';
  const siteSubtitle = siteSettings?.siteSubtitle || 'آنلاین زنده VIP';
  const showAnnouncement = siteSettings ? siteSettings.showAnnouncement : true;
  const announcementText =
    siteSettings?.announcementText ||
    'اطلاعیه مهم دبرنا لند: تسویه حساب‌های پایا ۲۴ ساعته و بدون محدودیت مبلغ انجام می‌شود.';
  const supportTelegram = siteSettings?.supportTelegram || '@DebernaLand_Support';

  const handleTestVoice = () => {
    setIsVoiceTesting(true);
    SoundEngine.testPersianVoice();
    setTimeout(() => setIsVoiceTesting(false), 3000);
  };

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-[#091522]/95 backdrop-blur-xl border-b border-teal-400/20 pt-safe px-2.5 sm:px-3 py-1.5 sm:py-2 shadow-lg shadow-black/30">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
          {/* Right/Start in RTL: Support & Referral */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              onClick={() => setShowSupportModal(true)}
              className="min-h-[44px] flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-600/70 text-xs font-semibold shadow-sm active:scale-95 transition-all"
              title="پشتیبانی آنلاین"
            >
              <Headphones className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden md:inline">پشتیبانی</span>
            </button>

            <button
              onClick={() => setShowReferralModal(true)}
              className="min-h-[44px] flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 text-teal-100 border border-teal-400/30 text-[11px] sm:text-xs font-bold shadow-sm active:scale-95 transition-all"
              title="کد معرف"
            >
              <span className="hidden sm:inline">کد معرف</span>
              <Gift className="w-3.5 h-3.5 text-amber-400" />
            </button>
          </div>

          {/* Center Brand Title & Logo */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl ball-3d flex items-center justify-center font-black text-slate-950 text-sm sm:text-base shadow-md border border-teal-100/70 shrink-0">
              {siteTitle[0] || 'د'}
            </div>
            <div className="text-right min-w-0">
              <span className="text-xs sm:text-base font-black text-white block truncate">
                {siteTitle}
              </span>
              <span className="hidden sm:block text-[9px] text-amber-300/80 font-bold -mt-0.5 truncate">
                {siteSubtitle}
              </span>
            </div>
          </div>

          {/* Left/End Controls: PWA Install, Voice Test, Mute, Status */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <PWAInstallBanner compactTriggerOnly />

            <button
              onClick={handleTestVoice}
              title="تست گوینده صوتی فارسی"
              className={`hidden sm:flex min-h-[44px] items-center gap-1 px-2 py-1 rounded-xl border text-[11px] font-bold transition-all active:scale-95 ${
                isVoiceTesting
                  ? 'bg-teal-500/20 text-teal-100 border-teal-400 animate-pulse'
                  : 'bg-slate-800 text-slate-300 border-slate-600 hover:border-teal-400/60'
              }`}
            >
              <Mic className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden lg:inline">تست گوینده</span>
            </button>

            <button
              onClick={onToggleMute}
              title={isMuted ? 'روشن کردن صدای گوینده' : 'قطع صدای گوینده'}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-800 border border-slate-600 flex items-center justify-center text-slate-300 hover:text-white transition-colors"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-amber-400" />}
            </button>

            <span
              title={isConnected ? `متصل به سرور ${siteTitle}` : 'در حال اتصال به سرور...'}
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isConnected ? 'bg-teal-400 shadow-[0_0_8px_#2dd4bf]' : 'bg-rose-500 animate-pulse'
              }`}
            />
          </div>
        </div>

        {/* Compact Announcement Strip */}
        {showAnnouncement && announcementText && (
          <div className="mt-1 sm:mt-1.5 max-w-4xl mx-auto">
            <div className="py-1 px-2.5 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200 text-[10px] sm:text-[11px] font-bold text-center truncate flex items-center justify-center gap-1.5 shadow-inner">
              <span className="shrink-0">📢</span>
              <span className="truncate">{announcementText}</span>
            </div>
          </div>
        )}
      </header>

      {/* Support Modal */}
      {showSupportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="relative w-full max-w-sm card-3d rounded-3xl p-6 shadow-2xl text-right max-h-[90dvh] overflow-y-auto">
            <button
              onClick={() => setShowSupportModal(false)}
              className="absolute top-3.5 left-3.5 min-w-[44px] min-h-[44px] rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
              aria-label="بستن"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="w-12 h-12 rounded-2xl bg-purple-500/20 text-purple-400 mx-auto flex items-center justify-center mb-3">
              <Headphones className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-white text-center">پشتیبانی آنلاین {siteTitle}</h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed text-center">
              کارشناسان پشتیبانی پلتفرم آنلاین {siteTitle} به صورت ۲۴ ساعته آماده راهنمایی شما در زمینه بازی‌ها، خرید کارت و تسویه حساب هستند.
            </p>
            <div dir="ltr" className="mt-4 p-3 rounded-xl bg-slate-900 border border-slate-800 text-center font-mono text-xs text-emerald-400 select-all">
              {supportTelegram}
            </div>
          </div>
        </div>
      )}

      {/* Referral Modal */}
      {showReferralModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="relative w-full max-w-sm card-3d rounded-3xl p-6 shadow-2xl text-right max-h-[90dvh] overflow-y-auto">
            <button
              onClick={() => setShowReferralModal(false)}
              className="absolute top-3.5 left-3.5 min-w-[44px] min-h-[44px] rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
              aria-label="بستن"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 mx-auto flex items-center justify-center mb-3">
              <Gift className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-white text-center">کد معرف و دریافت هدیه {siteTitle}</h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed text-center">
              با دعوت دوستان خود به {siteTitle}، ۱۰٪ کمیسیون نقدی دائمی از هر دست بازی آن‌ها دریافت کنید!
            </p>
            <div dir="ltr" className="mt-4 p-3 rounded-xl bg-slate-900 border border-amber-500/30 text-center font-mono text-sm font-bold text-amber-400 select-all">
              DEBERNA-{user ? user.username.toUpperCase() : 'VIP'}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
