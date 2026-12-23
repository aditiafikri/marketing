import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Bus,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  History,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { buildWhatsAppUrl, calculateTotalDays, formatDateID, formatDateTimeID, formatRupiah } from '../../lib/format';
import { PaymentStatusBadge } from '../../components/Badges';
import BusSeatMap from '../../components/BusSeatMap';

export default function TenantsPage() {
  const { hasPerm, canEdit } = useAuth();
  const [tenants, setTenants] = useState([]);
  const [allSoOptions, setAllSoOptions] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [soFilter, setSoFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [paymentStatus, setPaymentStatus] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const [crewForm, setCrewForm] = useState({ driver_name: '', crew_name: '' });
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({ start_date: '', end_date: '', reason: '' });
  const [swapOpen, setSwapOpen] = useState(false);
  const [swapCategoryId, setSwapCategoryId] = useState('');
  const [availableUnits, setAvailableUnits] = useState([]);
  const [swapUnitIds, setSwapUnitIds] = useState([]);
  const [swapBackupUnits, setSwapBackupUnits] = useState([]);
  const [newBackup, setNewBackup] = useState({ unit_name: '', plate_number: '', seat_capacity: '48', notes: '' });
  const [swapReason, setSwapReason] = useState('');
  const [soFile, setSoFile] = useState(null);
  const [soNotes, setSoNotes] = useState('');
  const [previewMedia, setPreviewMedia] = useState(null); // { title, subtitle, filePath, fileName, isPdf }
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function loadTenants() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (soFilter && soFilter !== 'ALL') qs.set('soNumber', soFilter);
      if (categoryFilter !== 'ALL') qs.set('categoryId', categoryFilter);
      if (search) qs.set('search', search);
      if (paymentStatus !== 'ALL') qs.set('paymentStatus', paymentStatus);
      const [data, cats] = await Promise.all([
        api.get(`/api/tenants?${qs.toString()}`),
        api.get('/api/catalog'),
      ]);
      setTenants(data);
      setCatalog(cats);
      if (soFilter === 'ALL' && !search && categoryFilter === 'ALL' && paymentStatus === 'ALL') {
        setAllSoOptions([...new Set(data.map((t) => t.so_number).filter(Boolean))]);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTenants();
  }, [soFilter, categoryFilter, paymentStatus]);

  async function openDetail(id) {
    try {
      const data = await api.get(`/api/tenants/${id}`);
      setSelected(data);
      setCrewForm({ driver_name: data.driver_name || '', crew_name: data.crew_name || '' });
      setScheduleOpen(false);
      setScheduleForm({ start_date: data.start_date || '', end_date: data.end_date || '', reason: '' });
      setSwapOpen(false);
      const currentIds = data.assigned_units?.length
        ? data.assigned_units.map((u) => u.id)
        : data.fleet_unit_id
        ? [data.fleet_unit_id]
        : [];
      setSwapUnitIds(currentIds);
      setSwapBackupUnits(Array.isArray(data.backup_units) ? data.backup_units : []);
      setNewBackup({
        unit_name: '',
        plate_number: '',
        seat_capacity: String(data.category_capacity || 48),
        notes: '',
      });
      setSwapReason('');
      setSoFile(null);
      setSoNotes('');
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function loadSwapUnits(bookingId, catId) {
    const qs = catId ? `?categoryId=${catId}` : '';
    const units = await api.get(`/api/bookings/${bookingId}/available-units${qs}`);
    setAvailableUnits(units);
  }

  function openScheduleEdit() {
    if (!selected) return;
    setSwapOpen(false);
    setScheduleForm({
      start_date: selected.start_date || '',
      end_date: selected.end_date || '',
      reason: '',
    });
    setScheduleOpen(true);
  }

  async function handleSaveSchedule(e) {
    e.preventDefault();
    if (!selected) return;
    const totalDays = calculateTotalDays(scheduleForm.start_date, scheduleForm.end_date);
    if (totalDays <= 0) {
      setFeedback({ type: 'error', text: 'Tanggal selesai harus sama atau setelah tanggal mulai.' });
      return;
    }
    setBusy(true);
    try {
      const res = await api.put(`/api/tenants/${selected.id}/schedule`, scheduleForm);
      setFeedback({ type: 'success', text: res.message });
      setScheduleOpen(false);
      await openDetail(selected.id);
      await loadTenants();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function openSwapUnit() {
    if (!selected) return;
    try {
      setScheduleOpen(false);
      setSwapCategoryId(String(selected.category_id));
      await loadSwapUnits(selected.id, selected.category_id);
      const currentIds = selected.assigned_units?.length
        ? selected.assigned_units.map((u) => u.id)
        : selected.fleet_unit_id
        ? [selected.fleet_unit_id]
        : [];
      setSwapUnitIds(currentIds);
      setSwapBackupUnits(Array.isArray(selected.backup_units) ? selected.backup_units : []);
      setNewBackup({
        unit_name: '',
        plate_number: '',
        seat_capacity: String(selected.category_capacity || 48),
        notes: '',
      });
      setSwapReason('');
      setSwapOpen(true);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  function addSwapBackupUnit() {
    const name = newBackup.unit_name.trim();
    if (!name) {
      setFeedback({ type: 'error', text: 'Nama unit backup/tambahan wajib diisi.' });
      return;
    }
    const activeCat = catalog.find((c) => String(c.id) === String(swapCategoryId));
    const cap = Number(newBackup.seat_capacity || activeCat?.seat_capacity || 48);
    setSwapBackupUnits((prev) => [
      ...prev,
      {
        id: `backup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        unit_name: name,
        plate_number: newBackup.plate_number.trim().toUpperCase(),
        seat_capacity: Number.isFinite(cap) && cap > 0 ? cap : 48,
        notes: newBackup.notes.trim(),
        is_backup: true,
      },
    ]);
    setNewBackup({
      unit_name: '',
      plate_number: '',
      seat_capacity: String(activeCat?.seat_capacity || selected?.category_capacity || 48),
      notes: '',
    });
  }

  function removeSwapBackupUnit(backupId) {
    setSwapBackupUnits((prev) => prev.filter((u) => u.id !== backupId));
  }

  async function handleSwapCategoryChange(newCatId) {
    setSwapCategoryId(newCatId);
    setSwapUnitIds([]);
    const cat = catalog.find((c) => String(c.id) === String(newCatId));
    if (cat?.seat_capacity) {
      setNewBackup((prev) => ({ ...prev, seat_capacity: String(cat.seat_capacity) }));
    }
    try {
      await loadSwapUnits(selected.id, newCatId);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  function toggleSwapUnit(unitId) {
    setSwapUnitIds((prev) =>
      prev.includes(unitId) ? prev.filter((x) => x !== unitId) : [...prev, unitId]
    );
  }

  async function handleSwapUnit(e) {
    e.preventDefault();
    if (!swapUnitIds.length && !swapBackupUnits.length) {
      setFeedback({ type: 'error', text: 'Pilih minimal 1 unit PO TAM atau tambahkan minimal 1 unit backup.' });
      return;
    }
    setBusy(true);
    try {
      const res = await api.put(`/api/tenants/${selected.id}/fleet-unit`, {
        category_id: Number(swapCategoryId),
        fleet_unit_ids: swapUnitIds,
        backup_units: swapBackupUnits,
        reason: swapReason,
      });
      setFeedback({ type: 'success', text: res.message });
      setSwapOpen(false);
      await openDetail(selected.id);
      await loadTenants();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCrew(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put(`/api/tenants/${selected.id}/crew`, crewForm);
      setFeedback({ type: 'success', text: 'Data driver dan kru berhasil disimpan.' });
      await openDetail(selected.id);
      await loadTenants();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadSO(e) {
    e.preventDefault();
    if (!soFile) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('so_file', soFile);
      if (soNotes) fd.append('notes', soNotes);
      const res = await api.post(`/api/tenants/${selected.id}/so`, fd, { isFormData: true });
      setFeedback({ type: 'success', text: res.message });
      await openDetail(selected.id);
      await loadTenants();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function handleCancelBooking() {
    setCancelReason('');
    setCancelModalOpen(true);
  }

  async function handleConfirmCancel(e) {
    e.preventDefault();
    const trimmed = cancelReason.trim();
    if (!trimmed || !selected) return;
    setBusy(true);
    try {
      const res = await api.post(`/api/bookings/${selected.id}/cancel-approval`, { reason: trimmed });
      setFeedback({ type: 'success', text: res.message });
      setCancelModalOpen(false);
      setCancelReason('');
      setSelected(null);
      window.dispatchEvent(new Event('potam:refresh-badges'));
      await loadTenants();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  const currentSO = selected?.surat_orders?.find((s) => s.is_current === 1) || selected?.surat_orders?.[0];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">Data Penyewa</h1>
        <p className="text-sm text-slate-500">
          Daftar seluruh penyewaan bus yang telah disetujui (ACC), lengkap dengan unit armada, dokumen SO, dan status pembayaran.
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

      {/* Smart Marketing Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
        <select
          value={soFilter}
          onChange={(e) => setSoFilter(e.target.value)}
          className="rounded-xl border border-blue-300 bg-blue-50/50 px-3 py-2 text-xs font-semibold text-slate-900"
        >
          <option value="ALL">Semua No. SO</option>
          {allSoOptions.map((so) => (
            <option key={so} value={so}>
              SO: {so}
            </option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="ALL">Semua Kategori Bus</option>
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>

        <select
          value={paymentStatus}
          onChange={(e) => setPaymentStatus(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="ALL">Semua Status Bayar</option>
          <option value="BELUM PANJAR">BELUM PANJAR</option>
          <option value="SUDAH PANJAR">SUDAH PANJAR</option>
          <option value="LUNAS">LUNAS</option>
        </select>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-blue-600" />
          <input
            type="text"
            placeholder="Cari nama penyewa, WhatsApp, atau tujuan..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadTenants()}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs"
          />
        </div>

        <button
          type="button"
          onClick={loadTenants}
          className="rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
        >
          Cari
        </button>
        <button
          type="button"
          onClick={() => {
            setSoFilter('ALL');
            setCategoryFilter('ALL');
            setPaymentStatus('ALL');
            setSearch('');
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
        >
          Reset
        </button>
      </div>

      {/* Table (Strictly NO booking status column!) */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-3">No. SO</th>
                <th className="px-3 py-3">Nama Penyewa</th>
                <th className="px-3 py-3">No. WhatsApp</th>
                <th className="px-3 py-3 text-center">Hari Ops</th>
                <th className="px-3 py-3">Penjemputan</th>
                <th className="px-3 py-3">Tujuan</th>
                <th className="px-3 py-3 text-center">Pax</th>
                <th className="px-3 py-3 text-center">Armada</th>
                <th className="px-3 py-3 text-right">Total Biaya</th>
                <th className="px-3 py-3 text-right">Pembayaran</th>
                <th className="px-3 py-3 text-right">Sisa</th>
                <th className="px-3 py-3">Status Pembayaran</th>
                <th className="px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={13} className="px-4 py-10 text-center text-slate-500">Memuat data penyewa...</td>
                </tr>
              ) : tenants.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-10 text-center text-slate-500">Belum ada penyewa yang disetujui.</td>
                </tr>
              ) : (
                tenants.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{t.so_number || '-'}</div>
                      <div className="text-[10px] text-slate-400">{t.booking_number}</div>
                    </td>
                    <td className="px-3 py-3 font-semibold whitespace-nowrap">{t.customer_name}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{t.whatsapp_number}</td>
                    <td className="px-3 py-3 text-center font-bold">{t.total_days} Hari</td>
                    <td className="px-3 py-3 max-w-[140px] truncate">{t.pickup_point}</td>
                    <td className="px-3 py-3 max-w-[150px] truncate font-medium">{t.destination}</td>
                    <td className="px-3 py-3 text-center">{t.passenger_count}</td>
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <div className="font-bold text-slate-900">
                        {t.assigned_unit_names || t.unit_name || t.unit_code || '-'}
                        {Number(t.assigned_unit_count || 0) > 1 && (
                          <span className="ml-1.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                            {t.assigned_unit_count} Bus
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500">{t.category_name}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap">{formatRupiah(t.total_rental_price)}</td>
                    <td className="px-3 py-3 text-right font-semibold text-emerald-700 tabular-nums whitespace-nowrap">{formatRupiah(t.total_paid)}</td>
                    <td className="px-3 py-3 text-right font-semibold text-red-700 tabular-nums whitespace-nowrap">{formatRupiah(t.remaining_amount)}</td>
                    <td className="px-3 py-3"><PaymentStatusBadge status={t.payment_status} /></td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openDetail(t.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Detail
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Executive Split Detail Modal (Manifest-Style Left Info + Right Visual Bus Seat Map) */}
      {selected && (() => {
        const totalPrice = Number(selected.total_rental_price || 0);
        const totalPaid = Number(selected.total_paid || 0);
        const paidPct = totalPrice > 0 ? Math.min(100, Math.round((totalPaid / totalPrice) * 100)) : 0;
        const perDay = selected.total_days > 0 ? totalPrice / selected.total_days : 0;
        const regularList = Array.isArray(selected.assigned_units) ? selected.assigned_units : [];
        const backupList = Array.isArray(selected.backup_units) ? selected.backup_units : [];
        const assignedList =
          regularList.length > 0 || backupList.length > 0
            ? [...regularList, ...backupList]
            : [
                {
                  id: selected.fleet_unit_id,
                  unit_name: selected.unit_name || selected.unit_code || '-',
                  plate_number: selected.plate_number,
                  seat_capacity: selected.unit_capacity || selected.category_capacity || 48,
                },
              ];
        const totalSeatsCapacity = assignedList.reduce((sum, u) => sum + Number(u.seat_capacity || 0), 0);
        const isToiletBus =
          Boolean(selected.has_toilet) ||
          (selected.toilet_label?.toLowerCase() === 'toilet');

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5 backdrop-blur-xs"
            onClick={() => setSelected(null)}
          >
            <div
              className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Crisp White Top Modal Bar (matching manifest reference) */}
              <div className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <Bus className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-extrabold tracking-tight text-slate-900 truncate">
                        Detail Penyewaan PO TAM — {selected.so_number || selected.booking_number}
                      </h2>
                      <PaymentStatusBadge status={selected.payment_status} />
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {selected.customer_name} • {selected.category_name} • Kode Booking: {selected.booking_number}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* 2-Column Split Body (Left 8 cols: Info/Rute/Biaya/SO | Right 4 cols: Denah Kursi Armada) */}
              <div className="grid flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
                {/* LEFT COLUMN (8 cols) */}
                <div className="space-y-4 text-xs lg:col-span-8">
                  {/* Top Info Card 1: Keberangkatan + Quick Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-2xs">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                        <Calendar className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                          Jadwal Operasional ({selected.total_days} Hari)
                        </div>
                        <div className="text-sm font-extrabold text-slate-900">
                          {formatDateID(selected.start_date)} – {formatDateID(selected.end_date)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={buildWhatsAppUrl(
                          selected.whatsapp_number,
                          `Yth. Bapak/Ibu ${selected.customer_name}, berikut informasi penyewaan bus PO TAM (SO: ${selected.so_number || selected.booking_number}) tujuan ${selected.destination} pada ${formatDateID(selected.start_date)} s.d. ${formatDateID(selected.end_date)}.`
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp Penyewa
                      </a>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => (scheduleOpen ? setScheduleOpen(false) : openScheduleEdit())}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                            scheduleOpen
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'
                          }`}
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          {scheduleOpen ? 'Tutup Jadwal' : 'Ubah Jadwal'}
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => (swapOpen ? setSwapOpen(false) : openSwapUnit())}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                            swapOpen
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'
                          }`}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {swapOpen ? 'Tutup Ganti Unit' : 'Ganti Unit'}
                        </button>
                      )}
                      {hasPerm('can_approve_booking') && (
                        <button
                          type="button"
                          onClick={handleCancelBooking}
                          disabled={busy}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                          title="Batalkan Penyewaan & Lepas Jadwal"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Top Info Card 2: Unit / Kru / Penyewa / Okupansi Pill */}
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-2xs">
                    <div className="flex items-start gap-2.5">
                      <Bus className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <div>
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                          Unit Armada ({assignedList.length} Bus)
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-slate-900">
                          {assignedList.map((u, idx) => (
                            <span key={u.id || idx} className="inline-flex items-center gap-1">
                              <span>{u.unit_name}</span>
                              {u.is_backup && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 border border-amber-200">
                                  Backup
                                </span>
                              )}
                              {idx < assignedList.length - 1 && <span className="text-slate-400">,</span>}
                            </span>
                          ))}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {assignedList.map((u) => u.plate_number).filter(Boolean).join(' • ') || '-'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <Users className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <div>
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                          Kru Ditugaskan
                        </div>
                        <div className="font-bold text-slate-900">
                          {selected.driver_name || 'Driver belum diisi'}
                          {selected.crew_name ? ` • ${selected.crew_name}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <Phone className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <div>
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                          Kontak Penyewa
                        </div>
                        <div className="font-bold text-blue-700">{selected.whatsapp_number}</div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0F172A] px-3.5 py-2 text-center text-white">
                      <div className="text-[9px] font-bold tracking-wider text-slate-400 uppercase">OKUPANSI</div>
                      <div className="text-sm font-extrabold tabular-nums">
                        <span className="text-sky-400">{selected.passenger_count}</span> / {totalSeatsCapacity}
                      </div>
                    </div>
                  </div>

                  {/* Expandable Edit Schedule Panel (Admin & Marketing) */}
                  {scheduleOpen && (
                    <form onSubmit={handleSaveSchedule} className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 space-y-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-bold text-blue-950 text-sm">Ubah Jadwal Penyewaan</div>
                          <div className="text-[11px] text-slate-600">
                            Otomatis mengecek bentrok jadwal pada seluruh unit PO TAM yang terpasang.
                          </div>
                        </div>
                        <button type="button" onClick={() => setScheduleOpen(false)} className="text-slate-500 hover:text-slate-800">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">Tanggal Mulai *</label>
                          <input
                            type="date"
                            required
                            value={scheduleForm.start_date}
                            onChange={(e) => {
                              const nextStart = e.target.value;
                              setScheduleForm((prev) => ({
                                ...prev,
                                start_date: nextStart,
                                end_date: prev.end_date && prev.end_date < nextStart ? nextStart : prev.end_date,
                              }));
                            }}
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">Tanggal Selesai *</label>
                          <input
                            type="date"
                            required
                            min={scheduleForm.start_date || undefined}
                            value={scheduleForm.end_date}
                            onChange={(e) => setScheduleForm((prev) => ({ ...prev, end_date: e.target.value }))}
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                          />
                        </div>
                        <div className="flex flex-col justify-end">
                          <div className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-center">
                            <span className="text-[10px] font-semibold text-slate-500 uppercase">Total Durasi</span>
                            <div className="text-sm font-extrabold text-blue-700">
                              {calculateTotalDays(scheduleForm.start_date, scheduleForm.end_date) > 0
                                ? `${calculateTotalDays(scheduleForm.start_date, scheduleForm.end_date)} Hari`
                                : '-'}
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={scheduleForm.reason}
                          onChange={(e) => setScheduleForm((prev) => ({ ...prev, reason: e.target.value }))}
                          placeholder="Alasan perubahan jadwal (opsional)..."
                          className="flex-1 min-w-[200px] rounded-xl border border-slate-200 bg-white px-3 py-2"
                        />
                        <button
                          type="submit"
                          disabled={busy || calculateTotalDays(scheduleForm.start_date, scheduleForm.end_date) <= 0}
                          className="rounded-xl bg-blue-700 px-4 py-2 font-bold text-white shadow-sm hover:bg-blue-800 disabled:opacity-50"
                        >
                          {busy ? 'Menyimpan...' : 'Simpan Jadwal'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Expandable Swap Fleet Unit Panel (PO TAM + Temporary Backup Units) */}
                  {swapOpen && (
                    <form onSubmit={handleSwapUnit} className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 space-y-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <div className="font-bold text-blue-950 text-sm">
                          Ganti / Tambah Unit Armada ({formatDateID(selected.start_date, true)} s.d. {formatDateID(selected.end_date, true)})
                        </div>
                        <button type="button" onClick={() => setSwapOpen(false)} className="text-slate-500 hover:text-slate-800">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Kategori Katalog Penyewa <span className="font-normal text-slate-500">(Bisa diganti jika semua unit kategori ini sedang tidak tersedia)</span>
                        </label>
                        <select
                          value={swapCategoryId}
                          onChange={(e) => handleSwapCategoryChange(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-blue-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
                        >
                          {catalog.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} {c.id === selected.category_id ? '(Kategori Saat Ini)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      {availableUnits.length > 0 && availableUnits.every((u) => !u.available && u.id !== selected.fleet_unit_id) && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                          Tidak ada unit pengganti yang tersedia pada kategori ini. Silakan ganti <strong>Kategori Katalog Penyewa</strong> di atas.
                        </div>
                      )}
                      <div className="grid gap-2 max-h-48 overflow-y-auto pr-1">
                        {availableUnits.map((u) => {
                          const isCurrent = selected.assigned_units?.some((au) => au.id === u.id) || u.id === selected.fleet_unit_id;
                          const disabled = !u.available && !isCurrent;
                          const checked = swapUnitIds.includes(u.id);
                          return (
                            <label
                              key={u.id}
                              className={`flex items-start gap-2.5 rounded-xl border p-3 transition ${
                                disabled
                                  ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-60'
                                  : checked
                                  ? 'cursor-pointer border-blue-600 bg-white ring-2 ring-blue-500/20'
                                  : 'cursor-pointer border-slate-200 bg-white/90 hover:bg-white'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={disabled}
                                checked={checked}
                                onChange={() => toggleSwapUnit(u.id)}
                                className="mt-0.5 h-4 w-4 accent-blue-600"
                              />
                              <div className="flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">
                                    {u.unit_name} ({u.plate_number}) {isCurrent && <span className="text-blue-600">[Unit Saat Ini]</span>}
                                  </span>
                                  <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                                    {u.seat_capacity} Seat
                                  </span>
                                </div>
                                <div className={`mt-0.5 text-[11px] ${disabled ? 'text-rose-600 font-semibold' : 'text-emerald-700'}`}>
                                  {isCurrent ? 'Sedang terpasang pada penyewaan ini' : u.reason}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                      {/* Backup / Temporary Additional Units (NOT saved to Data Armada) */}
                      <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-amber-950">
                              Unit Tambahan / Backup (Tidak Masuk Data Armada)
                            </div>
                            <div className="text-[10px] text-amber-800/90">
                              Gunakan untuk armada cadangan / rekanan sementara — hanya tercatat di penyewaan ini.
                            </div>
                          </div>
                          {swapBackupUnits.length > 0 && (
                            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                              {swapBackupUnits.length} Unit Backup
                            </span>
                          )}
                        </div>

                        <div className="grid gap-2 sm:grid-cols-12">
                          <input
                            type="text"
                            value={newBackup.unit_name}
                            onChange={(e) => setNewBackup((prev) => ({ ...prev, unit_name: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addSwapBackupUnit();
                              }
                            }}
                            placeholder="Nama unit backup * (mis. Bus Rekanan A)"
                            className="sm:col-span-4 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            value={newBackup.plate_number}
                            onChange={(e) => setNewBackup((prev) => ({ ...prev, plate_number: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addSwapBackupUnit();
                              }
                            }}
                            placeholder="No. Polisi (opsional)"
                            className="sm:col-span-3 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs uppercase"
                          />
                          <input
                            type="number"
                            min="1"
                            value={newBackup.seat_capacity}
                            onChange={(e) => setNewBackup((prev) => ({ ...prev, seat_capacity: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addSwapBackupUnit();
                              }
                            }}
                            placeholder="Kursi"
                            className="sm:col-span-2 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={addSwapBackupUnit}
                            className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Tambah Backup
                          </button>
                        </div>

                        {swapBackupUnits.length > 0 && (
                          <div className="space-y-1.5">
                            {swapBackupUnits.map((bu) => (
                              <div
                                key={bu.id}
                                className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-white px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">
                                    <span>{bu.unit_name}</span>
                                    {bu.plate_number && <span className="text-slate-500 font-normal">({bu.plate_number})</span>}
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                      Backup
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-500">{bu.seat_capacity} Seat • Tidak masuk Data Armada</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeSwapBackupUnit(bu.id)}
                                  className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                                  title="Hapus unit backup"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={swapReason}
                          onChange={(e) => setSwapReason(e.target.value)}
                          placeholder="Alasan penggantian/penambahan unit..."
                          className="flex-1 min-w-[200px] rounded-xl border border-slate-200 bg-white px-3 py-2"
                        />
                        <button
                          type="submit"
                          disabled={busy || (swapUnitIds.length === 0 && swapBackupUnits.length === 0)}
                          className="rounded-xl bg-blue-700 px-4 py-2 font-bold text-white shadow-sm hover:bg-blue-800 disabled:opacity-50"
                        >
                          Simpan Armada ({swapUnitIds.length + swapBackupUnits.length} Unit)
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Data Penyewa, Rute & Rincian Perjalanan (Clean Structured Table Card) */}
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
                    <div className="flex items-center justify-between bg-[#0F172A] px-5 py-2.5 text-[11px] font-bold tracking-wider text-white uppercase">
                      <span>Data Penyewa, Rute & Rincian Perjalanan</span>
                      <span className="text-sky-300">{selected.category_name}</span>
                    </div>
                    <div className="grid gap-4 p-5 sm:grid-cols-2">
                      <div className="space-y-3">
                        <div className="relative pl-5 space-y-3 before:absolute before:top-2 before:bottom-2 before:left-1.5 before:w-0.5 before:bg-blue-200">
                          <div className="relative">
                            <span className="absolute -left-5 top-1 h-3 w-3 rounded-full border-2 border-blue-600 bg-white" />
                            <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Titik Penjemputan</div>
                            <div className="font-bold text-slate-900">{selected.pickup_point}</div>
                          </div>
                          <div className="relative">
                            <span className="absolute -left-5 top-1 h-3 w-3 rounded-full bg-blue-600" />
                            <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Tujuan Perjalanan</div>
                            <div className="font-bold text-slate-900">{selected.destination}</div>
                          </div>
                        </div>
                        {selected.route && (
                          <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Rute Perjalanan</div>
                            <div className="mt-0.5 text-slate-700">{selected.route}</div>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 rounded-xl bg-slate-50 p-3.5 border border-slate-100">
                        <div className="flex justify-between gap-2 border-b border-slate-200/70 pb-1.5">
                          <span className="text-slate-500">Nama Penyewa</span>
                          <strong className="text-slate-900 text-right">{selected.customer_name}</strong>
                        </div>
                        <div className="flex justify-between gap-2 border-b border-slate-200/70 pb-1.5">
                          <span className="text-slate-500">Alamat / Instansi</span>
                          <strong className="text-slate-800 text-right">{selected.address_or_institution || '-'}</strong>
                        </div>
                        <div className="flex justify-between gap-2 border-b border-slate-200/70 pb-1.5">
                          <span className="text-slate-500">Keperluan</span>
                          <strong className="text-slate-800 text-right">{selected.trip_purpose || '-'}</strong>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Uang Tol</span>
                          <strong className="text-blue-700 text-right">{selected.payment_settings?.uang_tol || 'TIDAK INCLUDE'}</strong>
                        </div>
                      </div>
                    </div>

                    {/* Inline Driver & Kru Form */}
                    {canEdit && (
                      <form onSubmit={handleSaveCrew} className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
                        <input
                          type="text"
                          value={crewForm.driver_name}
                          onChange={(e) => setCrewForm({ ...crewForm, driver_name: e.target.value })}
                          placeholder="Nama Driver..."
                          className="flex-1 min-w-[140px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={crewForm.crew_name}
                          onChange={(e) => setCrewForm({ ...crewForm, crew_name: e.target.value })}
                          placeholder="Nama Kru / Kenek..."
                          className="flex-1 min-w-[140px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-blue-800"
                        >
                          Simpan Kru
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Financial Summary + Payment History Ledger */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="text-[10px] font-semibold text-slate-500 uppercase">Total Biaya Sewa</div>
                        <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">{formatRupiah(totalPrice)}</div>
                        <div className="text-[10px] font-semibold text-blue-600 tabular-nums">
                          {perDay > 0 ? `${formatRupiah(perDay)} / hari × ${selected.total_days} hr` : '-'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                        <div className="text-[10px] font-semibold text-emerald-700 uppercase">Terbayar ({paidPct}%)</div>
                        <div className="mt-0.5 text-base font-extrabold text-emerald-700 tabular-nums">{formatRupiah(totalPaid)}</div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-emerald-200">
                          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${paidPct}%` }} />
                        </div>
                      </div>
                      <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
                        <div className="text-[10px] font-semibold text-rose-700 uppercase">Sisa Tagihan</div>
                        <div className="mt-0.5 text-base font-extrabold text-rose-700 tabular-nums">{formatRupiah(selected.remaining_amount)}</div>
                        <div className="text-[10px] text-slate-500">Status: <strong>{selected.payment_status}</strong></div>
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                          Histori Pembayaran Terverifikasi ({selected.payments?.length || 0})
                        </span>
                      </div>
                      {!selected.payments?.length ? (
                        <div className="rounded-xl bg-slate-50 p-3 text-center text-slate-400">
                          Belum ada pembayaran terverifikasi.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                          {selected.payments.map((p) => (
                            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                              <div className="flex items-center gap-2.5">
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                                <div>
                                  <div className="font-bold text-slate-900">
                                    {p.payment_type.replace('_', ' ')} • <span className="font-normal text-slate-500">{formatDateID(p.payment_date)}</span>
                                  </div>
                                  {p.notes && <div className="text-[11px] text-slate-500">{p.notes}</div>}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {p.proof_file_path && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewMedia({
                                        title: `Bukti Transfer — ${p.payment_type.replace('_', ' ')} (${formatRupiah(p.amount)})`,
                                        subtitle: `${formatDateID(p.payment_date)}${p.notes ? ` • ${p.notes}` : ''}`,
                                        filePath: p.proof_file_path,
                                        fileName: p.proof_file_name || 'bukti-transfer.jpg',
                                        isPdf: false,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                                  >
                                    <Eye className="h-3.5 w-3.5" /> Lihat Bukti
                                  </button>
                                )}
                                <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                                  {formatRupiah(p.amount)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Dokumen SO Card */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-700 uppercase">
                        <FileText className="h-3.5 w-3.5 text-blue-600" /> Dokumen SO (Surat Order)
                      </span>
                    </div>
                    {currentSO ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">
                            {currentSO.file_name}{' '}
                            <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                              v{currentSO.version}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {currentSO.uploaded_by_name || 'Admin'} • {formatDateTimeID(currentSO.created_at)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewMedia({
                                title: `Dokumen SO v${currentSO.version}`,
                                subtitle: currentSO.file_name,
                                filePath: currentSO.file_path,
                                fileName: currentSO.file_name,
                                isPdf: currentSO.file_type === 'application/pdf' || currentSO.file_path?.toLowerCase().endsWith('.pdf'),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 font-bold text-white hover:bg-blue-800"
                          >
                            <Eye className="h-3.5 w-3.5" /> Lihat SO
                          </button>
                          <a
                            href={currentSO.file_path}
                            download={currentSO.file_name}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" /> Unduh
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800">
                        Dokumen SO belum diunggah.
                      </div>
                    )}

                    {hasPerm('can_upload_so') && canEdit && (
                      <form onSubmit={handleUploadSO} className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-blue-300 bg-blue-50/40 px-3 py-1.5 font-semibold text-blue-800 hover:bg-blue-50">
                          <Upload className="h-3.5 w-3.5 text-blue-600" />
                          {soFile ? soFile.name : currentSO ? 'Ganti SO' : 'Upload SO'}
                          <input
                            type="file"
                            accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                            onChange={(e) => setSoFile(e.target.files?.[0] || null)}
                            className="hidden"
                          />
                        </label>
                        <input
                          type="text"
                          value={soNotes}
                          onChange={(e) => setSoNotes(e.target.value)}
                          placeholder="Catatan revisi (opsional)"
                          className="flex-1 min-w-[140px] rounded-xl border border-slate-200 px-3 py-1.5"
                        />
                        <button
                          type="submit"
                          disabled={!soFile || busy}
                          className="rounded-xl bg-blue-700 px-3.5 py-1.5 font-bold text-white disabled:opacity-50"
                        >
                          Simpan
                        </button>
                      </form>
                    )}
                  </div>
                </div>

                {/* RIGHT COLUMN (4 cols): Visual Bus Seat Map */}
                <div className="lg:col-span-4">
                  <BusSeatMap
                    unitName={assignedList[0]?.unit_name}
                    seatCapacity={assignedList[0]?.seat_capacity || selected.category_capacity || 48}
                    hasToilet={isToiletBus}
                    occupiedCount={selected.passenger_count}
                    units={assignedList}
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Pop-up Modal Preview Gambar Bukti Transfer / Dokumen SO + Unduh */}
      {previewMedia && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setPreviewMedia(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3.5">
              <div className="min-w-0 pr-3">
                <div className="text-sm font-bold text-slate-900 truncate">{previewMedia.title}</div>
                <div className="text-[11px] text-slate-500 truncate">{previewMedia.subtitle}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={previewMedia.filePath}
                  download={previewMedia.fileName}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewMedia(null)}
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="bg-slate-100/70 p-4">
              {previewMedia.isPdf ? (
                <iframe
                  src={previewMedia.filePath}
                  title={previewMedia.title}
                  className="h-[70vh] w-full rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewMedia.filePath}
                  alt={previewMedia.title}
                  className="mx-auto max-h-[72vh] w-auto rounded-xl border border-slate-200 bg-white object-contain shadow-xs"
                />
              )}
            </div>
          </div>
        </div>
      )}
      {/* Custom Cancellation Confirmation Modal */}
      {cancelModalOpen && selected && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          onClick={() => !busy && setCancelModalOpen(false)}
        >
          <form
            onSubmit={handleConfirmCancel}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-3xl border border-rose-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-rose-700 via-rose-600 to-red-600 px-6 py-4 text-white">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-xs">
                  <AlertTriangle className="h-5 w-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold tracking-tight">Batalkan Penyewaan</h3>
                  <p className="truncate text-[11px] text-rose-100">
                    {selected.so_number || selected.booking_number} • {selected.customer_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setCancelModalOpen(false)}
                className="rounded-xl bg-white/15 p-1.5 text-white/90 transition hover:bg-white/25"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6 text-xs">
              <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-3.5 text-[11px] leading-relaxed text-rose-900">
                <strong>Perhatian:</strong> Setelah dikonfirmasi, jadwal armada pada Kalender akan{' '}
                <strong>dilepaskan</strong> dan data tetap tersimpan di menu <strong>Laporan</strong> dengan status{' '}
                <strong className="rounded bg-rose-200/80 px-1.5 py-0.5 text-rose-900">PEMBATALAN</strong>.
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-bold text-slate-600">Pilih Cepat Alasan (Opsional):</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Dibatalkan oleh penyewa',
                    'Jadwal ditunda / tidak jadi',
                    'Belum ada konfirmasi DP',
                    'Kendala teknis / cuaca',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelReason(preset)}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                        cancelReason === preset
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-800">
                  Alasan Pembatalan <span className="text-rose-600">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  autoFocus
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Tuliskan alasan pembatalan penyewaan secara jelas..."
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-900 transition focus:border-rose-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCancelModalOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy || !cancelReason.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md shadow-rose-600/25 transition hover:brightness-110 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {busy ? 'Membatalkan...' : 'Konfirmasi Pembatalan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
