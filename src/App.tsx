/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { AuthModal } from './components/AuthModal';
import { DepositModal } from './components/DepositModal';
import { GatewayCheckoutModal } from './components/GatewayCheckoutModal';
import { AdminAuthModal } from './components/AdminAuthModal';
import { DashboardView } from './views/DashboardView';
import { LobbyView } from './views/LobbyView';
import { GameRoomView } from './views/GameRoomView';
import { LuckyWheelView } from './views/LuckyWheelView';
import { WalletView } from './views/WalletView';
import { RulesView } from './views/RulesView';
import { ProfileView } from './views/ProfileView';
import { AuthView } from './views/AuthView';
import { AdminPanelView } from './views/AdminPanelView';
import { PWAStatusNotices } from './components/PWAInstallBanner';
import { socket } from './services/socket';
import { fetchRooms, fetchSiteSettings, setAuthToken, setAdminAuthToken } from './services/api';
import { User, GameRoom, TabType, Transaction, Ticket, AdminAccount, SiteSettings } from './types';
import { SoundEngine } from './utils/audio';

const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteTitle: 'دبرنا لند',
  siteSubtitle: 'آنلاین زنده VIP',
  announcementText: '**اطلاعیه مهم دبرنا لند: ۲۴ ساعت یک بار و مبلغ برداشت نیز نامحدود می‌باشد**',
  showAnnouncement: true,
  supportTelegram: '@DebernaLand_Support',
  minDeposit: 10000,
  minWithdraw: 50000,
  wheelEnabled: true,
  wheelSpinPrice: 10000,
  registrationEnabled: true,
  maintenanceMode: false,
  maintenanceMessage: 'سایت در حال بروزرسانی فنی است. لطفاً دقایقی دیگر مجدداً تلاش فرمایید.',
  rulesText: 'کارت دبرنا شامل ۳ ردیف و ۹ ستون (۱۵ عدد) است. برنده خط اول و دبرنا پر بلافاصله جایزه دریافت می‌کنند.',
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoadingAuth] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('home');
  const [isInLobby, setIsInLobby] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<GameRoom[]>([]);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [isConnected, setIsConnected] = useState(socket.connected);
  const [isMuted, setIsMuted] = useState(SoundEngine.getMuted());

  // Admin state
  const [admin, setAdmin] = useState<AdminAccount | null>(null);
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [isAdminAuthOpen, setIsAdminAuthOpen] = useState(false);

  // Modals state
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [checkoutData, setCheckoutData] = useState<{ trackingCode: string; amount: number; gateway: string } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const activeRoomIdRef = useRef<string | null>(null);
  const pendingTicketPurchaseRef = useRef<{ roomId: string; count: number; requestId: string } | null>(null);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4500);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Initialize initial rooms & site settings
  useEffect(() => {
    fetchRooms()
      .then((res) => {
        if (res.rooms) setRooms(res.rooms);
      })
      .catch((e) => console.log('Initial rooms load:', e));

    fetchSiteSettings()
      .then((res) => {
        if (res.settings) setSiteSettings(res.settings);
      })
      .catch((e) => console.log('Initial site settings load:', e));
  }, []);

  // Setup Socket listeners
  useEffect(() => {
    function onConnect() {
      setIsConnected(true);
      socket.emit('join:lobby');
      if (activeRoomIdRef.current) {
        socket.emit('join:room', { roomId: activeRoomIdRef.current });
      }
      const pendingPurchase = pendingTicketPurchaseRef.current;
      if (pendingPurchase && pendingPurchase.roomId === activeRoomIdRef.current) {
        socket.emit('buy:ticket', pendingPurchase);
      }
    }

    function onDisconnect() {
      setIsConnected(false);
    }

    function onRoomsUpdate(updatedRooms: GameRoom[]) {
      setRooms((previous) => updatedRooms.map((room) => ({
        ...room,
        tickets: room.id === activeRoomIdRef.current
          ? previous.find((existing) => existing.id === room.id)?.tickets || []
          : [],
      })));
    }

    function onRoomState(room: GameRoom) {
      setRooms((prev) => prev.map((r) => (r.id === room.id ? room : r)));
    }

    function onCountdown({ roomId, countdown }: { roomId: string; countdown: number }) {
      setRooms((prev) =>
        prev.map((r) => (r.id === roomId ? { ...r, countdown } : r))
      );
    }

    function onNumberDrawn({ roomId, number, drawnNumbers, winners }: { roomId: string; number: number; drawnNumbers: number[]; winners: any }) {
      setRooms((prev) =>
        prev.map((r) =>
          r.id === roomId
            ? { ...r, currentDrawnNumber: number, drawnNumbers, winners, status: 'playing' }
            : r
        )
      );
    }

    function onGameEnded({ roomId, winners }: { roomId: string; winners: any }) {
      setRooms((prev) =>
        prev.map((r) =>
          r.id === roomId
            ? { ...r, status: 'ended', winners }
            : r
        )
      );
    }

    function onTicketBought({
      roomId,
      tickets,
      balance,
      requestId,
      replayed,
    }: {
      roomId?: string;
      tickets: Ticket[];
      balance: number;
      requestId?: string;
      replayed?: boolean;
    }) {
      if (requestId && pendingTicketPurchaseRef.current?.requestId === requestId) {
        pendingTicketPurchaseRef.current = null;
      }
      if (replayed && (!tickets || tickets.length === 0)) {
        setToastMessage('خرید قبلی ثبت شده است، اما آن دور پایان یافته؛ مبلغ دوباره کسر نشده است.');
      }
      setUser((prev) => (prev ? { ...prev, balance } : null));
      if (tickets && tickets.length > 0) {
        const targetRoomId = roomId || tickets[0]?.roomId;
        if (targetRoomId) {
          setRooms((prev) =>
            prev.map((r) => {
              if (r.id !== targetRoomId) return r;
              const existingIds = new Set(r.tickets.map((t) => t.id));
              const mergedTickets = [...r.tickets];
              tickets.forEach((t) => {
                if (!existingIds.has(t.id)) mergedTickets.push(t);
              });
              return { ...r, tickets: mergedTickets };
            })
          );
        }
      }
    }

    function onBalanceUpdated({ userId, balance, stats }: { userId: string; balance: number; stats: any }) {
      setUser((prev) => {
        if (!prev || prev.id !== userId) return prev;
        return { ...prev, balance, stats };
      });
    }

    function onSiteSettingsUpdated(settings: SiteSettings) {
      setSiteSettings(settings);
    }

    function onErrorMsg({
      message,
      requestId,
      retryable,
    }: {
      message: string;
      requestId?: string;
      retryable?: boolean;
    }) {
      if (
        requestId &&
        !retryable &&
        pendingTicketPurchaseRef.current?.requestId === requestId
      ) {
        pendingTicketPurchaseRef.current = null;
      }
      setToastMessage(message);
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('lobby:rooms_update', onRoomsUpdate);
    socket.on('room:state', onRoomState);
    socket.on('room:countdown', onCountdown);
    socket.on('room:number_drawn', onNumberDrawn);
    socket.on('room:game_ended', onGameEnded);
    socket.on('ticket:bought', onTicketBought);
    socket.on('user:balance_updated', onBalanceUpdated);
    socket.on('site:settings_updated', onSiteSettingsUpdated);
    socket.on('error:message', onErrorMsg);

    if (socket.connected) {
      onConnect();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('lobby:rooms_update', onRoomsUpdate);
      socket.off('room:state', onRoomState);
      socket.off('room:countdown', onCountdown);
      socket.off('room:number_drawn', onNumberDrawn);
      socket.off('room:game_ended', onGameEnded);
      socket.off('ticket:bought', onTicketBought);
      socket.off('user:balance_updated', onBalanceUpdated);
      socket.off('site:settings_updated', onSiteSettingsUpdated);
      socket.off('error:message', onErrorMsg);
    };
  }, []);

  const handleJoinRoom = (roomId: string) => {
    if (activeRoomId && activeRoomId !== roomId) {
      socket.emit('leave:room', { roomId: activeRoomId });
    }
    setActiveRoomId(roomId);
    socket.emit('join:room', {
      roomId,



    });
  };

  const handleLeaveRoom = () => {
    if (activeRoomId) {
      socket.emit('leave:room', { roomId: activeRoomId });
      setActiveRoomId(null);
    }
  };

  const handleBuyTickets = (count: number) => {
    if (!user) {
      setIsAuthOpen(true);
      return;
    }
    if (!activeRoomId) return;

    const pending = pendingTicketPurchaseRef.current;
    if (pending) {
      if (pending.roomId === activeRoomId && pending.count === count) {
        // Retry the exact same operation; the server will return the first result.
        socket.emit('buy:ticket', pending);
      } else {
        setToastMessage('درخواست خرید قبلی هنوز تعیین تکلیف نشده است؛ لطفاً همان درخواست را دوباره ارسال کنید.');
      }
      return;
    }

    const request = { roomId: activeRoomId, count, requestId: crypto.randomUUID() };
    pendingTicketPurchaseRef.current = request;
    socket.emit('buy:ticket', request);
  };

  const handleToggleMute = () => {
    const nextState = !isMuted;
    setIsMuted(nextState);
    SoundEngine.setMuted(nextState);
  };

  const handleAuthSuccess = (authedUser: User, authedToken: string) => {
    setAuthToken(authedToken);
    setToken(authedToken);
    setUser(authedUser);
    socket.auth = { token: authedToken };
    socket.disconnect().connect();
  };

  const handleLogout = () => {
    if (activeRoomId) {
      socket.emit('leave:room', { roomId: activeRoomId });
    }
    setAuthToken(null);
    socket.auth = {};
    pendingTicketPurchaseRef.current = null;
    activeRoomIdRef.current = null;
    setRooms((previous) => previous.map((room) => ({ ...room, tickets: [] })));
    socket.disconnect().connect();
    setAdminAuthToken(null);
    setAdmin(null);
    setIsAdminMode(false);
    setUser(null);
    setToken(null);
    setActiveTab('home');
    setIsInLobby(false);
    setActiveRoomId(null);
  };

  const handleOpenAdminFromProfile = () => {
    if (admin) {
      setIsAdminMode(true);
    } else {
      setIsAdminAuthOpen(true);
    }
  };

  const handleAdminAuthSuccess = (authedAdmin: AdminAccount, adminToken: string) => {
    setAdminAuthToken(adminToken);
    setAdmin(authedAdmin);
    setIsAdminAuthOpen(false);
    setIsAdminMode(true);
  };

  const handleAdminLogout = () => {
    setAdminAuthToken(null);
    setAdmin(null);
    setIsAdminMode(false);
  };

  const handleUpdateUser = (updated: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...updated } : null));
  };

  const handleProceedToCheckout = (trackingCode: string, amount: number, gateway: string) => {
    setCheckoutData({ trackingCode, amount, gateway });
  };

  const handleCheckoutSuccess = (newBalance: number, _tx: Transaction) => {
    setUser((prev) => (prev ? { ...prev, balance: newBalance } : null));
    setCheckoutData(null);
  };

  const handleTabChange = (tab: TabType) => {
    if (activeRoomId) {
      socket.emit('leave:room', { roomId: activeRoomId });
    }
    setActiveTab(tab);
    setIsInLobby(false);
    setActiveRoomId(null);
  };

  const activeRoom = rooms.find((r) => r.id === activeRoomId);

  // 1. Initial Authentication Loading State
  if (isLoadingAuth) {
    return (
      <div className="min-h-dvh bg-[#07111c] flex flex-col items-center justify-center p-4 font-['Vazirmatn',sans-serif]">
        <div className="relative">
          <div className="w-20 h-20 rounded-3xl ball-3d border-2 border-amber-300 shadow-[0_0_40px_rgba(245,158,11,0.6)] flex items-center justify-center text-slate-950 font-black text-3xl animate-bounce">
            🎲
          </div>
          <div className="absolute inset-0 rounded-3xl border-2 border-amber-400 animate-ping opacity-25" />
        </div>
        <div className="mt-5 text-center">
          <h2 className="text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-[#FFE600] to-amber-400">
            دبرنا لند
          </h2>
          <p className="text-xs text-amber-200/60 font-bold mt-1">در حال آماده‌سازی میزهای بازی...</p>
        </div>
      </div>
    );
  }

  // 2. Mandatory First Screen: Registration & Login Gateway
  if (!user) {
    return <AuthView siteSettings={siteSettings} onSuccess={handleAuthSuccess} />;
  }

  // 3. Dedicated Admin Panel Mode (accessible exclusively after signing in via Profile)
  if (isAdminMode && admin) {
    return (
      <AdminPanelView
        admin={admin}
        siteSettings={siteSettings}
        onSiteSettingsUpdated={setSiteSettings}
        onExitToApp={() => setIsAdminMode(false)}
        onAdminLogout={handleAdminLogout}
      />
    );
  }

  // 4. Maintenance mode screen
  if (siteSettings.maintenanceMode && !isAdminMode) {
    return (
      <div className="min-h-dvh bg-[#07111c] text-slate-100 flex flex-col items-center justify-center p-4 font-['Vazirmatn',sans-serif] text-center">
        <div className="max-w-md w-full card-3d rounded-3xl p-7 border-2 border-amber-500/40 shadow-2xl space-y-4">
          <div className="w-16 h-16 rounded-2xl ball-3d border border-amber-300 text-slate-950 text-3xl flex items-center justify-center mx-auto">
            🛠️
          </div>
          <h1 className="text-lg font-black text-[#FFE600]">{siteSettings.siteTitle} در حال بروزرسانی است</h1>
          <p className="text-xs text-slate-300 leading-relaxed">{siteSettings.maintenanceMessage}</p>
          <div className="pt-2 flex flex-col gap-2">
            <button
              onClick={handleOpenAdminFromProfile}
              className="w-full min-h-[44px] h-11 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-500/35 text-amber-300 text-xs font-bold"
            >
              ورود مدیران به پنل مدیریت
            </button>
          </div>
        </div>
        <AdminAuthModal
          isOpen={isAdminAuthOpen}
          defaultPhone={user.phone}
          onClose={() => setIsAdminAuthOpen(false)}
          onSuccess={handleAdminAuthSuccess}
        />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#07111c] text-slate-100 flex flex-col font-['Vazirmatn',sans-serif]">
      {/* Compact Sticky Mobile/Desktop Header */}
      <Header
        user={user}
        siteSettings={siteSettings}
        isConnected={isConnected}
        isMuted={isMuted}
        onToggleMute={handleToggleMute}
        onOpenDeposit={() => (user ? setIsDepositOpen(true) : setIsAuthOpen(true))}
        onOpenAuth={() => setIsAuthOpen(true)}
        onNavigateTab={(tab) => handleTabChange(tab)}
      />

      <PWAStatusNotices />

      {toastMessage && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md px-4 py-3 rounded-2xl bg-[#1a0b0e] border border-rose-500/60 text-rose-200 text-xs sm:text-sm font-bold shadow-2xl flex items-center justify-between gap-3">
          <span>{toastMessage}</span>
          <button
            onClick={() => setToastMessage(null)}
            className="text-rose-300 hover:text-white text-xs font-black px-2.5 py-1.5 rounded-lg bg-rose-500/20 shrink-0"
          >
            بستن
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className={`flex-1 w-full pt-3 ${activeRoomId ? 'pb-8' : 'pb-24'}`}>
        {/* Priority 1: Inside a live game room table */}
        {activeRoomId && activeRoom ? (
          <GameRoomView
            room={activeRoom}
            user={user}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            onLeaveRoom={handleLeaveRoom}
            onBuyTickets={handleBuyTickets}
            onOpenDeposit={() => setIsDepositOpen(true)}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
        ) : isInLobby ? (
          /* Priority 2: Inside Lobby View */
          <LobbyView
            rooms={rooms}
            onSelectRoom={handleJoinRoom}
            onBack={() => setIsInLobby(false)}
          />
        ) : (
          /* Priority 3: Bottom Navigation Tabs */
          <>
            {activeTab === 'home' && (
              <DashboardView
                user={user}
                rooms={rooms}
                onOpenDeposit={() => (user ? setIsDepositOpen(true) : setIsAuthOpen(true))}
                onGoToLobby={() => setIsInLobby(true)}
                onNavigateTab={(tab) => handleTabChange(tab)}
                onOpenAuth={() => setIsAuthOpen(true)}
                onSelectRoom={handleJoinRoom}
              />
            )}

            {activeTab === 'wheel' && (
              <LuckyWheelView
                user={user}
                wheelEnabled={siteSettings.wheelEnabled}
                wheelSpinPrice={siteSettings.wheelSpinPrice}
                onUpdateUser={handleUpdateUser}
                onOpenDeposit={() => setIsDepositOpen(true)}
                onOpenAuth={() => setIsAuthOpen(true)}
                onBack={() => handleTabChange('home')}
              />
            )}

            {activeTab === 'wallet' && (
              <WalletView
                user={user}
                minWithdraw={siteSettings.minWithdraw}
                onOpenDeposit={() => setIsDepositOpen(true)}
                onUpdateUser={handleUpdateUser}
                onOpenAuth={() => setIsAuthOpen(true)}
                onBack={() => handleTabChange('home')}
              />
            )}

            {activeTab === 'rules' && (
              <RulesView
                rulesText={siteSettings.rulesText}
                onBack={() => handleTabChange('home')}
              />
            )}

            {activeTab === 'profile' && (
              <ProfileView
                user={user}
                isMuted={isMuted}
                isAdminActive={!!admin}
                onToggleMute={handleToggleMute}
                onLogout={handleLogout}
                onOpenAuth={() => setIsAuthOpen(true)}
                onOpenAdminPanel={handleOpenAdminFromProfile}
                onUpdateUser={handleUpdateUser}
                onBack={() => handleTabChange('home')}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (Hidden when inside live game room for full focus) */}
      {!activeRoomId && (
        <BottomNav
          activeTab={activeTab}
          onChangeTab={handleTabChange}
          spinsCount={user?.spinsLeft || 0}
        />
      )}

      {/* Modals */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      <AdminAuthModal
        isOpen={isAdminAuthOpen}
        defaultPhone={user.phone}
        onClose={() => setIsAdminAuthOpen(false)}
        onSuccess={handleAdminAuthSuccess}
      />

      {user && (
        <DepositModal
          isOpen={isDepositOpen}
          userId={user.id}
          minDeposit={siteSettings.minDeposit}
          onClose={() => setIsDepositOpen(false)}
          onProceedToCheckout={handleProceedToCheckout}
        />
      )}

      {user && checkoutData && (
        <GatewayCheckoutModal
          isOpen={!!checkoutData}
          trackingCode={checkoutData.trackingCode}
          amount={checkoutData.amount}
          gateway={checkoutData.gateway}
          onSuccess={handleCheckoutSuccess}
          onCancel={() => setCheckoutData(null)}
        />
      )}
    </div>
  );
}
