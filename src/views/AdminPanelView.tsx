/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  LayoutDashboard,
  Grid,
  Eye,
  Users,
  Shield,
  Settings,
  ArrowRight,
  LogOut,
  Plus,
  Play,
  Pause,
  RotateCcw,
  Trash2,
  Edit2,
  Check,
  X,
  Search,
  Ban,
  Coins,
  Bell,
  Trophy,
  MessageSquare,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import {
  AdminAccount,
  AdminPermission,
  AdminOverviewStats,
  GameRoom,
  User,
  Transaction,
  SiteSettings,
  RoomChatMessage,
} from '../types';
import {
  getAdminAuthToken,
  fetchAdminOverview,
  createAdminRoom,
  updateAdminRoom,
  deleteAdminRoom,
  controlAdminRoom,
  fetchAdminRoomSnapshot,
  fetchAdminManagers,
  createAdminManager,
  updateAdminManager,
  deleteAdminManager,
  fetchAdminUsers,
  toggleBanUser,
  adjustUserBalance,
  resolveAdminTransaction,
  updateSiteSettings,
} from '../services/api';
import { socket } from '../services/socket';

interface AdminPanelViewProps {
  admin: AdminAccount;
  siteSettings: SiteSettings;
  onSiteSettingsUpdated: (settings: SiteSettings) => void;
  onExitToApp: () => void;
  onAdminLogout: () => void;
}

type AdminSection = 'overview' | 'rooms' | 'spectate' | 'users' | 'managers' | 'site';

const PERMISSION_META: { id: AdminPermission; label: string; desc: string }[] = [
  {
    id: 'manage_rooms',
    label: 'مدیریت میزها و تالارها',
    desc: 'ساخت، ویرایش، حذف، شروع فوری، توقف و ریست بازی میزها',
  },
  {
    id: 'live_spectate',
    label: 'بازدید زنده از میزها و تالارها',
    desc: 'تماشای لحظه‌ای برگه‌های بازیکنان، شماره‌های قرعه‌کشی و چت اتاق‌ها',
  },
  {
    id: 'manage_users_wallet',
    label: 'مدیریت کاربران و کیف پول',
    desc: 'مشاهده کاربران، مسدودسازی، تعدیل موجودی و تایید یا رد برداشت‌ها',
  },
  {
    id: 'manage_site_settings',
    label: 'تنظیمات کل سایت و گردونه',
    desc: 'نام سایت، بنر اطلاعیه، حالت تعمیرات، قوانین و تعرفه گردونه شانس',
  },
  {
    id: 'manage_admins',
    label: 'مدیریت مدیران و دسترسی‌ها',
    desc: 'افزودن مدیر جدید، تغییر سطح دسترسی و فعال/غیرفعال‌سازی مدیران',
  },
];

