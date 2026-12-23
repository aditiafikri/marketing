import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  Bus,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileBarChart2,
  FileCheck2,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from 'lucide-react';
import TamLogo from './TamLogo';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';

const MENU_GROUPS = [
  {
    title: 'Menu Utama',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, perm: 'dashboard' },
    ],
  },
  {
    title: 'Operasional',
    items: [
      { to: '/admin/bookings', label: 'Booking Masuk', icon: Inbox, perm: 'bookings' },
      { to: '/admin/tenants', label: 'Data Penyewa', icon: Users, perm: 'tenants' },
      { to: '/admin/fleet', label: 'Data Armada', icon: Bus, perm: 'fleet' },
      { to: '/admin/calendar', label: 'Kalender Armada', icon: CalendarDays, perm: 'calendar' },
    ],
  },
  {
    title: 'Keuangan & Laporan',
    items: [
      { to: '/admin/payments', label: 'Manage Pembayaran', icon: CreditCard, perm: 'payments' },
      { to: '/admin/proofs', label: 'Bukti Transfer', icon: FileCheck2, perm: 'proofs' },
      { to: '/admin/reports', label: 'Laporan', icon: FileBarChart2, perm: 'reports' },
    ],
  },
  {
    title: 'Administrasi',
    items: [
      { to: '/admin/settings', label: 'Pengaturan', icon: Settings, perm: 'settings' },
    ],
  },
];

export default function AdminLayout() {
  const { user, logout, hasPerm, isReadOnly } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState({
    count: 0,
    items: [],
    sidebarCounts: { pending_bookings: 0, pending_proofs: 0 },
  });

  async function loadNotifications() {
    try {
      const data = await api.get('/api/notifications');
      setNotifications({
        count: data.count || 0,
        items: data.items || [],
        sidebarCounts: data.sidebarCounts || { pending_bookings: 0, pending_proofs: 0 },
      });
    } catch {
      // silent
    }
  }

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 30000);
    const onRefresh = () => loadNotifications();
    window.addEventListener('potam:refresh-badges', onRefresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('potam:refresh-badges', onRefresh);
    };
  }, []);

  function handleLogout() {
    logout();
    navigate('/admin/login', { replace: true });
  }

  return (
    <div className="flex min-h-screen tam-admin-bg text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (Deep Royal Navy Blue, Collapsible, Grouped Sections + Bottom User Card) */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex flex-col bg-gradient-to-b from-[#0B1B46] via-[#0F2459] to-[#0B1739] text-blue-100 shadow-xl transition-all duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'w-[76px]' : 'w-64'}`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-4">
          <TamLogo
            light
            compact={collapsed}
            title="PT Tunas Antarnusa Muda"
            subtitle={user?.full_name || 'Pengguna'}
          />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-blue-200 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
          {MENU_GROUPS.map((group) => {
            const visible = group.items.filter((m) => hasPerm(m.perm));
            if (visible.length === 0) return null;
            return (
              <div key={group.title}>
                {!collapsed && (
                  <div className="mb-1.5 px-3 text-[10px] font-bold tracking-[0.16em] text-blue-300/60 uppercase">
                    {group.title}
                  </div>
                )}
                <div className="space-y-1">
                  {visible.map((item) => {
                    const Icon = item.icon;
                    const badgeCount =
                      item.to === '/admin/bookings'
                        ? notifications.sidebarCounts?.pending_bookings || 0
                        : item.to === '/admin/proofs'
                        ? notifications.sidebarCounts?.pending_proofs || 0
                        : 0;

                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        title={collapsed ? item.label : undefined}
                        onClick={() => setSidebarOpen(false)}
                        className={({ isActive }) =>
                          `group flex items-center ${
                            collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
                          } gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all ${
                            isActive
                              ? 'bg-gradient-to-r from-sky-400 to-blue-500 text-slate-950 font-bold shadow-md shadow-sky-500/25'
                              : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <span className="flex items-center gap-3 min-w-0">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  isActive ? 'text-slate-950' : 'text-sky-300/80 group-hover:text-sky-300'
                                }`}
                              />
                              {!collapsed && <span className="truncate">{item.label}</span>}
                            </span>
                            {!collapsed && badgeCount > 0 && (
                              <span
                                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold ${
                                  isActive
                                    ? 'bg-slate-950 text-sky-300'
                                    : 'bg-rose-500 text-white shadow-sm'
                                }`}
                              >
                                {badgeCount > 99 ? '99+' : badgeCount}
                              </span>
                            )}
                          </>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Bottom User Card + Logout + Collapse Toggle (matching reference) */}
        <div className="border-t border-white/10 p-3 space-y-2">
          {!collapsed && (
            <div className="rounded-xl bg-white/10 px-3 py-2.5 backdrop-blur-xs">
              <div className="text-xs font-bold text-white truncate">{user?.full_name}</div>
              <div className="text-[10px] font-semibold text-sky-300 truncate">{user?.role_label}</div>
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title={collapsed ? 'Logout' : undefined}
            className={`flex w-full items-center ${
              collapsed ? 'justify-center' : ''
            } gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/15 hover:text-rose-200`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Logout</span>}
          </button>

          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className={`hidden w-full items-center ${
              collapsed ? 'justify-center' : ''
            } gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-semibold text-blue-200 transition hover:bg-white/10 hover:text-white lg:flex`}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            {!collapsed && <span>Ciutkan Menu</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Crisp White Top Header with Smooth Running Text Greeting */}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-blue-100/90 bg-white/95 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex flex-1 items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-700 hover:bg-blue-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="tam-marquee-wrap relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_3%,black_97%,transparent)]">
              <div className="tam-marquee-track items-center text-xs">
                {[0, 1].map((dup) => (
                  <div key={dup} className="flex shrink-0 items-center gap-6 pr-12 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5 font-bold text-blue-800">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Selamat Datang, <span className="text-blue-600">{user?.full_name || 'Pengguna'}</span>
                      <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700 border border-blue-200">
                        {user?.role_label || 'Staff'}
                      </span>
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="font-semibold text-slate-600">
                      Sistem Marketing & Pemesanan Bus Pariwisata PT Tunas Antarnusa Muda (PO TAM)
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500">
                      Manajemen Booking, Armada, Surat Order (SO), Pembayaran & Laporan Operasional
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {isReadOnly && (
              <span className="hidden rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-[11px] font-bold text-blue-700 sm:inline-flex">
                Mode Lihat Saja
              </span>
            )}

            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(!notifOpen);
                  if (!notifOpen) loadNotifications();
                }}
                className="relative rounded-xl border border-blue-100 bg-blue-50/70 p-2 text-blue-800 transition hover:bg-blue-100"
                aria-label="Notifikasi"
              >
                <Bell className="h-4 w-4" />
                {notifications.count > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {notifications.count > 99 ? '99+' : notifications.count}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl shadow-blue-950/10 z-50 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-blue-50/60 px-4 py-3">
                    <span className="text-xs font-bold text-slate-900">
                      Notifikasi Internal ({notifications.count})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                    >
                      Tutup
                    </button>
                  </div>
                  <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                    {notifications.items.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Tidak ada notifikasi baru saat ini.
                      </div>
                    ) : (
                      notifications.items.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(n.link);
                          }}
                          className="block w-full px-4 py-3 text-left transition hover:bg-blue-50/60"
                        >
                          <div className="text-xs font-bold text-slate-900">{n.title}</div>
                          <div className="mt-0.5 text-xs text-slate-500">{n.message}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="print-full flex-1 p-4 sm:p-6 lg:p-7">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
