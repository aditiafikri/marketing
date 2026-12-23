import React, { useEffect, useState } from 'react';
import { Building2, Database, History, Plus, Shield, Trash2, Users, X } from 'lucide-react';
import { api, getToken } from '../../lib/api';
import { formatDateTimeID } from '../../lib/format';

const PERM_LABELS = [
  { key: 'dashboard', label: 'Akses Menu Dashboard' },
  { key: 'bookings', label: 'Akses Menu Booking Masuk' },
  { key: 'tenants', label: 'Akses Menu Data Penyewa' },
  { key: 'catalog', label: 'Akses Menu Data Katalog' },
  { key: 'fleet', label: 'Akses Menu Data Armada' },
  { key: 'calendar', label: 'Akses Menu Kalender Armada' },
  { key: 'payments', label: 'Akses Menu Manage Pembayaran' },
  { key: 'proofs', label: 'Akses Menu Bukti Transfer' },
  { key: 'reports', label: 'Akses Menu Laporan' },
  { key: 'can_approve_booking', label: 'Izin ACC / Tolak Booking' },
  { key: 'can_upload_so', label: 'Izin Upload / Ganti Dokumen SO' },
  { key: 'can_verify_payment', label: 'Izin Verifikasi / Tolak Bukti Transfer' },
  { key: 'read_only', label: 'Mode Lihat Saja (Blokir Semua Edit/Hapus)' },
];