function formatSeconds(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`.replace(/\d/g, (d) =>
    '۰۱۲۳۴۵۶۷۸۹'[parseInt(d, 10)]
  );
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  admin,
  siteSettings,
  onSiteSettingsUpdated,
  onExitToApp,
  onAdminLogout,
}) => {
  const hasPerm = useCallback(
    (perm: AdminPermission | AdminPermission[]) => {
      if (admin.isSuperAdmin) return true;
      if (Array.isArray(perm)) return perm.some((p) => admin.permissions.includes(p));
      return admin.permissions.includes(perm);
    },
    [admin]
  );

  const [section, setSection] = useState<AdminSection>('overview');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Overview & Rooms state
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [rooms, setRooms] = useState<GameRoom[]>([]);
  const [recentTxs, setRecentTxs] = useState<Transaction[]>([]);
  const [isLoadingOverview, setIsLoadingOverview] = useState(false);

  // Room Form Modal
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<GameRoom | null>(null);
  const [roomForm, setRoomForm] = useState({
    name: '',
    cardPrice: 10000,
    maxCards: 30,
    line1Prize: 25500,
    line2Prize: 0,
    tombolaPrize: 229500,
    countdown: 180,
    isEnabled: true,
  });
  const [roomSearch, setRoomSearch] = useState('');

  // Live Spectate state
  const [spectateRoomId, setSpectateRoomId] = useState<string | null>(null);
  const [spectateRoom, setSpectateRoom] = useState<GameRoom | null>(null);
  const [spectateChat, setSpectateChat] = useState<RoomChatMessage[]>([]);
  const [isLoadingSpectate, setIsLoadingSpectate] = useState(false);

  // Users & Transactions state
  const [usersList, setUsersList] = useState<User[]>([]);
  const [allTxs, setAllTxs] = useState<Transaction[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [txFilter, setTxFilter] = useState<'all' | 'pending' | 'successful' | 'failed'>('all');
  const [adjustModalUser, setAdjustModalUser] = useState<User | null>(null);
  const [adjustType, setAdjustType] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState('50000');
  const [adjustNote, setAdjustNote] = useState('');
  const adjustmentAttemptRef = useRef<{ details: string; id: string } | null>(null);

  // Managers state
  const [managers, setManagers] = useState<AdminAccount[]>([]);
  const [managerModalOpen, setManagerModalOpen] = useState(false);
  const [editingManager, setEditingManager] = useState<AdminAccount | null>(null);
  const [managerForm, setManagerForm] = useState<{
    name: string;
    username: string;
    phone: string;
    password: string;
    permissions: AdminPermission[];
    isActive: boolean;
  }>({
    name: '',
    username: '',
    phone: '',
    password: '',
    permissions: ['live_spectate'],
    isActive: true,
  });

  // Site Settings form state
  const [siteForm, setSiteForm] = useState<SiteSettings>(siteSettings);
  const [isSavingSite, setIsSavingSite] = useState(false);

  useEffect(() => {
    setSiteForm(siteSettings);
  }, [siteSettings]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  };

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4000);
    return () => clearTimeout(t);
  }, [feedback]);

  const loadOverview = useCallback(async () => {
    setIsLoadingOverview(true);
    try {
      const res = await fetchAdminOverview();
      setStats(res.stats);
      setRooms(res.rooms);
      setRecentTxs(res.recentTransactions);
      if (!spectateRoomId && res.rooms.length > 0) {
        setSpectateRoomId(res.rooms[0].id);
      }
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در بارگذاری داشبورد');
    } finally {
      setIsLoadingOverview(false);
    }
  }, [spectateRoomId]);

  const loadUsers = useCallback(async () => {
    if (!hasPerm('manage_users_wallet')) return;
    try {
      const res = await fetchAdminUsers();
      setUsersList(res.users);
      setAllTxs(res.transactions);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در دریافت لیست کاربران');
    }
  }, [hasPerm]);

  const loadManagers = useCallback(async () => {
    if (!hasPerm('manage_admins')) return;
    try {
      const res = await fetchAdminManagers();
      setManagers(res.managers);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در دریافت لیست مدیران');
    }
  }, [hasPerm]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (section === 'users') loadUsers();
    if (section === 'managers') loadManagers();
    if (section === 'overview' || section === 'rooms') loadOverview();
  }, [section, loadUsers, loadManagers, loadOverview]);

  // Real-time Lobby updates for overview/rooms list
  useEffect(() => {
    const onRoomsUpdate = (updatedRooms: GameRoom[]) => {
      setRooms(updatedRooms);
    };
    socket.on('lobby:rooms_update', onRoomsUpdate);
    return () => {
      socket.off('lobby:rooms_update', onRoomsUpdate);
    };
  }, []);

  // Live Spectate Subscription
  useEffect(() => {
    if (section !== 'spectate' || !spectateRoomId || !hasPerm(['live_spectate', 'manage_rooms'])) {
      return;
    }

    const token = getAdminAuthToken();
    if (!token) return;

    setIsLoadingSpectate(true);
    fetchAdminRoomSnapshot(spectateRoomId)
      .then((res) => {
        setSpectateRoom(res.room);
        setSpectateChat(res.chat || []);
      })
      .catch(() => {})
      .finally(() => setIsLoadingSpectate(false));

    const subscribe = () => socket.emit('admin:spectate_room', { roomId: spectateRoomId, token });

    const onSnapshot = ({ room, chat }: { room: GameRoom; chat: RoomChatMessage[] }) => {
      if (room.id === spectateRoomId) {
        setSpectateRoom(room);
        setSpectateChat(chat || []);
      }
    };

    const onRoomState = (room: GameRoom) => {
      if (room.id === spectateRoomId) {
        setSpectateRoom(room);
      }
    };

    const onCountdown = ({ roomId, countdown }: { roomId: string; countdown: number }) => {
      if (roomId === spectateRoomId) {
        setSpectateRoom((prev) => (prev ? { ...prev, countdown } : prev));
      }
    };

    const onNumberDrawn = ({
      roomId,
      number,
      drawnNumbers,
      winners,
    }: {
      roomId: string;
      number: number;
      drawnNumbers: number[];
      winners: GameRoom['winners'];
    }) => {
      if (roomId === spectateRoomId) {
        setSpectateRoom((prev) =>
          prev ? { ...prev, currentDrawnNumber: number, drawnNumbers, winners, status: 'playing' } : prev
        );
      }
    };

    const onGameEnded = ({ roomId, winners }: { roomId: string; winners: GameRoom['winners'] }) => {
      if (roomId === spectateRoomId) {
        setSpectateRoom((prev) => (prev ? { ...prev, status: 'ended', winners } : prev));
      }
    };

    const onPlayersUpdate = (players: GameRoom['connectedPlayers']) => {
      setSpectateRoom((prev) => (prev ? { ...prev, connectedPlayers: players } : prev));
    };

    const onChatBroadcast = (msg: RoomChatMessage) => {
      setSpectateChat((prev) => [...prev.slice(-39), msg]);
    };

    socket.on('admin:spectate_snapshot', onSnapshot);
    socket.on('admin:room_state', onRoomState);
    socket.on('connect', subscribe);
    if (socket.connected) subscribe();
    socket.on('room:countdown', onCountdown);
    socket.on('room:number_drawn', onNumberDrawn);
    socket.on('room:game_ended', onGameEnded);
    socket.on('room:players_update', onPlayersUpdate);
    socket.on('chat:broadcast', onChatBroadcast);

    return () => {
      socket.emit('admin:leave_spectate', { roomId: spectateRoomId });
      socket.off('admin:spectate_snapshot', onSnapshot);
      socket.off('admin:room_state', onRoomState);
      socket.off('connect', subscribe);
      socket.off('room:countdown', onCountdown);
      socket.off('room:number_drawn', onNumberDrawn);
      socket.off('room:game_ended', onGameEnded);
      socket.off('room:players_update', onPlayersUpdate);
      socket.off('chat:broadcast', onChatBroadcast);
    };
  }, [section, spectateRoomId, hasPerm]);

  // Navigation items filtered by admin RBAC
  const allNavItems: { id: AdminSection; label: string; icon: React.ReactNode; visible: boolean }[] = [
    { id: 'overview', label: 'داشبورد کل', icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
    { id: 'rooms', label: 'مدیریت میزها', icon: <Grid className="w-4 h-4" />, visible: hasPerm('manage_rooms') },
    {
      id: 'spectate',
      label: 'بازدید زنده تالارها',
      icon: <Eye className="w-4 h-4" />,
      visible: hasPerm(['live_spectate', 'manage_rooms']),
    },
    {
      id: 'users',
      label: 'کاربران و کیف پول',
      icon: <Users className="w-4 h-4" />,
      visible: hasPerm('manage_users_wallet'),
    },
    {
      id: 'managers',
      label: 'مدیران و دسترسی‌ها',
      icon: <Shield className="w-4 h-4" />,
      visible: hasPerm('manage_admins'),
    },
    {
      id: 'site',
      label: 'تنظیمات کل سایت',
      icon: <Settings className="w-4 h-4" />,
      visible: hasPerm('manage_site_settings'),
    },
  ];
  const navItems = allNavItems.filter((item) => item.visible);

  // Room Handlers
  const openCreateRoom = () => {
    setEditingRoom(null);
    setRoomForm({
      name: '',
      cardPrice: 15000,
      maxCards: 30,
      line1Prize: 38250,
      line2Prize: 0,
      tombolaPrize: 344250,
      countdown: 180,
      isEnabled: true,
    });
    setRoomModalOpen(true);
  };

  const openEditRoom = (room: GameRoom) => {
    setEditingRoom(room);
    setRoomForm({
      name: room.name,
      cardPrice: room.cardPrice,
      maxCards: room.maxCards,
      line1Prize: room.baseLine1Prize ?? room.line1Prize,
      line2Prize: room.baseLine2Prize ?? room.line2Prize,
      tombolaPrize: room.baseTombolaPrize ?? room.tombolaPrize,
      countdown: room.countdown,
      isEnabled: room.isEnabled !== false,
    });
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingRoom) {
        const res = await updateAdminRoom(editingRoom.id, roomForm);
        setRooms((prev) => prev.map((r) => (r.id === res.room.id ? res.room : r)));
        showToast('success', 'تنظیمات اتاق با موفقیت ذخیره شد.');
      } else {
        const res = await createAdminRoom(roomForm);
        setRooms((prev) => [...prev, res.room]);
        showToast('success', 'اتاق بازی جدید ایجاد شد.');
      }
      setRoomModalOpen(false);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در ذخیره اتاق');
    }
  };

  const handleRoomControl = async (
    roomId: string,
    action: 'start_now' | 'pause' | 'resume' | 'draw_next' | 'reset'
  ) => {
    try {
      const res = await controlAdminRoom(roomId, action);
      setRooms((prev) => prev.map((r) => (r.id === res.room.id ? res.room : r)));
      if (spectateRoom?.id === roomId) {
        setSpectateRoom(res.room);
      }
      showToast('success', 'دستور کنترلی با موفقیت روی میز اعمال شد.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در اجرای دستور');
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    try {
      await deleteAdminRoom(roomId);
      setRooms((prev) => prev.filter((r) => r.id !== roomId));
      showToast('success', 'اتاق با موفقیت حذف شد.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در حذف اتاق');
    }
  };

  const handleJumpToSpectate = (roomId: string) => {
    setSpectateRoomId(roomId);
    setSection('spectate');
  };

  // User & Wallet Handlers
  const handleToggleBan = async (userId: string) => {
    try {
      const res = await toggleBanUser(userId);
      setUsersList((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      showToast('success', res.user.isBanned ? 'کاربر مسدود شد.' : 'مسدودیت کاربر برداشته شد.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در تغییر وضعیت کاربر');
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModalUser) return;
    try {
      const amount = Number(adjustAmount);
      const details = JSON.stringify([adjustModalUser.id, adjustType, amount, adjustNote]);
      if (adjustmentAttemptRef.current?.details !== details) {
        adjustmentAttemptRef.current = { details, id: crypto.randomUUID() };
      }
      const res = await adjustUserBalance(adjustModalUser.id, {
        type: adjustType,
        amount,
        note: adjustNote,
        requestId: adjustmentAttemptRef.current.id,
      });
      adjustmentAttemptRef.current = null;
      setUsersList((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setAllTxs((prev) => [res.transaction, ...prev]);
      setAdjustModalUser(null);
      setAdjustNote('');
      showToast('success', 'موجودی کاربر با موفقیت بروزرسانی شد.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در تعدیل موجودی');
    }
  };

  const handleResolveTx = async (txId: string, decision: 'approve' | 'reject') => {
    try {
      const res = await resolveAdminTransaction(txId, decision);
      setAllTxs((prev) => prev.map((t) => (t.id === res.transaction.id ? res.transaction : t)));
      setRecentTxs((prev) => prev.map((t) => (t.id === res.transaction.id ? res.transaction : t)));
      loadUsers();
      showToast(
        'success',
        decision === 'approve' ? 'درخواست برداشت تایید و نهایی شد.' : 'برداشت رد شد و مبلغ به کیف پول کاربر بازگشت.'
      );
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در تعیین وضعیت تراکنش');
    }
  };

  // Manager RBAC Handlers
  const openCreateManager = () => {
    setEditingManager(null);
    setManagerForm({
      name: '',
      username: '',
      phone: '',
      password: '',
      permissions: ['live_spectate'],
      isActive: true,
    });
    setManagerModalOpen(true);
  };

  const openEditManager = (mgr: AdminAccount) => {
    setEditingManager(mgr);
    setManagerForm({
      name: mgr.name,
      username: mgr.username,
      phone: mgr.phone,
      password: '',
      permissions: [...mgr.permissions],
      isActive: mgr.isActive,
    });
    setManagerModalOpen(true);
  };

  const togglePermission = (perm: AdminPermission) => {
    setManagerForm((prev) => {
      const exists = prev.permissions.includes(perm);
      return {
        ...prev,
        permissions: exists ? prev.permissions.filter((p) => p !== perm) : [...prev.permissions, perm],
      };
    });
  };

  const handleSaveManager = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingManager) {
        const res = await updateAdminManager(editingManager.id, {
          name: managerForm.name,
          phone: managerForm.phone,
          permissions: managerForm.permissions,
          isActive: managerForm.isActive,
          ...(managerForm.password ? { password: managerForm.password } : {}),
        });
        setManagers((prev) => prev.map((m) => (m.id === res.manager.id ? res.manager : m)));
        showToast('success', 'اطلاعات و دسترسی‌های مدیر بروزرسانی شد.');
      } else {
        const res = await createAdminManager({
          name: managerForm.name,
          username: managerForm.username,
          phone: managerForm.phone,
          password: managerForm.password,
          permissions: managerForm.permissions,
        });
        setManagers((prev) => [...prev, res.manager]);
        showToast('success', 'مدیر جدید با دسترسی‌های انتخاب‌شده اضافه شد.');
      }
      setManagerModalOpen(false);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در ذخیره مدیر');
    }
  };

  const handleDeleteManager = async (mgrId: string) => {
    try {
      await deleteAdminManager(mgrId);
      setManagers((prev) => prev.filter((m) => m.id !== mgrId));
      showToast('success', 'مدیر مورد نظر حذف شد.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در حذف مدیر');
    }
  };

  // Site Settings Handler
  const handleSaveSiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSite(true);
    try {
      const res = await updateSiteSettings(siteForm);
      onSiteSettingsUpdated(res.settings);
      showToast('success', 'تنظیمات کل سایت با موفقیت ذخیره و برای همه کاربران اعمال شد.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setIsSavingSite(false);
    }
  };

  const filteredRooms = rooms.filter((r) =>
    r.name.toLowerCase().includes(roomSearch.trim().toLowerCase())
  );

  const filteredUsers = usersList.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.phone.includes(q)
    );
  });

  const filteredTxs = allTxs.filter((t) => (txFilter === 'all' ? true : t.status === txFilter));

  const currentSectionTitle = navItems.find((n) => n.id === section)?.label || 'داشبورد کل';

  return (
    <div className="min-h-dvh pb-safe bg-[#030406] text-slate-100 flex flex-col lg:flex-row font-['Vazirmatn',sans-serif] text-right">
      {/* Feedback Toast */}
      {feedback && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] px-4 py-3 rounded-xl border text-xs sm:text-sm font-bold shadow-2xl flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#071d14] border-emerald-500/50 text-emerald-300'
              : 'bg-[#1c090d] border-rose-500/50 text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 bg-[#07090e] border-l border-amber-500/20 p-4 justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-800/80">
            <div className="w-10 h-10 rounded-xl ball-3d border border-amber-300 text-slate-950 font-black flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-[#FFE600] truncate">پنل مدیریت دبرنا لند</div>
              <div className="text-[11px] text-slate-400 truncate">
                {admin.name} · {admin.isSuperAdmin ? 'مدیر کل' : 'مدیر بخش'}
              </div>
            </div>
          </div>

          <nav className="space-y-1.5">
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  className={`w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-amber-500/15 text-[#FFE600] border border-amber-500/40'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/70 border border-transparent'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-slate-800/80">
          <button
            onClick={onExitToApp}
            className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به سایت بازی</span>
          </button>
          <button
            onClick={onAdminLogout}
            className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج از پنل مدیریت</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 pt-safe bg-[#07090e]/95 backdrop-blur-xl border-b border-amber-500/20 px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-300 min-w-0">
            <span className="text-amber-400 font-black whitespace-nowrap">مدیریت</span>
            <span className="text-slate-600">/</span>
            <span className="text-white truncate">{currentSectionTitle}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              onClick={loadOverview}
              className="min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
              title="بروزرسانی داده‌ها"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOverview ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">بروزرسانی</span>
            </button>
            <button
              onClick={onExitToApp}
              className="lg:hidden min-h-[40px] px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-black whitespace-nowrap"
            >
              بازگشت به بازی
            </button>
            <button
              onClick={onAdminLogout}
              className="lg:hidden min-h-[40px] px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold whitespace-nowrap"
              title="خروج از مدیریت"
            >
              خروج
            </button>
          </div>
        </header>

        {/* Mobile Navigation Bar */}
        <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 py-2 bg-[#06070b] border-b border-slate-800/80">
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSection(item.id)}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-900 text-slate-300 border border-slate-800'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Section Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {/* =============================================================== */}
          {/* 1. OVERVIEW DASHBOARD                                           */}
          {/* =============================================================== */}
          {section === 'overview' && (
            <div className="space-y-6">
              {/* 4-column KPI strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-4 rounded-2xl bg-[#0b0e14] border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">کاربران ثبت‌نام‌شده</div>
                  <div className="text-2xl font-black text-white font-mono tabular-nums">
                    {(stats?.totalUsers || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-emerald-400 font-mono tabular-nums">
                    {(stats?.onlinePlayers || 0).toLocaleString('fa-IR')} بازیکن آنلاین در میزها
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#0b0e14] border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">تالارهای بازی</div>
                  <div className="text-2xl font-black text-[#FFE600] font-mono tabular-nums">
                    {(stats?.totalRooms || rooms.length).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-amber-300 font-mono tabular-nums">
                    {(stats?.activePlayingRooms || 0).toLocaleString('fa-IR')} میز در حال قرعه‌کشی
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#0b0e14] border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">برگه‌های فعال فعلی</div>
                  <div className="text-2xl font-black text-white font-mono tabular-nums">
                    {(stats?.totalSoldCards || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    گردش کل: {(stats?.totalTransactionsVolume || 0).toLocaleString('fa-IR')} تومان
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#0b0e14] border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">برداشت‌های در انتظار</div>
                  <div className="text-2xl font-black text-amber-400 font-mono tabular-nums">
                    {(stats?.pendingWithdrawals || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {(stats?.totalAdmins || 1).toLocaleString('fa-IR')} مدیر ثبت‌شده
                  </div>
                </div>
              </div>

              {/* Live Rooms Summary Table */}
              <div className="rounded-2xl bg-[#0b0e14] border border-slate-800 overflow-hidden">
                <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between">
                  <h2 className="text-sm font-black text-white">وضعیت لحظه‌ای تالارهای بازی</h2>
                  {hasPerm(['live_spectate', 'manage_rooms']) && (
                    <button
                      onClick={() => setSection('spectate')}
                      className="text-xs font-bold text-amber-400 hover:text-amber-300 flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>ورود به بازدید زنده</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-[#07090d] text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-3 px-4 font-bold">نام تالار</th>
                        <th className="py-3 px-4 font-bold">وضعیت</th>
                        <th className="py-3 px-4 font-bold">قیمت برگه</th>
                        <th className="py-3 px-4 font-bold">برگه‌های فعال</th>
                        <th className="py-3 px-4 font-bold">بازیکنان آنلاین</th>
                        <th className="py-3 px-4 font-bold">عملیات سریع</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {rooms.map((room) => (
                        <tr key={room.id} className="hover:bg-slate-900/40">
                          <td className="py-3 px-4 font-bold text-white">{room.name}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`font-bold ${
                                room.isEnabled === false
                                  ? 'text-slate-500'
                                  : room.isPaused
                                  ? 'text-amber-400'
                                  : room.status === 'playing'
                                  ? 'text-emerald-400'
                                  : room.status === 'ended'
                                  ? 'text-sky-400'
                                  : 'text-amber-300'
                              }`}
                            >
                              {room.isEnabled === false
                                ? 'غیرفعال'
                                : room.isPaused
                                ? 'متوقف شده'
                                : room.status === 'playing'
                                ? `در حال قرعه‌کشی (${room.drawnNumbers.length}/۹۰)`
                                : room.status === 'ended'
                                ? 'پایان دور'
                                : `انتظار (${formatSeconds(room.countdown)})`}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[#FFE600]">
                            {room.cardPrice.toLocaleString('fa-IR')} ت
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            {room.participants.reduce((sum, player) => sum + player.cardsCount, 0).toLocaleString('fa-IR')} / {room.maxCards.toLocaleString('fa-IR')}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            {room.connectedPlayers.length.toLocaleString('fa-IR')} نفر
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              {hasPerm(['live_spectate', 'manage_rooms']) && (
                                <button
                                  onClick={() => handleJumpToSpectate(room.id)}
                                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>بازدید زنده</span>
                                </button>
                              )}
                              {hasPerm('manage_rooms') && (
                                <button
                                  onClick={() => openEditRoom(room)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold whitespace-nowrap"
                                >
                                  ویرایش
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Recent Activity */}
              <div className="rounded-2xl bg-[#0b0e14] border border-slate-800 overflow-hidden">
                <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between">
                  <h2 className="text-sm font-black text-white">آخرین تراکنش‌های سیستم</h2>
                  {hasPerm('manage_users_wallet') && (
                    <button
                      onClick={() => setSection('users')}
                      className="text-xs font-bold text-amber-400 hover:text-amber-300"
                    >
                      مدیریت کامل مالی
                    </button>
                  )}
                </div>
                {recentTxs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    هنوز تراکنشی در این نشست ثبت نشده است.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/70">
                    {recentTxs.slice(0, 6).map((tx) => (
                      <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold text-slate-100">{tx.title}</div>
                          <div className="text-[11px] text-slate-400">
                            {tx.description} · <span className="font-mono">{tx.trackingCode}</span>
                          </div>
                        </div>
                        <div className="text-left shrink-0">
                          <div className="font-mono tabular-nums font-black text-[#FFE600]">
                            {tx.amount.toLocaleString('fa-IR')} تومان
                          </div>
                          <div
                            className={`text-[10px] font-bold ${
                              tx.status === 'successful'
                                ? 'text-emerald-400'
                                : tx.status === 'pending'
                                ? 'text-amber-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {tx.status === 'successful'
                              ? 'موفق'
                              : tx.status === 'pending'
                              ? 'در انتظار بررسی'
                              : 'ناموفق'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 2. ROOMS MANAGEMENT                                             */}
          {/* =============================================================== */}
          {section === 'rooms' && hasPerm('manage_rooms') && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={roomSearch}
                    onChange={(e) => setRoomSearch(e.target.value)}
                    placeholder="جستجوی نام میز..."
                    className="w-full h-10 bg-[#0b0e14] border border-slate-800 focus:border-amber-500/50 rounded-xl pr-9 pl-3 text-xs text-white outline-none"
                  />
                </div>
                <button
                  onClick={openCreateRoom}
                  className="h-10 px-4 rounded-xl btn-3d-gold text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>ساخت میز / تالار جدید</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredRooms.map((room) => (
                  <div
                    key={room.id}
                    className="rounded-2xl bg-[#0b0e14] border border-slate-800 p-4 space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800/80">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-black text-white">{room.name}</h3>
                          {room.isEnabled === false && (
                            <span className="text-[10px] font-bold text-rose-400">· غیرفعال</span>
                          )}
                          {room.isPaused && (
                            <span className="text-[10px] font-bold text-amber-400">· متوقف</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                          برگه: {room.cardPrice.toLocaleString('fa-IR')} ت · ظرفیت:{' '}
                          {room.participants.reduce((sum, player) => sum + player.cardsCount, 0).toLocaleString('fa-IR')}/{room.maxCards.toLocaleString('fa-IR')}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleJumpToSpectate(room.id)}
                          className="p-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300"
                          title="بازدید زنده از این میز"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openEditRoom(room)}
                          className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
                          title="ویرایش مشخصات میز"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteRoom(room.id)}
                          className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400"
                          title="حذف میز"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                      <div className="p-2 rounded-xl bg-[#07090d] border border-slate-800/80">
                        <div className="text-slate-400">خط اول</div>
                        <div className="font-mono tabular-nums font-bold text-white mt-0.5">
                          {room.line1Prize.toLocaleString('fa-IR')} ت
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[#07090d] border border-slate-800/80">
                        <div className="text-slate-400">دبرنا پر</div>
                        <div className="font-mono tabular-nums font-bold text-[#FFE600] mt-0.5">
                          {room.tombolaPrize.toLocaleString('fa-IR')} ت
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[#07090d] border border-slate-800/80">
                        <div className="text-slate-400">وضعیت بازی</div>
                        <div className="font-mono tabular-nums font-bold text-emerald-400 mt-0.5">
                          {room.status === 'playing'
                            ? `${room.drawnNumbers.length}/90`
                            : room.status === 'ended'
                            ? 'پایان'
                            : formatSeconds(room.countdown)}
                        </div>
                      </div>
                    </div>

                    {/* Room Live Controls */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {room.status === 'waiting' && (
                        <button
                          onClick={() => handleRoomControl(room.id, 'start_now')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"
                        >
                          <Play className="w-3 h-3" />
                          <span>شروع فوری</span>
                        </button>
                      )}

                      {room.status === 'playing' && (
                        <button
                          onClick={() => handleRoomControl(room.id, 'draw_next')}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>قرعه‌کشی عدد بعدی</span>
                        </button>
                      )}

                      <button
                        onClick={() => handleRoomControl(room.id, room.isPaused ? 'resume' : 'pause')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1"
                      >
                        {room.isPaused ? <Play className="w-3 h-3 text-emerald-400" /> : <Pause className="w-3 h-3 text-amber-400" />}
                        <span>{room.isPaused ? 'ادامه بازی' : 'مکث موقت'}</span>
                      </button>

                      <button
                        onClick={() => handleRoomControl(room.id, 'reset')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ریست میز</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 3. LIVE SPECTATE HALLS & TABLES                                 */}
          {/* =============================================================== */}
          {section === 'spectate' && hasPerm(['live_spectate', 'manage_rooms']) && (
            <div className="space-y-5">
              {/* Room Selector Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {rooms.map((r) => {
                  const selected = r.id === spectateRoomId;
                  return (
                    <button
                      key={r.id}
                      onClick={() => setSpectateRoomId(r.id)}
                      className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-2 transition-colors ${
                        selected
                          ? 'bg-amber-500/15 border-amber-400 text-[#FFE600]'
                          : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>{r.name}</span>
                      <span className="font-mono text-[10px] opacity-80">
                        ({r.participants.reduce((sum, player) => sum + player.cardsCount, 0).toLocaleString('fa-IR')} برگه)
                      </span>
                    </button>
                  );
                })}
              </div>

              {isLoadingSpectate && !spectateRoom ? (
                <div className="p-10 rounded-2xl bg-[#0b0e14] border border-slate-800 text-center text-xs text-amber-300">
                  در حال اتصال زنده به تالار انتخاب‌شده...
                </div>
              ) : spectateRoom ? (
                <div className="space-y-5">
                  {/* Live Table Header & Admin Control Strip */}
                  <div className="rounded-2xl bg-[#0b0e14] border border-amber-500/30 p-3.5 sm:p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                      <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full ball-3d border-2 border-amber-300 text-slate-950 font-black text-xl sm:text-2xl flex items-center justify-center shrink-0">
                        {spectateRoom.currentDrawnNumber || '—'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-sm sm:text-base font-black text-white truncate">
                            {spectateRoom.name}
                          </h2>
                          <span className="text-[11px] font-bold text-emerald-400">
                            · بازدید زنده بدون ثبت حضور
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
                          وضعیت:{' '}
                          <span className="text-[#FFE600] font-bold">
                            {spectateRoom.isPaused
                              ? 'متوقف شده'
                              : spectateRoom.status === 'playing'
                              ? `در حال قرعه‌کشی (${spectateRoom.drawnNumbers.length} از ۹۰)`
                              : spectateRoom.status === 'ended'
                              ? 'پایان دور'
                              : `شروع تا ${formatSeconds(spectateRoom.countdown)}`}
                          </span>
                          {' · '}
                          برگه‌ها: {spectateRoom.tickets.length.toLocaleString('fa-IR')}
                          {' · '}
                          حاضرین آنلاین: {spectateRoom.connectedPlayers.length.toLocaleString('fa-IR')}
                        </div>
                      </div>
                    </div>

                    {hasPerm('manage_rooms') && (
                      <div className="flex flex-wrap items-center gap-2">
                        {spectateRoom.status === 'waiting' && (
                          <button
                            onClick={() => handleRoomControl(spectateRoom.id, 'start_now')}
                            className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>شروع فوری</span>
                          </button>
                        )}
                        {spectateRoom.status === 'playing' && (
                          <button
                            onClick={() => handleRoomControl(spectateRoom.id, 'draw_next')}
                            className="min-h-[40px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black"
                          >
                            عدد بعدی
                          </button>
                        )}
                        <button
                          onClick={() =>
                            handleRoomControl(spectateRoom.id, spectateRoom.isPaused ? 'resume' : 'pause')
                          }
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold"
                        >
                          {spectateRoom.isPaused ? 'ادامه' : 'مکث'}
                        </button>
                        <button
                          onClick={() => handleRoomControl(spectateRoom.id, 'reset')}
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold"
                        >
                          ریست میز
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Winners Strip if any */}
                  {(spectateRoom.winners?.line1 || spectateRoom.winners?.tombola) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {spectateRoom.winners.line1 && (
                        <div className="p-3 rounded-xl bg-[#161205] border border-amber-500/40 text-xs flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-amber-200 font-bold truncate">
                            <Bell className="w-4 h-4 text-amber-400 shrink-0" />
                            خط اول: {spectateRoom.winners.line1.name}
                          </span>
                          <span className="font-mono text-[#FFE600] font-black shrink-0">
                            {spectateRoom.winners.line1.prize.toLocaleString('fa-IR')} ت
                          </span>
                        </div>
                      )}
                      {spectateRoom.winners.tombola && (
                        <div className="p-3 rounded-xl bg-[#1f1604] border border-amber-400 text-xs flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[#FFE600] font-black truncate">
                            <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                            دبرنا پر: {spectateRoom.winners.tombola.name}
                          </span>
                          <span className="font-mono text-[#FFE600] font-black shrink-0">
                            {spectateRoom.winners.tombola.prize.toLocaleString('fa-IR')} ت
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Drawn 1..90 Board */}
                  <div className="rounded-2xl bg-[#0b0e14] border border-slate-800 p-3 sm:p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-black text-white">تابلوی زنده ۹۰ شماره</span>
                      <span className="font-mono text-amber-300">
                        {spectateRoom.drawnNumbers.length.toLocaleString('fa-IR')} شماره خارج شده
                      </span>
                    </div>
                    <div dir="ltr" className="grid grid-cols-9 sm:grid-cols-[repeat(15,minmax(0,1fr))] gap-1">
                      {Array.from({ length: 90 }, (_, i) => i + 1).map((num) => {
                        const isDrawn = spectateRoom.drawnNumbers.includes(num);
                        const isLatest = spectateRoom.currentDrawnNumber === num;
                        return (
                          <div
                            key={num}
                            className={`h-7 rounded text-[11px] font-mono tabular-nums font-bold flex items-center justify-center ${
                              isLatest
                                ? 'bg-amber-400 text-slate-950 font-black ring-2 ring-amber-200'
                                : isDrawn
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#07090d] text-slate-600 border border-slate-800/60'
                            }`}
                          >
                            {num}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live Cards Grid + Sidebar Players & Chat */}
                  <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <div className="xl:col-span-2 rounded-2xl bg-[#0b0e14] border border-slate-800 p-3 sm:p-4 space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                        <span className="text-sm font-black text-white">
                          برگه‌های فعال در میز ({spectateRoom.tickets.length.toLocaleString('fa-IR')})
                        </span>
                        <span className="text-[11px] text-emerald-400 font-bold">
                          سبز = تطبیق‌خورده
                        </span>
                      </div>

                      {spectateRoom.tickets.length === 0 ? (
                        <div className="py-10 text-center text-xs text-slate-500">
                          هنوز هیچ برگه‌ای توسط بازیکنان در این میز خریداری نشده است.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {spectateRoom.tickets.map((ticket, idx) => {
                            const drawnSet = new Set(spectateRoom.drawnNumbers);
                            let hits = 0;
                            ticket.matrix.forEach((r) =>
                              r.forEach((v) => {
                                if (v > 0 && drawnSet.has(v)) hits++;
                              })
                            );
                            return (
                              <div
                                key={ticket.id || idx}
                                className="rounded-xl p-2.5 sm:p-3 bg-[#07090d] border border-slate-800 space-y-2"
                              >
                                <div className="flex items-center justify-between text-xs border-b border-slate-800/80 pb-1.5 gap-2">
                                  <span className="font-bold text-white truncate">
                                    {ticket.userName}
                                  </span>
                                  <span className="font-mono text-amber-300 font-bold shrink-0">
                                    {hits.toLocaleString('fa-IR')} / ۱۵
                                  </span>
                                </div>
                                <div dir="ltr" className="grid grid-rows-3 gap-1">
                                  {ticket.matrix.map((row, rIdx) => (
                                    <div key={rIdx} className="grid grid-cols-9 gap-0.5 sm:gap-1">
                                      {row.map((val, cIdx) => {
                                        if (val === 0) {
                                          return (
                                            <div
                                              key={cIdx}
                                              className="min-h-[28px] sm:h-7 rounded bg-slate-900/40 border border-slate-800/40"
                                            />
                                          );
                                        }
                                        const isHit = drawnSet.has(val);
                                        return (
                                          <div
                                            key={cIdx}
                                            className={`min-h-[28px] sm:h-7 rounded text-[10px] sm:text-[11px] font-mono tabular-nums font-bold flex items-center justify-center ${
                                              isHit
                                                ? 'bg-[#00a859] text-white'
                                                : 'bg-[#1c212c] text-slate-200'
                                            }`}
                                          >
                                            {val}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Connected Players & Live Chat */}
                    <div className="space-y-4">
                      <div className="rounded-2xl bg-[#0b0e14] border border-slate-800 p-4 space-y-3">
                        <div className="text-xs font-black text-white border-b border-slate-800 pb-2 flex items-center justify-between">
                          <span>بازیکنان حاضر در میز</span>
                          <span className="font-mono text-amber-300">
                            {spectateRoom.connectedPlayers.length.toLocaleString('fa-IR')}
                          </span>
                        </div>
                        {spectateRoom.connectedPlayers.length === 0 ? (
                          <div className="text-xs text-slate-500 text-center py-4">
                            بازیکنی در میز حضور ندارد
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-44 overflow-y-auto">
                            {spectateRoom.connectedPlayers.map((p) => {
                              const pPart = spectateRoom.participants.find((pt) => pt.id === p.id);
                              return (
                                <div
                                  key={p.id}
                                  className="flex items-center justify-between text-xs p-2 rounded-lg bg-[#07090d] border border-slate-800/80"
                                >
                                  <span className="font-bold text-slate-200">{p.name}</span>
                                  <span className="font-mono text-[11px] text-amber-300">
                                    {(pPart?.cardsCount || 0).toLocaleString('fa-IR')} برگه
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="rounded-2xl bg-[#0b0e14] border border-slate-800 p-4 space-y-3">
                        <div className="text-xs font-black text-white border-b border-slate-800 pb-2 flex items-center gap-1.5">
                          <MessageSquare className="w-3.5 h-3.5 text-amber-400" />
                          <span>گفتگوی زنده اتاق</span>
                        </div>
                        {spectateChat.length === 0 ? (
                          <div className="text-xs text-slate-500 text-center py-6">
                            پیامی در چت این اتاق ارسال نشده است
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-56 overflow-y-auto">
                            {spectateChat.map((m) => (
                              <div key={m.id} className="p-2 rounded-lg bg-[#07090d] border border-slate-800/80 text-xs">
                                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                                  <span className="font-bold text-amber-300">{m.userName}</span>
                                  <span className="font-mono">{m.time}</span>
                                </div>
                                <div className="text-slate-200">{m.text}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-10 rounded-2xl bg-[#0b0e14] border border-slate-800 text-center text-xs text-slate-400">
                  هیچ اتاقی برای بازدید زنده وجود ندارد.
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* 4. USERS & WALLET MODERATION                                    */}
          {/* =============================================================== */}
          {section === 'users' && hasPerm('manage_users_wallet') && (
            <div className="space-y-6">
              {/* Users Table */}
              <div className="rounded-2xl bg-[#0b0e14] border border-slate-800 overflow-hidden">
                <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-sm font-black text-white">مدیریت کاربران و موجودی کیف پول</h2>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="جستجوی نام، یوزرنیم یا موبایل..."
                      className="w-full h-9 bg-[#07090d] border border-slate-800 rounded-xl pr-9 pl-3 text-xs text-white outline-none"
                    />
                  </div>
                </div>

                {filteredUsers.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    هیچ کاربری یافت نشد. کاربران پس از ورود پیامکی در این فهرست ظاهر می‌شوند.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-[#07090d] text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-3 px-4">نام کاربر</th>
                          <th className="py-3 px-4">موبایل</th>
                          <th className="py-3 px-4">موجودی</th>
                          <th className="py-3 px-4">بازی / برد</th>
                          <th className="py-3 px-4">وضعیت</th>
                          <th className="py-3 px-4">اقدام</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredUsers.map((u) => (
                          <tr key={u.id} className="hover:bg-slate-900/40">
                            <td className="py-3 px-4">
                              <div className="font-bold text-white">{u.name}</div>
                              <div className="text-[11px] font-mono text-slate-400">@{u.username}</div>
                            </td>
                            <td className="py-3 px-4 font-mono">{u.phone}</td>
                            <td className="py-3 px-4 font-mono tabular-nums font-bold text-[#FFE600]">
                              {u.balance.toLocaleString('fa-IR')} ت
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums">
                              {u.stats.gamesPlayed.toLocaleString('fa-IR')} / {u.stats.wins.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-3 px-4 font-bold">
                              {u.isBanned ? (
                                <span className="text-rose-400">مسدود</span>
                              ) : (
                                <span className="text-emerald-400">فعال</span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => {
                                    setAdjustModalUser(u);
                                    setAdjustType('credit');
                                    setAdjustAmount('50000');
                                    setAdjustNote('');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-bold flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Coins className="w-3 h-3" />
                                  <span>تعدیل موجودی</span>
                                </button>
                                <button
                                  onClick={() => handleToggleBan(u.id)}
                                  className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1 whitespace-nowrap ${
                                    u.isBanned
                                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                      : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                                  }`}
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>{u.isBanned ? 'رفع مسدودیت' : 'مسدودسازی'}</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Transactions & Paya Withdrawals */}
              <div className="rounded-2xl bg-[#0b0e14] border border-slate-800 overflow-hidden">
                <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-sm font-black text-white">تراکنش‌ها و تایید برداشت‌های پایا</h2>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#07090d] border border-slate-800">
                    {(
                      [
                        ['all', 'همه'],
                        ['pending', 'در انتظار'],
                        ['successful', 'موفق'],
                        ['failed', 'ناموفق'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setTxFilter(key)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                          txFilter === key ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredTxs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    تراکنشی مطابق این فیلتر ثبت نشده است.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/70">
                    {filteredTxs.map((tx) => (
                      <div key={tx.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold text-white">{tx.title}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {tx.description} · کد پیگیری: <span className="font-mono">{tx.trackingCode}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-left">
                            <div className="font-mono tabular-nums font-black text-[#FFE600]">
                              {tx.amount.toLocaleString('fa-IR')} تومان
                            </div>
                            <div
                              className={`text-[10px] font-bold ${
                                tx.status === 'successful'
                                  ? 'text-emerald-400'
                                  : tx.status === 'pending'
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {tx.status === 'successful'
                                ? 'تکمیل شده'
                                : tx.status === 'pending'
                                ? 'در انتظار تایید مدیریت'
                                : 'ناموفق / رد شده'}
                            </div>
                          </div>

                          {tx.status === 'pending' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => handleResolveTx(tx.id, 'approve')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                              >
                                تایید واریز
                              </button>
                              <button
                                onClick={() => handleResolveTx(tx.id, 'reject')}
                                className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 font-bold"
                              >
                                رد و عودت
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 5. MANAGERS & RBAC PERMISSIONS                                  */}
          {/* =============================================================== */}
          {section === 'managers' && hasPerm('manage_admins') && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-white">مدیران سایت و سطح دسترسی‌ها</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    می‌توانید مدیر جدید تعریف کنید و دقیقاً دسترسی هر بخش را برای او انتخاب کنید.
                  </p>
                </div>
                <button
                  onClick={openCreateManager}
                  className="h-10 px-4 rounded-xl btn-3d-gold text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن مدیر جدید</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {managers.map((mgr) => (
                  <div
                    key={mgr.id}
                    className="rounded-2xl bg-[#0b0e14] border border-slate-800 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800/80">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-black text-white">{mgr.name}</span>
                          <span
                            className={`text-[10px] font-bold ${
                              mgr.isSuperAdmin ? 'text-[#FFE600]' : 'text-amber-300'
                            }`}
                          >
                            · {mgr.isSuperAdmin ? 'مدیر کل سیستم' : 'مدیر بخش'}
                          </span>
                          {!mgr.isActive && (
                            <span className="text-[10px] font-bold text-rose-400">· غیرفعال</span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          @{mgr.username} · {mgr.phone}
                        </div>
                      </div>

                      {!mgr.isSuperAdmin && (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => openEditManager(mgr)}
                            className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
                            title="ویرایش دسترسی‌ها"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {mgr.id !== admin.id && (
                            <button
                              onClick={() => handleDeleteManager(mgr.id)}
                              className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400"
                              title="حذف مدیر"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] text-slate-400 font-bold">دسترسی‌های مجاز:</div>
                      <div className="grid grid-cols-1 gap-1 text-xs">
                        {PERMISSION_META.filter((p) => mgr.isSuperAdmin || mgr.permissions.includes(p.id)).map(
                          (perm) => (
                            <div key={perm.id} className="flex items-center gap-1.5 text-emerald-300">
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>{perm.label}</span>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 6. SITE-WIDE SETTINGS                                           */}
          {/* =============================================================== */}
          {section === 'site' && hasPerm('manage_site_settings') && (
            <form
              onSubmit={handleSaveSiteSettings}
              className="rounded-2xl bg-[#0b0e14] border border-slate-800 p-5 sm:p-6 space-y-5"
            >
              <div className="border-b border-slate-800 pb-3">
                <h2 className="text-base font-black text-white">تنظیمات کل برنامه و سایت</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  تغییرات بلافاصله روی سایت و برای تمام کاربران آنلاین اعمال می‌شوند.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">عنوان اصلی سایت</label>
                  <input
                    type="text"
                    value={siteForm.siteTitle}
                    onChange={(e) => setSiteForm({ ...siteForm, siteTitle: e.target.value })}
                    className="w-full h-10 bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl px-3 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">زیرعنوان هدر</label>
                  <input
                    type="text"
                    value={siteForm.siteSubtitle}
                    onChange={(e) => setSiteForm({ ...siteForm, siteSubtitle: e.target.value })}
                    className="w-full h-10 bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl px-3 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">آیدی پشتیبانی تلگرام</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={siteForm.supportTelegram}
                    onChange={(e) => setSiteForm({ ...siteForm, supportTelegram: e.target.value })}
                    className="w-full h-10 bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl px-3 text-xs font-mono text-amber-300 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">هزینه چرخش گردونه شانس (تومان)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    dir="ltr"
                    value={siteForm.wheelSpinPrice}
                    onChange={(e) =>
                      setSiteForm({ ...siteForm, wheelSpinPrice: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full h-10 bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl px-3 text-xs font-mono text-[#FFE600] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">حداقل شارژ کیف پول (تومان)</label>
                  <input
                    type="number"
                    min={1000}
                    step={5000}
                    dir="ltr"
                    value={siteForm.minDeposit}
                    onChange={(e) =>
                      setSiteForm({ ...siteForm, minDeposit: Math.max(1000, Number(e.target.value) || 10000) })
                    }
                    className="w-full h-10 bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl px-3 text-xs font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">حداقل برداشت وجه (تومان)</label>
                  <input
                    type="number"
                    min={10000}
                    step={10000}
                    dir="ltr"
                    value={siteForm.minWithdraw}
                    onChange={(e) =>
                      setSiteForm({ ...siteForm, minWithdraw: Math.max(10000, Number(e.target.value) || 50000) })
                    }
                    className="w-full h-10 bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl px-3 text-xs font-mono text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">متن نوار اطلاعیه بالای سایت</label>
                <input
                  type="text"
                  value={siteForm.announcementText}
                  onChange={(e) => setSiteForm({ ...siteForm, announcementText: e.target.value })}
                  className="w-full h-10 bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl px-3 text-xs text-amber-200 outline-none"
                />
              </div>

              {/* System Switches */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#07090d] border border-slate-800 cursor-pointer">
                  <span className="text-xs font-bold text-slate-200">نمایش نوار اطلاعیه در هدر</span>
                  <input
                    type="checkbox"
                    checked={siteForm.showAnnouncement}
                    onChange={(e) => setSiteForm({ ...siteForm, showAnnouncement: e.target.checked })}
                    className="w-4 h-4 accent-amber-500"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-[#07090d] border border-slate-800 cursor-pointer">
                  <span className="text-xs font-bold text-slate-200">اجازه ثبت‌نام کاربران جدید</span>
                  <input
                    type="checkbox"
                    checked={siteForm.registrationEnabled}
                    onChange={(e) => setSiteForm({ ...siteForm, registrationEnabled: e.target.checked })}
                    className="w-4 h-4 accent-amber-500"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-[#07090d] border border-slate-800 cursor-pointer">
                  <span className="text-xs font-bold text-slate-200">فعال بودن گردونه شانس</span>
                  <input
                    type="checkbox"
                    checked={siteForm.wheelEnabled}
                    onChange={(e) => setSiteForm({ ...siteForm, wheelEnabled: e.target.checked })}
                    className="w-4 h-4 accent-amber-500"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-[#180c0d] border border-rose-500/30 cursor-pointer">
                  <span className="text-xs font-bold text-rose-300">حالت تعمیرات / توقف سایت</span>
                  <input
                    type="checkbox"
                    checked={siteForm.maintenanceMode}
                    onChange={(e) => setSiteForm({ ...siteForm, maintenanceMode: e.target.checked })}
                    className="w-4 h-4 accent-rose-500"
                  />
                </label>
              </div>

              {siteForm.maintenanceMode && (
                <div>
                  <label className="block text-xs font-bold text-rose-300 mb-1">پیام حالت تعمیرات برای کاربران</label>
                  <input
                    type="text"
                    value={siteForm.maintenanceMessage}
                    onChange={(e) => setSiteForm({ ...siteForm, maintenanceMessage: e.target.value })}
                    className="w-full h-10 bg-[#07090d] border border-rose-500/40 rounded-xl px-3 text-xs text-rose-200 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">توضیح قوانین سایت (نمایش در صفحه قوانین)</label>
                <textarea
                  rows={3}
                  value={siteForm.rulesText}
                  onChange={(e) => setSiteForm({ ...siteForm, rulesText: e.target.value })}
                  className="w-full bg-[#07090d] border border-slate-800 focus:border-amber-400 rounded-xl p-3 text-xs text-slate-200 outline-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSavingSite}
                  className="px-6 h-11 rounded-xl btn-3d-gold text-slate-950 font-black text-xs sm:text-sm disabled:opacity-50"
                >
                  {isSavingSite ? 'در حال ذخیره...' : 'ذخیره و انتشار تنظیمات سایت'}
                </button>
              </div>
            </form>
          )}
        </main>
      </div>

      {/* =================================================================== */}
      {/* MODAL: CREATE / EDIT ROOM                                           */}
      {/* =================================================================== */}
      {roomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <form
            onSubmit={handleSaveRoom}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#0b0e14] border border-amber-500/40 p-5 sm:p-6 space-y-4 text-right shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-sm font-black text-white">
                {editingRoom ? 'ویرایش مشخصات میز' : 'ساخت میز / تالار جدید'}
              </h3>
              <button
                type="button"
                onClick={() => setRoomModalOpen(false)}
                className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">نام اتاق</label>
              <input
                type="text"
                required
                value={roomForm.name}
                onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                placeholder="مثلاً: اتاق ۳۰،۰۰۰ تومانی"
                className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">قیمت هر برگه (تومان)</label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  dir="ltr"
                  value={roomForm.cardPrice}
                  onChange={(e) => setRoomForm({ ...roomForm, cardPrice: Number(e.target.value) })}
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs font-mono text-[#FFE600] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">ظرفیت برگه</label>
                <input
                  type="number"
                  min={5}
                  max={100}
                  dir="ltr"
                  value={roomForm.maxCards}
                  onChange={(e) => setRoomForm({ ...roomForm, maxCards: Number(e.target.value) })}
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">جایزه خط اول در ظرفیت کامل</label>
                <input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={roomForm.line1Prize}
                  onChange={(e) => setRoomForm({ ...roomForm, line1Prize: Number(e.target.value) })}
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">جایزه دبرنا پر در ظرفیت کامل</label>
                <input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={roomForm.tombolaPrize}
                  onChange={(e) => setRoomForm({ ...roomForm, tombolaPrize: Number(e.target.value) })}
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs font-mono text-[#FFE600] outline-none"
                />
              </div>
            </div>
            <p className="text-[10px] leading-relaxed text-slate-400">
              مبالغ بالا برای فروش کامل ظرفیت هستند. با فروش هر کارت، جوایز به همان نسبت افزایش می‌یابند؛ مجموع جوایز حداکثر ۸۵٪ فروش کامل اتاق است.
            </p>

            {editingRoom && (
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#07090d] border border-slate-800 cursor-pointer">
                <span className="text-xs font-bold text-slate-200">اتاق فعال باشد</span>
                <input
                  type="checkbox"
                  checked={roomForm.isEnabled}
                  onChange={(e) => setRoomForm({ ...roomForm, isEnabled: e.target.checked })}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>
            )}

            <button type="submit" className="w-full min-h-[44px] rounded-xl btn-3d-gold text-slate-950 font-black text-xs">
              {editingRoom ? 'ذخیره تغییرات میز' : 'ایجاد میز جدید'}
            </button>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: ADJUST USER BALANCE                                          */}
      {/* =================================================================== */}
      {adjustModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <form
            onSubmit={handleAdjustBalance}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#0b0e14] border border-amber-500/40 p-5 sm:p-6 space-y-4 text-right shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-sm font-black text-white truncate">تعدیل موجودی: {adjustModalUser.name}</h3>
              <button
                type="button"
                onClick={() => setAdjustModalUser(null)}
                className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white flex items-center justify-center shrink-0"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAdjustType('credit')}
                className={`min-h-[42px] py-2 rounded-xl text-xs font-bold border ${
                  adjustType === 'credit'
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#07090d] border-slate-800 text-slate-400'
                }`}
              >
                افزایش موجودی (+)
              </button>
              <button
                type="button"
                onClick={() => setAdjustType('debit')}
                className={`min-h-[42px] py-2 rounded-xl text-xs font-bold border ${
                  adjustType === 'debit'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-[#07090d] border-slate-800 text-slate-400'
                }`}
              >
                کسر موجودی (-)
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">مبلغ (تومان)</label>
              <input
                type="number"
                min={1000}
                step={1000}
                dir="ltr"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-sm font-mono text-[#FFE600] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">توضیح تراکنش</label>
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="مثلاً: پاداش یا اصلاح مغایرت"
                className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs text-white outline-none"
              />
            </div>

            <button type="submit" className="w-full min-h-[44px] rounded-xl btn-3d-gold text-slate-950 font-black text-xs">
              ثبت تغییر موجودی
            </button>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: ADD / EDIT MANAGER & PERMISSIONS                             */}
      {/* =================================================================== */}
      {managerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <form
            onSubmit={handleSaveManager}
            className="w-full max-w-lg rounded-2xl bg-[#0b0e14] border border-amber-500/40 p-5 sm:p-6 space-y-4 text-right shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 gap-2">
              <h3 className="text-sm font-black text-white truncate">
                {editingManager ? `ویرایش دسترسی: ${editingManager.name}` : 'تعریف مدیر جدید و انتخاب دسترسی‌ها'}
              </h3>
              <button
                type="button"
                onClick={() => setManagerModalOpen(false)}
                className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white flex items-center justify-center shrink-0"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">نام کامل مدیر</label>
                <input
                  type="text"
                  required
                  value={managerForm.name}
                  onChange={(e) => setManagerForm({ ...managerForm, name: e.target.value })}
                  placeholder="مثلاً: علی محمدی"
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">نام کاربری (انگلیسی)</label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  disabled={Boolean(editingManager)}
                  value={managerForm.username}
                  onChange={(e) => setManagerForm({ ...managerForm, username: e.target.value })}
                  placeholder="mod_ali"
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs font-mono text-[#FFE600] outline-none disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">شماره موبایل (ورود پیامکی)</label>
                <input
                  type="tel"
                  dir="ltr"
                  required
                  maxLength={11}
                  value={managerForm.phone}
                  onChange={(e) => setManagerForm({ ...managerForm, phone: e.target.value.replace(/\D/g, '').slice(0, 11) })}
                  placeholder="09123456789"
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  {editingManager ? 'رمز عبور جدید (اختیاری)' : 'رمز عبور (حداقل ۶ کاراکتر)'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required={!editingManager}
                  value={managerForm.password}
                  onChange={(e) => setManagerForm({ ...managerForm, password: e.target.value })}
                  placeholder="••••••"
                  className="w-full h-11 bg-[#07090d] border border-slate-700 rounded-xl px-3 text-xs text-white outline-none"
                />
              </div>
            </div>

            {/* Granular Permission Checkboxes */}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-black text-amber-300">انتخاب دسترسی‌های مجاز مدیر:</div>
              <div className="space-y-2">
                {PERMISSION_META.map((perm) => {
                  const checked = managerForm.permissions.includes(perm.id);
                  return (
                    <label
                      key={perm.id}
                      className={`flex items-start justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-amber-500/10 border-amber-500/40'
                          : 'bg-[#07090d] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold text-white">{perm.label}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{perm.desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePermission(perm.id)}
                        className="w-4 h-4 mt-0.5 accent-amber-500 shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            {editingManager && (
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#07090d] border border-slate-800 cursor-pointer">
                <span className="text-xs font-bold text-slate-200">حساب مدیر فعال باشد</span>
                <input
                  type="checkbox"
                  checked={managerForm.isActive}
                  onChange={(e) => setManagerForm({ ...managerForm, isActive: e.target.checked })}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>
            )}

            <button type="submit" className="w-full min-h-[44px] rounded-xl btn-3d-gold text-slate-950 font-black text-xs">
              {editingManager ? 'ذخیره تغییرات دسترسی' : 'ایجاد مدیر با دسترسی‌های انتخابی'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
