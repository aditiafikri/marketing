import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Eye,
  FileImage,
  MessageCircle,
  Plus,
  Search,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { buildWhatsAppUrl, calculateTotalDays, formatDateID, formatRupiah } from '../../lib/format';
import { PaymentStatusBadge, ProofStatusBadge, ValidationStatusBadge } from '../../components/Badges';

export default function BookingsPage() {
  const { hasPerm, canEdit } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [bookings, setBookings] = useState([]);
  const [allSoOptions, setAllSoOptions] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    soNumber: 'ALL',
    search: '',
    startDate: '',
    endDate: '',
    paymentStatus: 'ALL',
    validationStatus: 'ALL',
  });

  // Detail modal state
  const [selected, setSelected] = useState(null);
  const [soNumberInput, setSoNumberInput] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({});

  // Approve modal state
  const [approveModal, setApproveModal] = useState(false);
  const [availableUnits, setAvailableUnits] = useState([]);
  const [showAllUnits, setShowAllUnits] = useState(false);
  const [approveForm, setApproveForm] = useState({
    so_number: '',
    category_id: '',
    fleet_unit_ids: [],
    backup_units: [],
    driver_name: '',
    crew_name: '',
    total_rental_price: '',
    harga_sewa_bus: 'INCLUDE',
    uang_panjar_dp: 'INCLUDE',
    uang_tol: 'TIDAK INCLUDE',
    so_notes: '',
  });
  const [soFile, setSoFile] = useState(null);
  const [newBackup, setNewBackup] = useState({ unit_name: '', plate_number: '', seat_capacity: '48', notes: '' });

  // Reject modal state
  const [rejectModal, setRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function loadBookings() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.soNumber && filters.soNumber !== 'ALL') qs.set('soNumber', filters.soNumber);
      if (filters.search) qs.set('search', filters.search);
      if (filters.startDate) qs.set('startDate', filters.startDate);
      if (filters.endDate) qs.set('endDate', filters.endDate);
      if (filters.paymentStatus !== 'ALL') qs.set('paymentStatus', filters.paymentStatus);
      if (filters.validationStatus !== 'ALL') qs.set('validationStatus', filters.validationStatus);

      const [list, cats] = await Promise.all([
        api.get(`/api/bookings?${qs.toString()}`),
        api.get('/api/catalog'),
      ]);
      setBookings(list);
      setCatalog(cats);
      if (filters.soNumber === 'ALL' && !filters.search && filters.validationStatus === 'ALL') {
        setAllSoOptions([...new Set(list.map((b) => b.so_number).filter(Boolean))]);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBookings();
  }, [filters.soNumber, filters.paymentStatus, filters.validationStatus, filters.startDate, filters.endDate]);

  useEffect(() => {
    const openId = searchParams.get('open');
    if (openId) {
      openDetail(Number(openId));
      setSearchParams({}, { replace: true });
    }
  }, [searchParams]);

  async function openDetail(id) {
    try {
      const detail = await api.get(`/api/bookings/${id}`);
      setSelected(detail);
      setSoNumberInput(detail.so_number || '');
      setEditMode(false);
      setEditForm({
        full_name: detail.customer_name,
        whatsapp_number: detail.whatsapp_number,
        address_or_institution: detail.address_or_institution || '',
        start_date: detail.start_date,
        end_date: detail.end_date,
        pickup_point: detail.pickup_point,
        destination: detail.destination,
        route: detail.route || '',
        passenger_count: detail.passenger_count,
        category_id: detail.category_id,
        trip_purpose: detail.trip_purpose || '',
        notes: detail.notes || '',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function loadApproveUnits(bookingId, catId) {
    const qs = catId ? `?categoryId=${catId}` : '';
    const units = await api.get(`/api/bookings/${bookingId}/available-units${qs}`);
    setAvailableUnits(units);
  }

  async function openApproveModal() {
    if (!selected) return;
    try {
      await loadApproveUnits(selected.id, selected.category_id);
      setApproveForm({
        so_number: selected.so_number || soNumberInput || '',
        category_id: String(selected.category_id),
        fleet_unit_ids: [],
        backup_units: [],
        driver_name: selected.driver_name || '',
        crew_name: selected.crew_name || '',
        total_rental_price: selected.total_rental_price > 0 ? String(selected.total_rental_price) : '',
        harga_sewa_bus: selected.payment_settings?.harga_sewa_bus || 'INCLUDE',
        uang_panjar_dp: selected.payment_settings?.uang_panjar_dp || 'INCLUDE',
        uang_tol: selected.payment_settings?.uang_tol || 'TIDAK INCLUDE',
        so_notes: '',
      });
      setNewBackup({
        unit_name: '',
        plate_number: '',
        seat_capacity: String(selected.category_capacity || 48),
        notes: '',
      });
      setSoFile(null);
      setApproveModal(true);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleApproveCategoryChange(newCatId) {
    setApproveForm((prev) => ({ ...prev, category_id: newCatId, fleet_unit_ids: [] }));
    const cat = catalog.find((c) => String(c.id) === String(newCatId));
    if (cat?.seat_capacity) {
      setNewBackup((prev) => ({ ...prev, seat_capacity: String(cat.seat_capacity) }));
    }
    try {
      await loadApproveUnits(selected.id, newCatId);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  function addApproveBackupUnit() {
    const name = newBackup.unit_name.trim();
    if (!name) {
      setFeedback({ type: 'error', text: 'Nama unit backup/tambahan wajib diisi.' });
      return;
    }
    const activeCat = catalog.find((c) => String(c.id) === String(approveForm.category_id));
    const cap = Number(newBackup.seat_capacity || activeCat?.seat_capacity || 48);
    setApproveForm((prev) => ({
      ...prev,
      backup_units: [
        ...prev.backup_units,
        {
          id: `backup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          unit_name: name,
          plate_number: newBackup.plate_number.trim().toUpperCase(),
          seat_capacity: Number.isFinite(cap) && cap > 0 ? cap : 48,
          notes: newBackup.notes.trim(),
          is_backup: true,
        },
      ],
    }));
    setNewBackup({
      unit_name: '',
      plate_number: '',
      seat_capacity: String(activeCat?.seat_capacity || 48),
      notes: '',
    });
  }

  function removeApproveBackupUnit(backupId) {
    setApproveForm((prev) => ({
      ...prev,
      backup_units: prev.backup_units.filter((u) => u.id !== backupId),
    }));
  }

  function toggleApproveUnit(unitId) {
    setApproveForm((prev) => {
      const exists = prev.fleet_unit_ids.includes(unitId);
      return {
        ...prev,
        fleet_unit_ids: exists
          ? prev.fleet_unit_ids.filter((x) => x !== unitId)
          : [...prev.fleet_unit_ids, unitId],
      };
    });
  }

  async function handleSaveSoNumber(e) {
    e.preventDefault();
    if (!soNumberInput.trim()) return;
    setActionBusy(true);
    try {
      const res = await api.patch(`/api/bookings/${selected.id}/so-number`, {
        so_number: soNumberInput.trim(),
      });
      setFeedback({ type: 'success', text: res.message });
      await openDetail(selected.id);
      await loadBookings();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    setActionBusy(true);
    try {
      await api.put(`/api/bookings/${selected.id}`, editForm);
      setFeedback({ type: 'success', text: 'Data booking berhasil diperbarui.' });
      await openDetail(selected.id);
      await loadBookings();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleApproveSubmit(e) {
    e.preventDefault();
    if (!approveForm.fleet_unit_ids.length && !approveForm.backup_units.length) {
      setFeedback({ type: 'error', text: 'Silakan pilih minimal 1 unit armada PO TAM atau tambahkan unit backup terlebih dahulu.' });
      return;
    }
    setActionBusy(true);
    try {
      const fd = new FormData();
      Object.entries(approveForm).forEach(([k, v]) => {
        if (k === 'fleet_unit_ids' || k === 'backup_units') fd.append(k, JSON.stringify(v));
        else fd.append(k, v);
      });
      if (soFile) fd.append('so_file', soFile);

      const res = await api.post(`/api/bookings/${selected.id}/approve`, fd, { isFormData: true });
      setFeedback({ type: 'success', text: `${res.message} Data telah dipindahkan ke menu Data Penyewa.` });
      setApproveModal(false);
      setSelected(null);
      window.dispatchEvent(new Event('potam:refresh-badges'));
      await loadBookings();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRejectSubmit(e) {
    e.preventDefault();
    setActionBusy(true);
    try {
      const res = await api.post(`/api/bookings/${selected.id}/reject`, { rejection_reason: rejectReason });
      setFeedback({ type: 'success', text: res.message });
      setRejectModal(false);
      setRejectReason('');
      window.dispatchEvent(new Event('potam:refresh-badges'));
      await openDetail(selected.id);
      await loadBookings();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleUpdateValidationStatus(status) {
    setActionBusy(true);
    try {
      await api.post(`/api/bookings/${selected.id}/status`, { validation_status: status });
      setFeedback({ type: 'success', text: `Status validasi diubah menjadi ${status}.` });
      window.dispatchEvent(new Event('potam:refresh-badges'));
      await openDetail(selected.id);
      await loadBookings();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">Booking Masuk</h1>
        <p className="text-sm text-slate-500">
          Kelola permintaan pemesanan dari konsumen, isi Nomor SO manual oleh Marketing/Super Admin, dan lakukan ACC (booking yang di-ACC otomatis pindah ke menu <strong>Data Penyewa</strong>).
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
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Smart Marketing Filter Bar */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={filters.soNumber}
            onChange={(e) => setFilters({ ...filters, soNumber: e.target.value })}
            className="rounded-xl border border-blue-300 bg-blue-50/50 px-3 py-2 text-xs font-semibold text-slate-900"
          >
            <option value="ALL">Semua No. SO</option>
            {allSoOptions.map((so) => (
              <option key={so} value={so}>SO: {so}</option>
            ))}
          </select>
          <div className="relative">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-blue-600" />
            <input
              type="text"
              placeholder="Nama penyewa / HP..."
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && loadBookings()}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            title="Tanggal Mulai Dari"
          />
          <input
            type="date"
            value={filters.endDate}
            onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            title="Tanggal Selesai Sampai"
          />
          <select
            value={filters.paymentStatus}
            onChange={(e) => setFilters({ ...filters, paymentStatus: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">Semua Status Bayar</option>
            <option value="BELUM PANJAR">BELUM PANJAR</option>
            <option value="SUDAH PANJAR">SUDAH PANJAR</option>
            <option value="LUNAS">LUNAS</option>
          </select>
          <div className="flex gap-1.5">
            <select
              value={filters.validationStatus}
              onChange={(e) => setFilters({ ...filters, validationStatus: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Validasi</option>
              <option value="BARU">Baru</option>
              <option value="MENUNGGU_PEMERIKSAAN">Menunggu Pemeriksaan</option>
              <option value="MINTA_PERUBAHAN_JADWAL">Minta Ubah Jadwal</option>
              <option value="DITOLAK">Ditolak</option>
            </select>
            <button
              type="button"
              onClick={() =>
                setFilters({ soNumber: 'ALL', search: '', startDate: '', endDate: '', paymentStatus: 'ALL', validationStatus: 'ALL' })
              }
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-3.5 py-3">No. SO</th>
                <th className="px-3.5 py-3">Tgl Ajuan</th>
                <th className="px-3.5 py-3">Penyewa & HP</th>
                <th className="px-3.5 py-3">Jadwal Sewa</th>
                <th className="px-3.5 py-3 text-center">Hari</th>
                <th className="px-3.5 py-3">Jemput & Tujuan</th>
                <th className="px-3.5 py-3 text-center">Pax</th>
                <th className="px-3.5 py-3">Kategori Bus</th>
                <th className="px-3.5 py-3">Bukti Transfer</th>
                <th className="px-3.5 py-3">Validasi Internal</th>
                <th className="px-3.5 py-3">Status Bayar</th>
                <th className="px-3.5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={12} className="px-4 py-10 text-center text-slate-500">
                    Memuat data booking masuk...
                  </td>
                </tr>
              ) : bookings.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-10 text-center text-slate-500">
                    Tidak ada data booking sesuai filter.
                  </td>
                </tr>
              ) : (
                bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      {b.so_number ? (
                        <div className="font-bold text-slate-900">{b.so_number}</div>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Belum diisi SO
                        </span>
                      )}
                      <div className="mt-0.5 text-[10px] text-slate-400">{b.booking_number}</div>
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">{formatDateID(b.created_at, true)}</td>
                    <td className="px-3.5 py-3">
                      <div className="font-semibold text-slate-900">{b.customer_name}</div>
                      <div className="text-[11px] text-slate-500">{b.whatsapp_number}</div>
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <div>{formatDateID(b.start_date, true)}</div>
                      <div className="text-[11px] text-slate-500">s.d. {formatDateID(b.end_date, true)}</div>
                    </td>
                    <td className="px-3.5 py-3 text-center font-bold">{b.total_days}</td>
                    <td className="px-3.5 py-3 max-w-[180px]">
                      <div className="truncate font-medium">{b.destination}</div>
                      <div className="truncate text-[11px] text-slate-500">Dari: {b.pickup_point}</div>
                    </td>
                    <td className="px-3.5 py-3 text-center">{b.passenger_count}</td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <div>{b.category_name}</div>
                      {Number(b.bus_count || 1) > 1 && (
                        <span className="mt-0.5 inline-block rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                          Butuh {b.bus_count} Bus
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      {b.latest_proof_path ? (
                        <div>
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <FileImage className="h-3.5 w-3.5" />
                            Ada ({b.proof_count})
                          </span>
                          {b.latest_proof_amount > 0 && (
                            <div className="text-[11px] text-slate-600 tabular-nums">
                              {formatRupiah(b.latest_proof_amount)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Belum ada</span>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      <ValidationStatusBadge status={b.validation_status} />
                    </td>
                    <td className="px-3.5 py-3">
                      <PaymentStatusBadge status={b.payment_status} />
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openDetail(b.id)}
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

      {/* Executive Centered Modal: Booking Detail & Validation */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setSelected(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-slate-50 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-[#0B1120] via-[#0F172A] to-blue-950 px-6 py-5 text-white">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-blue-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-300 ring-1 ring-sky-400/30">
                      {selected.so_number ? `SO: ${selected.so_number}` : 'NO. SO BELUM DIISI'}
                    </span>
                    <span className="text-[11px] text-slate-400">{selected.booking_number}</span>
                    <ValidationStatusBadge status={selected.validation_status} />
                    <PaymentStatusBadge status={selected.payment_status} />
                  </div>
                  <h2 className="mt-1.5 text-xl font-extrabold tracking-tight text-white">
                    {selected.customer_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-300">
                    {selected.whatsapp_number} • {selected.category_name} ({selected.passenger_count} Pax) • {selected.total_days} Hari
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-xl bg-white/10 p-2 text-slate-300 hover:bg-white/20 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-5 p-6">
              {/* Manual SO Number Form (Marketing & Super Admin) */}
              {canEdit && (
                <form
                  onSubmit={handleSaveSoNumber}
                  className="flex flex-wrap items-end gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 p-4"
                >
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-xs font-bold text-slate-900">
                      Nomor SO (Diisi Manual oleh Marketing / Super Admin)
                    </label>
                    <input
                      type="text"
                      required
                      value={soNumberInput}
                      onChange={(e) => setSoNumberInput(e.target.value)}
                      placeholder="Contoh: SO-TAM/XII/2026/001"
                      className="mt-1.5 w-full rounded-xl border border-blue-400 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="rounded-xl bg-[#0F172A] px-5 py-2.5 text-xs font-bold text-sky-300 hover:bg-blue-800 disabled:opacity-60"
                  >
                    Simpan No. SO
                  </button>
                </form>
              )}

              {/* Action Bar (Clean Single-Row Split: Secondary Left, Decision Right) */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={buildWhatsAppUrl(
                      selected.whatsapp_number,
                      `Yth. Bapak/Ibu ${selected.customer_name}, terima kasih telah mengajukan pemesanan bus pariwisata PO TAM (${selected.booking_number}). Kami sedang melakukan pengecekan ketersediaan armada dan jadwal perjalanan Anda. Tim kami akan segera menghubungi kembali.`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-500"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    WhatsApp
                  </a>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setEditMode(!editMode)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {editMode ? 'Batal Edit' : 'Edit Data'}
                    </button>
                  )}

                  {selected.validation_status !== 'DISETUJUI' && hasPerm('can_approve_booking') && (
                    <>
                      {selected.validation_status === 'BARU' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateValidationStatus('MENUNGGU_PEMERIKSAAN')}
                          disabled={actionBusy}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                        >
                          Periksa
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleUpdateValidationStatus('MINTA_PERUBAHAN_JADWAL')}
                        disabled={actionBusy}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 px-3 py-2 text-xs font-semibold text-purple-800 transition hover:bg-purple-100"
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        Ubah Jadwal
                      </button>
                    </>
                  )}
                </div>

                {selected.validation_status !== 'DISETUJUI' && hasPerm('can_approve_booking') && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRejectModal(true)}
                      disabled={actionBusy}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Tolak
                    </button>
                    <button
                      type="button"
                      onClick={() => openApproveModal()}
                      disabled={actionBusy}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-4 py-2 text-xs font-extrabold text-white shadow-md shadow-blue-600/20 transition hover:brightness-110"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      ACC / Setujui
                    </button>
                  </div>
                )}
              </div>

              {selected.rejection_reason && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                  <strong>Alasan Penolakan:</strong> {selected.rejection_reason}
                </div>
              )}

              {editMode ? (
                <form onSubmit={handleSaveEdit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-slate-700">Nama Penyewa</label>
                      <input
                        type="text"
                        required
                        value={editForm.full_name}
                        onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700">Nomor WhatsApp</label>
                      <input
                        type="text"
                        required
                        value={editForm.whatsapp_number}
                        onChange={(e) => setEditForm({ ...editForm, whatsapp_number: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700">Tanggal Mulai</label>
                      <input
                        type="date"
                        required
                        value={editForm.start_date}
                        onChange={(e) => setEditForm({ ...editForm, start_date: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700">
                        Tanggal Selesai (Total: {calculateTotalDays(editForm.start_date, editForm.end_date)} Hari)
                      </label>
                      <input
                        type="date"
                        required
                        value={editForm.end_date}
                        onChange={(e) => setEditForm({ ...editForm, end_date: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700">Titik Penjemputan</label>
                      <input
                        type="text"
                        required
                        value={editForm.pickup_point}
                        onChange={(e) => setEditForm({ ...editForm, pickup_point: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700">Tujuan</label>
                      <input
                        type="text"
                        required
                        value={editForm.destination}
                        onChange={(e) => setEditForm({ ...editForm, destination: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700">Kategori Bus</label>
                      <select
                        value={editForm.category_id}
                        onChange={(e) => setEditForm({ ...editForm, category_id: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      >
                        {catalog.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700">Jumlah Penumpang</label>
                      <input
                        type="number"
                        required
                        value={editForm.passenger_count}
                        onChange={(e) => setEditForm({ ...editForm, passenger_count: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-slate-700">Rute Perjalanan</label>
                      <input
                        type="text"
                        value={editForm.route}
                        onChange={(e) => setEditForm({ ...editForm, route: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditMode(false)}
                      className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="rounded-xl bg-[#0F172A] px-5 py-2 text-xs font-semibold text-white"
                    >
                      Simpan Perubahan
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs space-y-2">
                    <h4 className="font-bold text-blue-600 uppercase tracking-wider">Informasi Penyewa</h4>
                    <div><span className="text-slate-500">Nama:</span> <strong>{selected.customer_name}</strong></div>
                    <div><span className="text-slate-500">WhatsApp:</span> <strong>{selected.whatsapp_number}</strong></div>
                    <div><span className="text-slate-500">Alamat/Instansi:</span> {selected.address_or_institution || '-'}</div>
                    <div><span className="text-slate-500">Keperluan:</span> {selected.trip_purpose || '-'}</div>
                    <div><span className="text-slate-500">Catatan:</span> {selected.notes || '-'}</div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs space-y-2">
                    <h4 className="font-bold text-blue-600 uppercase tracking-wider">Informasi Perjalanan</h4>
                    <div>
                      <span className="text-slate-500">Tanggal:</span>{' '}
                      <strong>{formatDateID(selected.start_date)} s.d. {formatDateID(selected.end_date)} ({selected.total_days} Hari)</strong>
                    </div>
                    <div><span className="text-slate-500">Titik Jemput:</span> {selected.pickup_point}</div>
                    <div><span className="text-slate-500">Tujuan:</span> <strong>{selected.destination}</strong></div>
                    <div><span className="text-slate-500">Rute:</span> {selected.route || '-'}</div>
                    <div>
                      <span className="text-slate-500">Kategori & Pax:</span>{' '}
                      <strong>{selected.category_name}</strong> ({selected.passenger_count} orang)
                      {selected.passenger_count > selected.category_capacity && (
                        <span className="ml-2 inline-flex items-center gap-1 text-red-600 font-bold">
                          <AlertTriangle className="h-3.5 w-3.5" /> Melebihi kapasitas!
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Proofs Attached */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <h4 className="text-xs font-bold tracking-wider text-blue-600 uppercase">
                  Bukti Transfer Terlampir ({selected.proofs?.length || 0})
                </h4>
                {!selected.proofs?.length ? (
                  <p className="mt-2 text-xs text-slate-500">Belum ada bukti transfer yang diunggah.</p>
                ) : (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {selected.proofs.map((p) => (
                      <div key={p.id} className="flex gap-3 rounded-xl border border-slate-200/80 p-3">
                        <a href={p.file_path} target="_blank" rel="noreferrer" className="shrink-0">
                          <img src={p.file_path} alt="Bukti" className="h-20 w-20 rounded-lg object-cover border" />
                        </a>
                        <div className="text-xs space-y-1">
                          <ProofStatusBadge status={p.verification_status} />
                          <div className="font-bold text-slate-900">
                            {p.transfer_amount ? formatRupiah(p.transfer_amount) : 'Nominal belum diisi'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Sumber: {p.source} • {p.transfer_date ? formatDateID(p.transfer_date, true) : '-'}
                          </div>
                          {p.notes && <div className="text-[11px] text-slate-600">{p.notes}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ACC / Approve Modal (Fleet Selection + Initial SO + 3 Payment Settings) */}
      {approveModal && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleApproveSubmit}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-blue-200 bg-slate-50 shadow-2xl"
          >
            <div className="flex items-center justify-between bg-[#0F172A] px-6 py-4 text-white">
              <div>
                <div className="text-xs text-sky-300">Proses Validasi & Persetujuan (ACC)</div>
                <div className="text-base font-bold">
                  {selected.booking_number} — {selected.customer_name}
                </div>
              </div>
              <button type="button" onClick={() => setApproveModal(false)} className="text-sky-300">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-5 p-6 text-xs">
              {/* Nomor SO Manual */}
              <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4">
                <label className="block font-bold text-slate-900 uppercase tracking-wider">
                  Nomor SO (Manual — Marketing / Super Admin)
                </label>
                <input
                  type="text"
                  required
                  value={approveForm.so_number}
                  onChange={(e) => setApproveForm({ ...approveForm, so_number: e.target.value })}
                  placeholder="Contoh: SO-TAM/XII/2026/001"
                  className="mt-1.5 w-full rounded-xl border border-blue-400 bg-white px-3.5 py-2 text-sm font-bold text-slate-900"
                />
              </div>

              {/* Step 1: Select Available Fleet Unit (with optional catalog override if category is full) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-900 uppercase tracking-wider">
                    1. Pilih Unit Armada ({formatDateID(selected.start_date, true)} s.d. {formatDateID(selected.end_date, true)})
                  </label>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Kategori Katalog Penyewa <span className="font-normal text-slate-500">(Ubah jika armada pada kategori awal tidak tersedia)</span>
                  </label>
                  <select
                    value={approveForm.category_id}
                    onChange={(e) => handleApproveCategoryChange(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-blue-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900"
                  >
                    {catalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.id === selected.category_id ? '(Pilihan Awal Konsumen)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {availableUnits.length > 0 && availableUnits.every((u) => !u.available) && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[11px] font-semibold text-amber-900">
                    Semua unit pada kategori ini sedang terpakai/maintenance. Anda dapat mengganti <strong>Kategori Katalog Penyewa</strong> di atas untuk melihat unit kategori lain yang tersedia.
                  </div>
                )}

                {/* Multi-Bus Capacity Indicator */}
                {(() => {
                  const activeCat = catalog.find((c) => String(c.id) === String(approveForm.category_id));
                  const recBuses = activeCat?.seat_capacity
                    ? Math.max(1, Math.ceil(Number(selected.passenger_count || 1) / Number(activeCat.seat_capacity)))
                    : 1;
                  const totalSelectedRegularSeats = availableUnits
                    .filter((u) => approveForm.fleet_unit_ids.includes(u.id))
                    .reduce((sum, u) => sum + Number(u.seat_capacity || 0), 0);
                  const totalBackupSeats = approveForm.backup_units.reduce(
                    (sum, u) => sum + Number(u.seat_capacity || 0),
                    0
                  );
                  const totalSelectedUnits = approveForm.fleet_unit_ids.length + approveForm.backup_units.length;
                  const totalSelectedSeats = totalSelectedRegularSeats + totalBackupSeats;
                  const enough = totalSelectedSeats >= Number(selected.passenger_count || 0);
                  return (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-[11px] font-semibold ${
                        totalSelectedUnits === 0
                          ? 'border-blue-200 bg-blue-50 text-blue-900'
                          : enough
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                      }`}
                    >
                      <span>
                        Penumpang: <strong>{selected.passenger_count} org</strong> • Rekomendasi:{' '}
                        <strong>{recBuses} Bus</strong> (bisa centang lebih dari 1 unit atau tambah backup)
                      </span>
                      <span>
                        Dipilih: <strong>{totalSelectedUnits} Unit</strong> ({totalSelectedSeats} Seat)
                      </span>
                    </div>
                  );
                })()}

                <div className="mt-2.5 grid gap-2 max-h-56 overflow-y-auto pr-1">
                  {availableUnits.length === 0 ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800">
                      Tidak ada unit armada pada kategori ini.
                    </div>
                  ) : (
                    availableUnits.map((u) => {
                      const checked = approveForm.fleet_unit_ids.includes(u.id);
                      return (
                        <label
                          key={u.id}
                          className={`flex items-start gap-3 rounded-xl border p-3 transition ${
                            !u.available
                              ? 'cursor-not-allowed border-stone-200 bg-stone-100 opacity-60'
                              : checked
                              ? 'cursor-pointer border-blue-600 bg-blue-50/80 ring-2 ring-blue-500/25'
                              : 'cursor-pointer border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!u.available}
                            checked={checked}
                            onChange={() => toggleApproveUnit(u.id)}
                            className="mt-0.5 h-4 w-4 accent-blue-600"
                          />
                          <div className="flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                {u.unit_name} ({u.plate_number})
                              </span>
                              <span className="rounded-full bg-[#0F172A] px-2 py-0.5 text-[10px] font-bold text-sky-300">
                                {u.seat_capacity} Seat
                              </span>
                            </div>
                            <div className={`mt-1 text-[11px] ${u.available ? (u.has_turnaround_warning ? 'text-amber-700 font-semibold' : 'text-emerald-700') : 'text-red-600 font-semibold'}`}>
                              {u.reason}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                {/* Backup / Temporary Additional Units (NOT saved to Data Armada) */}
                <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-amber-950">
                        Unit Tambahan / Backup (Tidak Masuk Data Armada)
                      </div>
                      <div className="text-[10px] text-amber-800/90">
                        Gunakan jika memakai armada cadangan / rekanan sementara — tidak disimpan ke menu Data Armada.
                      </div>
                    </div>
                    {approveForm.backup_units.length > 0 && (
                      <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        {approveForm.backup_units.length} Unit Backup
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
                          addApproveBackupUnit();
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
                          addApproveBackupUnit();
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
                          addApproveBackupUnit();
                        }
                      }}
                      placeholder="Kursi"
                      className="sm:col-span-2 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={addApproveBackupUnit}
                      className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Backup
                    </button>
                  </div>

                  {approveForm.backup_units.length > 0 && (
                    <div className="space-y-1.5">
                      {approveForm.backup_units.map((bu) => (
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
                            onClick={() => removeApproveBackupUnit(bu.id)}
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

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="font-semibold text-slate-700">Nama Driver (Opsional)</label>
                    <input
                      type="text"
                      value={approveForm.driver_name}
                      onChange={(e) => setApproveForm({ ...approveForm, driver_name: e.target.value })}
                      placeholder="Contoh: Pak Hendra"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700">Nama Kru / Co-Driver (Opsional)</label>
                    <input
                      type="text"
                      value={approveForm.crew_name}
                      onChange={(e) => setApproveForm({ ...approveForm, crew_name: e.target.value })}
                      placeholder="Contoh: Mas Arif"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                    />
                  </div>
                </div>
              </div>

              {/* Step 2: Upload Initial SO */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <label className="font-bold text-slate-900 uppercase tracking-wider">
                  2. Upload Dokumen SO (Surat Order) — JPG, PNG, PDF
                </label>
                <p className="mt-1 text-[11px] text-slate-500">
                  SO diunggah di awal proses ACC dan dapat dilihat, diunduh, atau diganti di menu Data Penyewa.
                </p>
                <div className="mt-2.5 flex items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-blue-400 bg-slate-50 px-4 py-2 font-semibold text-slate-900 hover:bg-blue-50/80">
                    <Upload className="h-4 w-4 text-blue-600" />
                    {soFile ? soFile.name : 'Pilih File SO'}
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      onChange={(e) => setSoFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                  {soFile && (
                    <button type="button" onClick={() => setSoFile(null)} className="text-red-600 hover:underline">
                      Hapus
                    </button>
                  )}
                </div>
              </div>

              {/* Step 3: Rincian Harga Sewa (Keseluruhan & Per Hari) + Uang Tol */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5">
                <div className="font-bold text-slate-900 uppercase tracking-wider">
                  3. Rincian Biaya Sewa & Pengaturan Tol
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="font-semibold text-slate-700">
                      Harga Sewa Keseluruhan ({selected.total_days} Hari) (Rp) <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={approveForm.total_rental_price}
                      onChange={(e) => setApproveForm({ ...approveForm, total_rental_price: e.target.value })}
                      placeholder="Contoh: 45000000"
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700">
                      Rincian Harga per Hari (Rp)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={
                        approveForm.total_rental_price && selected.total_days > 0
                          ? Math.round(Number(approveForm.total_rental_price) / selected.total_days)
                          : ''
                      }
                      onChange={(e) => {
                        const perDay = Number(e.target.value || 0);
                        setApproveForm({
                          ...approveForm,
                          total_rental_price: perDay > 0 ? String(perDay * selected.total_days) : '',
                        });
                      }}
                      placeholder="Contoh: 4500000"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-blue-600"
                    />
                  </div>
                </div>

                {Number(approveForm.total_rental_price) > 0 && selected.total_days > 0 && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2.5 text-xs text-slate-900">
                    Rincian Sewa:{' '}
                    <strong>{formatRupiah(Number(approveForm.total_rental_price) / selected.total_days)} / hari</strong>
                    {' '}× <strong>{selected.total_days} hari</strong> ={' '}
                    <strong className="text-blue-600">{formatRupiah(approveForm.total_rental_price)}</strong>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3">
                    <div className="font-bold text-slate-900">Uang Tol</div>
                    <select
                      value={approveForm.uang_tol}
                      onChange={(e) => setApproveForm({ ...approveForm, uang_tol: e.target.value })}
                      className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
                    >
                      <option value="INCLUDE">INCLUDE</option>
                      <option value="TIDAK INCLUDE">TIDAK INCLUDE</option>
                    </select>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 flex flex-col justify-center">
                    <div className="font-bold text-amber-950">Konfirmasi Uang Panjar / DP</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-amber-900">
                      Verifikasi & konfirmasi nominal DP dilakukan di menu <strong>Bukti Transfer</strong>.
                      {selected.proofs?.length > 0 && (
                        <> ({selected.proofs.length} bukti transfer sudah diunggah konsumen.)</>
                      )}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setApproveModal(false)}
                  className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 font-semibold text-slate-900"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-6 py-2.5 font-extrabold text-white shadow hover:brightness-110 disabled:opacity-60"
                >
                  {actionBusy ? 'Memproses ACC...' : 'Setujui (ACC) & Kunci Jadwal Armada'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModal && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleRejectSubmit}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">Tolak Booking {selected.booking_number}</h3>
            <div>
              <label className="text-xs font-semibold text-slate-700">
                Alasan Penolakan <span className="text-red-600">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Masukkan alasan penolakan (misal: seluruh armada penuh pada tanggal tersebut)..."
                className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-xs focus:border-red-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
              >
                Konfirmasi Tolak
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