export default function SettingsPage() {
  const [tab, setTab] = useState('users'); // 'users' | 'roles' | 'logs' | 'company'
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [logs, setLogs] = useState([]);
  const [appSettings, setAppSettings] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [busy, setBusy] = useState(false);

  const [newUser, setNewUser] = useState({
    username: '',
    password: '',
    full_name: '',
    email: '',
    phone: '',
    role_id: '',
  });

  async function loadAll() {
    try {
      const [u, r, l, s] = await Promise.all([
        api.get('/api/settings/users'),
        api.get('/api/settings/roles'),
        api.get('/api/settings/logs?limit=100'),
        api.get('/api/settings/app'),
      ]);
      setUsers(u);
      setRoles(r);
      setLogs(l);
      setAppSettings(s);
      if (!newUser.role_id && r.length) {
        const mkt = r.find((x) => x.name === 'marketing') || r[0];
        setNewUser((prev) => ({ ...prev, role_id: String(mkt.id) }));
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateUser(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/settings/users', newUser);
      setFeedback({ type: 'success', text: 'Akun pengguna baru berhasil ditambahkan.' });
      setNewUser({ username: '', password: '', full_name: '', email: '', phone: '', role_id: newUser.role_id });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleUser(u) {
    try {
      await api.put(`/api/settings/users/${u.id}`, { is_active: !u.is_active });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleDeleteUser(u) {
    if (!window.confirm(`Hapus akun ${u.username}?`)) return;
    try {
      await api.delete(`/api/settings/users/${u.id}`);
      setFeedback({ type: 'success', text: 'Pengguna berhasil dihapus.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleSaveRolePerms(role) {
    setBusy(true);
    try {
      const res = await api.put(`/api/settings/roles/${role.id}`, { permissions: role.permissions });
      setFeedback({ type: 'success', text: res.message });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function togglePerm(roleId, key) {
    setRoles((prev) =>
      prev.map((r) =>
        r.id === roleId
          ? { ...r, permissions: { ...r.permissions, [key]: !r.permissions?.[key] } }
          : r
      )
    );
  }

  async function handleSaveCompany(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.put('/api/settings/app', appSettings);
      setFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadBackup() {
    try {
      const res = await fetch('/api/settings/backup', {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Gagal mengunduh backup database.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `po-tam-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({ type: 'success', text: 'Backup database berhasil diunduh.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  const editableRoles = roles.filter((r) => r.name !== 'admin');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">Pengaturan Sistem</h1>
        <p className="text-sm text-slate-500">
          Kelola akun admin & marketing, hak akses menu, histori audit log, profil perusahaan, dan backup database.
        </p>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'users', label: 'Manajemen Pengguna', icon: Users },
          { id: 'roles', label: 'Hak Akses Role', icon: Shield },
          { id: 'logs', label: 'Audit Log Aktivitas', icon: History },
          { id: 'company', label: 'Profil & Backup DB', icon: Building2 },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-[#0F172A] text-sky-300 shadow'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: USERS */}
      {tab === 'users' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateUser} className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm space-y-3 text-xs">
            <h3 className="flex items-center gap-1.5 font-bold text-slate-900 text-sm">
              <Plus className="h-4 w-4 text-blue-600" /> Tambah Akun Baru
            </h3>
            <div>
              <label className="font-semibold text-slate-700">Nama Lengkap *</label>
              <input
                type="text"
                required
                value={newUser.full_name}
                onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Username *</label>
              <input
                type="text"
                required
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Password *</label>
              <input
                type="password"
                required
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Role *</label>
              <select
                value={newUser.role_id}
                onChange={(e) => setNewUser({ ...newUser, role_id: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-700">No. HP / WhatsApp</label>
              <input
                type="text"
                value={newUser.phone}
                onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#0F172A] py-2.5 font-bold text-white hover:bg-blue-800"
            >
              Simpan Akun
            </button>
          </form>

          <div className="lg:col-span-2 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Nama & Username</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Kontak</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{u.full_name}</div>
                      <div className="text-[11px] text-slate-500">@{u.username}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold">{u.role_label}</td>
                    <td className="px-4 py-3">{u.phone || u.email || '-'}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleToggleUser(u)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          u.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'
                        }`}
                      >
                        {u.is_active ? 'Aktif' : 'Nonaktif'}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(u)}
                        className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: ROLE PERMISSIONS (MARKETING & PETUGAS) */}
      {tab === 'roles' && (
        <div className="space-y-5">
          {editableRoles.map((role) => (
            <div key={role.id} className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Pengaturan Hak Akses: {role.label}</h3>
                <p className="text-xs text-slate-500">
                  Tentukan menu dan kewenangan yang boleh diakses oleh role <strong>{role.label}</strong>.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {PERM_LABELS.map((p) => (
                  <label
                    key={p.key}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 text-xs font-semibold text-slate-900"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(role.permissions?.[p.key])}
                      onChange={() => togglePerm(role.id, p.key)}
                      className="h-4 w-4 accent-blue-600"
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveRolePerms(role)}
                  className="rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-6 py-2.5 text-xs font-extrabold text-white shadow hover:brightness-110"
                >
                  Simpan Hak Akses {role.label}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Pengguna</th>
                  <th className="px-4 py-3">Aksi</th>
                  <th className="px-4 py-3">No. Booking</th>
                  <th className="px-4 py-3">Deskripsi Aktivitas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{formatDateTimeID(l.created_at)}</td>
                    <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">{l.user_name}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="rounded bg-blue-50/80 px-2 py-0.5 text-[10px] font-bold text-slate-700">{l.action}</span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold whitespace-nowrap">{l.booking_number || '-'}</td>
                    <td className="px-4 py-2.5 text-slate-600">{l.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: COMPANY SETTINGS & DATABASE BACKUP */}
      {tab === 'company' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleSaveCompany} className="lg:col-span-2 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-4 text-xs">
            <h3 className="text-base font-bold text-slate-900">Informasi Perusahaan & Rekening Resmi</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="font-semibold text-slate-700">Nama Perusahaan</label>
                <input
                  type="text"
                  value={appSettings.company_name || ''}
                  onChange={(e) => setAppSettings({ ...appSettings, company_name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Nomor WhatsApp Resmi (628...)</label>
                <input
                  type="text"
                  value={appSettings.company_whatsapp || ''}
                  onChange={(e) => setAppSettings({ ...appSettings, company_whatsapp: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Telepon Kantor</label>
                <input
                  type="text"
                  value={appSettings.company_phone || ''}
                  onChange={(e) => setAppSettings({ ...appSettings, company_phone: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Email</label>
                <input
                  type="email"
                  value={appSettings.company_email || ''}
                  onChange={(e) => setAppSettings({ ...appSettings, company_email: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700">Alamat Kantor / Pool</label>
                <input
                  type="text"
                  value={appSettings.company_address || ''}
                  onChange={(e) => setAppSettings({ ...appSettings, company_address: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700">Rekening Pembayaran Resmi</label>
                <textarea
                  rows={2}
                  value={appSettings.bank_accounts || ''}
                  onChange={(e) => setAppSettings({ ...appSettings, bank_accounts: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#0F172A] px-5 py-2.5 font-bold text-white hover:bg-blue-800"
            >
              Simpan Profil Perusahaan
            </button>
          </form>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F172A] text-sky-300">
              <Database className="h-6 w-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Backup Database MySQL</h3>
            <p className="text-xs leading-relaxed text-slate-500">
              Unduh salinan lengkap seluruh data operasional (katalog, armada, penyewa, booking, jadwal, SO, pembayaran, bukti transfer, dan audit log) dalam format JSON.
            </p>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="w-full rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 py-3 text-xs font-extrabold text-white shadow hover:brightness-110"
            >
              Unduh Backup Database Sekarang
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
