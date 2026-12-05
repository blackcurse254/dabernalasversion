/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  Lock,
  Phone,
  KeyRound,
  UserCheck,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { AdminAccount } from '../types';
import {
  fetchAdminAuthStatus,
  bootstrapAdmin,
  loginAdminWithPassword,
  sendAdminOtp,
  verifyAdminOtp,
} from '../services/api';

interface AdminAuthModalProps {
  isOpen: boolean;
  defaultPhone?: string;
  onClose: () => void;
  onSuccess: (admin: AdminAccount, token: string) => void;
}

function normalizeDigits(val: string): string {
  return val
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function normalizeIranPhone(val: string): string {
  let digits = normalizeDigits(val).replace(/\D/g, '');
  if (digits.startsWith('0098') && digits.length >= 14) {
    digits = '0' + digits.slice(4);
  } else if (digits.startsWith('98') && digits.length >= 12) {
    digits = '0' + digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('9')) {
    digits = '0' + digits;
  }
  return digits.slice(0, 11);
}

export const AdminAuthModal: React.FC<AdminAuthModalProps> = ({
  isOpen,
  defaultPhone = '',
  onClose,
  onSuccess,
}) => {
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [envConfigured, setEnvConfigured] = useState(false);
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');

  // Bootstrap state
  const [bootName, setBootName] = useState('مدیر کل');
  const [bootUsername, setBootUsername] = useState('admin');
  const [bootPhone, setBootPhone] = useState(defaultPhone);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [bootPassword, setBootPassword] = useState('');
  const [bootConfirm, setBootConfirm] = useState('');

  // Password login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // OTP login state
  const [otpStep, setOtpStep] = useState<'phone' | 'code'>('phone');
  const [otpPhone, setOtpPhone] = useState(defaultPhone);
  const [otpCode, setOtpCode] = useState('');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [isTestMode, setIsTestMode] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setOtpStep('phone');
    setOtpCode('');
    setPreviewCode(null);
    setIsTestMode(false);
    setOtpPhone(defaultPhone);
    setBootPhone(defaultPhone);
    setIsLoadingStatus(true);
    fetchAdminAuthStatus()
      .then((res) => {
        setNeedsBootstrap(res.needsBootstrap);
        setEnvConfigured(Boolean(res.envConfigured));
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'خطا در بررسی وضعیت پنل مدیریت');
      })
      .finally(() => {
        setIsLoadingStatus(false);
      });
  }, [isOpen, defaultPhone]);

  if (!isOpen) return null;

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanPhone = normalizeDigits(bootPhone).replace(/\D/g, '');
    const cleanUser = normalizeDigits(bootUsername).trim().toLowerCase();

    if (!bootName.trim() || cleanUser.length < 3) {
      setError('نام کامل و نام کاربری انگلیسی (حداقل ۳ کاراکتر) را وارد کنید.');
      return;
    }
    if (!/^09\d{9}$/.test(cleanPhone)) {
      setError('شماره موبایل معتبر ۱۱ رقمی (شروع با 09) وارد کنید.');
      return;
    }
    if (bootPassword.length < 6) {
      setError('رمز عبور مدیر کل باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    if (bootPassword !== bootConfirm) {
      setError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await bootstrapAdmin({
        name: bootName.trim(),
        username: cleanUser,
        phone: cleanPhone,
        password: bootPassword,
        bootstrapSecret,
      });
      onSuccess(res.admin, res.token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'خطا در راه‌اندازی مدیر کل');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('نام کاربری و رمز عبور را وارد نمایید.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await loginAdminWithPassword({
        username: normalizeDigits(username).trim(),
        password,
      });
      onSuccess(res.admin, res.token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'نام کاربری یا رمز عبور اشتباه است');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanPhone = normalizeIranPhone(otpPhone);
    if (!/^09\d{9}$/.test(cleanPhone)) {
      setError('شماره موبایل معتبر ۱۱ رقمی مدیر (شروع با 09) را وارد نمایید.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await sendAdminOtp(cleanPhone);
      setOtpPhone(cleanPhone);
      setOtpStep('code');
      if (res.testMode && res.previewCode) {
        setIsTestMode(true);
        setPreviewCode(res.previewCode);
        setOtpCode(res.previewCode);
      } else {
        setIsTestMode(false);
        setPreviewCode(null);
        setOtpCode('');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'خطا در ارسال کد تایید مدیریت');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanPhone = normalizeDigits(otpPhone).replace(/\D/g, '');
    const cleanCode = normalizeDigits(otpCode).replace(/\D/g, '');
    if (!cleanCode || cleanCode.length < 5) {
      setError('کد تایید ۵ رقمی را کامل وارد نمایید.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await verifyAdminOtp(cleanPhone, cleanCode);
      onSuccess(res.admin, res.token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'کد تایید نامعتبر است');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
      <div className="relative w-full max-w-md card-3d rounded-3xl p-5 sm:p-7 border border-amber-500/40 shadow-2xl text-right max-h-[90dvh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 left-3 w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          aria-label="بستن"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center mb-5">
          <div className="w-13 h-13 rounded-2xl ball-3d border border-amber-300 flex items-center justify-center text-slate-950 shadow-lg mb-3">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-black text-white">
            {needsBootstrap ? 'راه‌اندازی مدیر کل اولیه' : 'ورود به پنل مدیریت دبرنا لند'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {needsBootstrap
              ? 'حساب مدیر کل اصلی را برای اولین بار با رمز عبور و شماره موبایل ثبت کنید.'
              : envConfigured
              ? 'احراز هویت مدیر با نام کاربری (یا موبایل) و رمز تنظیم‌شده، یا ورود پیامکی مدیر'
              : 'احراز هویت مدیر با رمز عبور اختصاصی یا پیامک تایید'}
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isLoadingStatus ? (
          <div className="py-10 text-center text-xs text-amber-300 font-bold">
            در حال بررسی وضعیت دسترسی مدیریت...
          </div>
        ) : needsBootstrap ? (
          <form onSubmit={handleBootstrap} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">نام و عنوان مدیر کل</label>
              <input
                type="text"
                value={bootName}
                onChange={(e) => setBootName(e.target.value)}
                placeholder="مثلاً: مدیر کل سیستم"
                className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-sm text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">نام کاربری (انگلیسی)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={bootUsername}
                  onChange={(e) => setBootUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-sm font-mono text-[#FFE600] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">موبایل مدیر (برای ورود پیامکی)</label>
                <input
                  type="tel"
                  dir="ltr"
                  value={bootPhone}
                  onChange={(e) => setBootPhone(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 11))}
                  placeholder="09123456789"
                  className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-sm font-mono text-[#FFE600] outline-none"
                />
              </div>
            </div>

            <label className="block text-xs font-bold text-slate-300">
              کلید راه‌اندازی مدیریت
              <input
                type="password"
                required
                dir="ltr"
                value={bootstrapSecret}
                onChange={(e) => setBootstrapSecret(e.target.value)}
                className="mt-1 w-full h-11 bg-[#08090d] border border-amber-500/30 rounded-xl px-3.5 text-sm text-white outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">رمز عبور (حداقل ۶ کاراکتر)</label>
                <input
                  type="password"
                  dir="ltr"
                  value={bootPassword}
                  onChange={(e) => setBootPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">تکرار رمز عبور</label>
                <input
                  type="password"
                  dir="ltr"
                  value={bootConfirm}
                  onChange={(e) => setBootConfirm(e.target.value)}
                  placeholder="••••••"
                  className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-sm text-white outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 rounded-xl btn-3d-gold text-slate-950 font-black text-sm flex items-center justify-center gap-2 mt-2 disabled:opacity-50"
            >
              <UserCheck className="w-4 h-4" />
              <span>{isSubmitting ? 'در حال ثبت...' : 'ثبت مدیر کل و ورود به پنل'}</span>
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {/* Dual Method Switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#08090d] border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setLoginMethod('password');
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                  loginMethod === 'password'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>نام کاربری و رمز</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMethod('otp');
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                  loginMethod === 'otp'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>ورود پیامکی مدیر</span>
              </button>
            </div>

            {loginMethod === 'password' ? (
              <form onSubmit={handlePasswordLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">نام کاربری یا شماره موبایل مدیر</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="username / 0912..."
                    autoFocus
                    className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-sm font-mono text-[#FFE600] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">رمز عبور</label>
                  <input
                    type="password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-sm text-white outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-12 rounded-xl btn-3d-gold text-slate-950 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{isSubmitting ? 'در حال بررسی...' : 'ورود به پنل مدیریت'}</span>
                </button>
              </form>
            ) : otpStep === 'phone' ? (
              <form onSubmit={handleSendOtp} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">شماره موبایل ثبت‌شده مدیر</label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={otpPhone}
                    onChange={(e) => setOtpPhone(normalizeIranPhone(e.target.value))}
                    placeholder="09123456789"
                    maxLength={14}
                    className="w-full h-11 bg-[#08090d] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3.5 text-center text-base font-mono text-[#FFE600] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-12 rounded-xl btn-3d-gold text-slate-950 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <span>{isSubmitting ? 'در حال ارسال...' : 'ارسال کد تایید پیامکی مدیر'}</span>
                  <ArrowRight className="w-4 h-4 rotate-180" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                {isTestMode && previewCode && (
                  <div className="p-3 rounded-xl bg-[#1f1906] border border-amber-400/50 text-amber-200 text-xs flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#FFE600]" />
                      کد تست مدیر:
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtpCode(previewCode)}
                      className="font-mono font-black text-sm text-[#FFE600] bg-black/60 px-2.5 py-1 rounded-lg border border-amber-500/40"
                    >
                      {previewCode}
                    </button>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1 text-center">
                    کد تایید ارسال‌شده به {otpPhone}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={otpCode}
                    onChange={(e) => setOtpCode(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 6))}
                    placeholder="— — — — —"
                    maxLength={6}
                    autoFocus
                    className="w-full h-12 bg-[#08090d] border-2 border-amber-400 rounded-xl text-center font-mono text-xl tracking-[0.28em] sm:tracking-[0.4em] text-[#FFE600] outline-none"
                  />
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpStep('phone');
                      setError(null);
                    }}
                    className="hover:text-amber-300"
                  >
                    تغییر شماره موبایل
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-12 rounded-xl btn-3d-gold text-slate-950 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSubmitting ? 'در حال تایید...' : 'تایید کد و ورود به پنل'}</span>
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
