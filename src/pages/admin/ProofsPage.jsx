import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  Eye,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateID, formatDateTimeID, formatRupiah } from '../../lib/format';
import { PaymentStatusBadge, ProofStatusBadge } from '../../components/Badges';

export default function ProofsPage() {
  const { hasPerm, canEdit } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [proofs, setProofs] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    bookingId: 'ALL',
    soNumber: 'ALL',
    search: '',
    status: 'ALL',
    paymentType: 'ALL',
    source: 'ALL',
  });

  // Upload manual modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    booking_id: '',
    payment_type: 'DP',
    transfer_amount: '',
    transfer_date: new Date().toISOString().slice(0, 10),
    sender_name: '',
    destination_account: 'BCA 1234567890 a.n. PT Tunas Antarnusa Muda',
    notes: '',
  });
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadPreview, setUploadPreview] = useState(null);

  // Fullscreen preview & verify modal
  const [previewProof, setPreviewProof] = useState(null);
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [verifyForm, setVerifyForm] = useState({
    status: 'DIVERIFIKASI',
    verified_amount: '',
    payment_type: 'DP',
    payment_date: new Date().toISOString().slice(0, 10),
    rejection_reason: '',
  });

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function loadData() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.bookingId !== 'ALL') qs.set('bookingId', filters.bookingId);
      if (filters.soNumber !== 'ALL') qs.set('soNumber', filters.soNumber);
      if (filters.paymentType !== 'ALL') qs.set('paymentType', filters.paymentType);
      if (filters.search) qs.set('search', filters.search);
      if (filters.status !== 'ALL') qs.set('status', filters.status);
      if (filters.source !== 'ALL') qs.set('source', filters.source);

      const [pList, bList] = await Promise.all([
        api.get(`/api/proofs?${qs.toString()}`),
        api.get('/api/bookings?includeApproved=1'),
      ]);
      setProofs(pList);
      setBookings(bList);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [filters.bookingId, filters.soNumber, filters.status, filters.paymentType, filters.source]);

  const soOptions = [...new Set(bookings.map((b) => b.so_number).filter(Boolean))];

  useEffect(() => {
    const uploadFor = searchParams.get('uploadFor');
    if (uploadFor && bookings.length > 0) {
      setUploadForm((prev) => ({ ...prev, booking_id: String(uploadFor) }));
      setUploadOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, bookings]);

  const selectedBookingForUpload = bookings.find((b) => String(b.id) === uploadForm.booking_id);

  async function handleManualUpload(e) {
    e.preventDefault();
    if (!uploadFile) {
      setFeedback({ type: 'error', text: 'File gambar bukti transfer wajib dipilih.' });
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(uploadForm).forEach(([k, v]) => fd.append(k, v));
      fd.append('proof_file', uploadFile);
      const res = await api.post('/api/proofs', fd, { isFormData: true });
      setFeedback({ type: 'success', text: res.message });
      setUploadOpen(false);
      setUploadFile(null);
      setUploadPreview(null);
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function openVerify(proof) {
    setVerifyTarget(proof);
    setVerifyForm({
      status: 'DIVERIFIKASI',
      verified_amount: proof.transfer_amount ? String(proof.transfer_amount) : '',
      payment_type: proof.payment_type || 'DP',
      payment_date: proof.transfer_date || new Date().toISOString().slice(0, 10),
      rejection_reason: '',
    });
  }

  async function handleVerifySubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post(`/api/proofs/${verifyTarget.id}/verify`, verifyForm);
      setFeedback({ type: 'success', text: res.message });
      setVerifyTarget(null);
      window.dispatchEvent(new Event('potam:refresh-badges'));
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleReplaceImage(proofId, file) {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('proof_file', file);
      const res = await api.put(`/api/proofs/${proofId}/replace`, fd, { isFormData: true });
      setFeedback({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">Bukti Transfer</h1>
          <p className="text-sm text-slate-500">
            Kelola seluruh bukti transfer dari konsumen maupun unggahan manual tim marketing, serta lakukan verifikasi pembayaran.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-4 py-2.5 text-xs font-extrabold text-white shadow hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            Upload Bukti Transfer (Marketing)
          </button>
        )}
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
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm space-y-3">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={filters.bookingId}
            onChange={(e) => setFilters({ ...filters, bookingId: e.target.value })}
            className="rounded-xl border border-blue-300 bg-blue-50/50 px-3 py-2 text-xs font-semibold text-slate-900"
          >
            <option value="ALL">Semua Booking</option>
            {bookings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.booking_number} — {b.customer_name}
              </option>
            ))}
          </select>

          <select
            value={filters.soNumber}
            onChange={(e) => setFilters({ ...filters, soNumber: e.target.value })}
            className="rounded-xl border border-blue-300 bg-blue-50/50 px-3 py-2 text-xs font-semibold text-slate-900"
          >
            <option value="ALL">Semua No. SO</option>
            {soOptions.map((so) => (
              <option key={so} value={so}>
                SO: {so}
              </option>
            ))}
          </select>

          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">Semua Verifikasi</option>
            <option value="MENUNGGU VERIFIKASI">MENUNGGU VERIFIKASI</option>
            <option value="DIVERIFIKASI">DIVERIFIKASI</option>
            <option value="DITOLAK">DITOLAK</option>
          </select>

          <select
            value={filters.paymentType}
            onChange={(e) => setFilters({ ...filters, paymentType: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">Semua Jenis Bayar</option>
            <option value="DP">DP / Panjar</option>
            <option value="PEMBAYARAN_BERIKUTNYA">Pembayaran Berikutnya</option>
            <option value="PELUNASAN">Pelunasan</option>
          </select>

          <select
            value={filters.source}
            onChange={(e) => setFilters({ ...filters, source: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">Semua Sumber</option>
            <option value="CONSUMER">Konsumen</option>
            <option value="MARKETING">Marketing</option>
          </select>

          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-blue-600" />
              <input
                type="text"
                placeholder="Nama / pengirim..."
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && loadData()}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-2 pl-8 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                setFilters({ bookingId: 'ALL', soNumber: 'ALL', search: '', status: 'ALL', paymentType: 'ALL', source: 'ALL' })
              }
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
              title="Reset semua filter"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Proofs Grid / Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-3.5 py-3">Bukti</th>
                <th className="px-3.5 py-3">No. SO & Penyewa</th>
                <th className="px-3.5 py-3">Sumber & Jenis</th>
                <th className="px-3.5 py-3 text-right">Nominal</th>
                <th className="px-3.5 py-3">Tgl Transfer & Pengirim</th>
                <th className="px-3.5 py-3">Verifikasi</th>
                <th className="px-3.5 py-3">Status Bayar</th>
                <th className="px-3.5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">Memuat bukti transfer...</td></tr>
              ) : proofs.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">Belum ada bukti transfer.</td></tr>
              ) : (
                proofs.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-3.5 py-3">
                      <button type="button" onClick={() => setPreviewProof(p)} className="group relative block">
                        <img
                          src={p.file_path}
                          alt="Bukti transfer"
                          className="h-14 w-14 rounded-lg object-cover border border-slate-200"
                        />
                      </button>
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="font-bold text-slate-900">{p.so_number || 'Belum diisi SO'}</div>
                      <div className="text-[10px] text-slate-400">{p.booking_number}</div>
                      <div className="text-[11px] font-semibold text-slate-600">{p.customer_name}</div>
                    </td>
                    <td className="px-3.5 py-3">
                      <span className="inline-block rounded bg-blue-50/80 px-2 py-0.5 text-[10px] font-bold text-slate-900">
                        {p.source === 'CONSUMER' ? 'Konsumen' : 'Marketing'}
                      </span>
                      <div className="mt-1 text-[11px] font-semibold">{p.payment_type.replace('_', ' ')}</div>
                    </td>
                    <td className="px-3.5 py-3 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                      {p.transfer_amount ? formatRupiah(p.transfer_amount) : <span className="text-slate-400 font-normal">Belum diisi</span>}
                    </td>
                    <td className="px-3.5 py-3">
                      <div>{p.transfer_date ? formatDateID(p.transfer_date, true) : '-'}</div>
                      <div className="text-[11px] text-slate-500">{p.sender_name || '-'}</div>
                    </td>
                    <td className="px-3.5 py-3">
                      <ProofStatusBadge status={p.verification_status} />
                      {p.verified_by_name && (
                        <div className="mt-1 text-[10px] text-slate-500">
                          oleh {p.verified_by_name} ({formatDateTimeID(p.verified_at)})
                        </div>
                      )}
                      {p.rejection_reason && (
                        <div className="mt-0.5 text-[10px] text-red-600">Alasan: {p.rejection_reason}</div>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      <PaymentStatusBadge status={p.payment_status} />
                    </td>
                    <td className="px-3.5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewProof(p)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-900 hover:bg-slate-50"
                          title="Lihat ukuran penuh"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={p.file_path}
                          download={p.file_name}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-900 hover:bg-slate-50"
                          title="Unduh bukti"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                        {canEdit && (
                          <label
                            className="cursor-pointer rounded-lg border border-slate-200 bg-white p-1.5 text-slate-900 hover:bg-slate-50"
                            title="Ganti gambar"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <input
                              type="file"
                              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                              onChange={(e) => handleReplaceImage(p.id, e.target.files?.[0])}
                              className="hidden"
                            />
                          </label>
                        )}
                        {p.verification_status !== 'DIVERIFIKASI' && hasPerm('can_verify_payment') && (
                          <button
                            type="button"
                            onClick={() => openVerify(p)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-blue-800"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Verifikasi
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Marketing Manual Upload Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleManualUpload}
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-blue-200 bg-slate-50 shadow-2xl"
          >
            <div className="flex items-center justify-between bg-[#0F172A] px-6 py-4 text-white">
              <h3 className="text-base font-bold">Upload Bukti Transfer (Marketing)</h3>
              <button type="button" onClick={() => setUploadOpen(false)} className="text-sky-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3.5 p-6 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Nomor SO / Booking *</label>
                <select
                  required
                  value={uploadForm.booking_id}
                  onChange={(e) => setUploadForm({ ...uploadForm, booking_id: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                >
                  <option value="">-- Pilih Nomor SO / Penyewa --</option>
                  {bookings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.so_number || 'Belum ada SO'} — {b.customer_name} ({b.destination})
                    </option>
                  ))}
                </select>
              </div>
              {selectedBookingForUpload && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2 text-slate-900">
                  Nama Penyewa: <strong>{selectedBookingForUpload.customer_name}</strong> ({selectedBookingForUpload.whatsapp_number})
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-semibold text-slate-700">Jenis Pembayaran *</label>
                  <select
                    value={uploadForm.payment_type}
                    onChange={(e) => setUploadForm({ ...uploadForm, payment_type: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="DP">DP</option>
                    <option value="PEMBAYARAN_BERIKUTNYA">Pembayaran Berikutnya</option>
                    <option value="PELUNASAN">Pelunasan</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Nominal Transfer (Rp) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={uploadForm.transfer_amount}
                    onChange={(e) => setUploadForm({ ...uploadForm, transfer_amount: e.target.value })}
                    placeholder="Contoh: 2000000"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Tanggal Transfer *</label>
                  <input
                    type="date"
                    required
                    value={uploadForm.transfer_date}
                    onChange={(e) => setUploadForm({ ...uploadForm, transfer_date: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Nama Pengirim</label>
                  <input
                    type="text"
                    value={uploadForm.sender_name}
                    onChange={(e) => setUploadForm({ ...uploadForm, sender_name: e.target.value })}
                    placeholder="Nama rekening pengirim"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">Rekening Tujuan</label>
                  <input
                    type="text"
                    value={uploadForm.destination_account}
                    onChange={(e) => setUploadForm({ ...uploadForm, destination_account: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">Upload Gambar Bukti Transfer (JPG/PNG) *</label>
                  <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-blue-400 bg-white px-4 py-3">
                    <Upload className="h-4 w-4 text-blue-600" />
                    <span>{uploadFile ? uploadFile.name : 'Pilih file gambar bukti transfer'}</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          setUploadFile(f);
                          setUploadPreview(URL.createObjectURL(f));
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                  {uploadPreview && (
                    <img src={uploadPreview} alt="Preview" className="mt-2 h-32 rounded-xl border object-contain bg-white p-1" />
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">Catatan Marketing</label>
                  <input
                    type="text"
                    value={uploadForm.notes}
                    onChange={(e) => setUploadForm({ ...uploadForm, notes: e.target.value })}
                    placeholder="Diterima via WhatsApp dari konsumen"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setUploadOpen(false)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold">
                  Batal
                </button>
                <button type="submit" disabled={busy} className="rounded-xl bg-[#0F172A] px-5 py-2 font-bold text-white">
                  {busy ? 'Mengunggah...' : 'Simpan Bukti Transfer'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Fullsize Image Preview Modal */}
      {previewProof && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewProof(null)}
        >
          <div className="max-w-3xl rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between text-xs">
              <div>
                <strong>{previewProof.booking_number}</strong> — {previewProof.customer_name}
              </div>
              <button type="button" onClick={() => setPreviewProof(null)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <img src={previewProof.file_path} alt="Bukti Transfer" className="max-h-[75vh] w-auto mx-auto rounded-lg" />
          </div>
        </div>
      )}

      {/* Verify / Reject Modal */}
      {verifyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleVerifySubmit}
            className="w-full max-w-lg rounded-3xl border border-blue-200 bg-slate-50 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#0F172A] px-6 py-4 text-white">
              <div>
                <div className="text-xs text-sky-300">Verifikasi Bukti Transfer</div>
                <div className="text-base font-bold">{verifyTarget.booking_number} — {verifyTarget.customer_name}</div>
              </div>
              <button type="button" onClick={() => setVerifyTarget(null)} className="text-sky-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-6 text-xs">
              <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-2">
                <img src={verifyTarget.file_path} alt="Bukti" className="max-h-48 rounded-lg object-contain" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setVerifyForm({ ...verifyForm, status: 'DIVERIFIKASI' })}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 font-bold ${
                    verifyForm.status === 'DIVERIFIKASI'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-white text-slate-900'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" /> DIVERIFIKASI (Sah)
                </button>
                <button
                  type="button"
                  onClick={() => setVerifyForm({ ...verifyForm, status: 'DITOLAK' })}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 font-bold ${
                    verifyForm.status === 'DITOLAK'
                      ? 'border-red-600 bg-red-600 text-white'
                      : 'border-slate-200 bg-white text-slate-900'
                  }`}
                >
                  <XCircle className="h-4 w-4" /> DITOLAK
                </button>
              </div>

              {verifyForm.status === 'DIVERIFIKASI' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="font-semibold text-slate-700">Nominal Terverifikasi (Rp) *</label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={verifyForm.verified_amount}
                      onChange={(e) => setVerifyForm({ ...verifyForm, verified_amount: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700">Jenis Pembayaran</label>
                    <select
                      value={verifyForm.payment_type}
                      onChange={(e) => setVerifyForm({ ...verifyForm, payment_type: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                    >
                      <option value="DP">DP</option>
                      <option value="PEMBAYARAN_BERIKUTNYA">Pembayaran Berikutnya</option>
                      <option value="PELUNASAN">Pelunasan</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="font-semibold text-slate-700">Tanggal Pembayaran *</label>
                    <input
                      type="date"
                      required
                      value={verifyForm.payment_date}
                      onChange={(e) => setVerifyForm({ ...verifyForm, payment_date: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="font-semibold text-slate-700">Alasan Penolakan Bukti Transfer *</label>
                  <textarea
                    required
                    rows={3}
                    value={verifyForm.rejection_reason}
                    onChange={(e) => setVerifyForm({ ...verifyForm, rejection_reason: e.target.value })}
                    placeholder="Contoh: Dana belum masuk mutasi rekening / gambar tidak terbaca..."
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setVerifyTarget(null)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold">
                  Batal
                </button>
                <button type="submit" disabled={busy} className="rounded-xl bg-[#0F172A] px-5 py-2 font-bold text-white">
                  {busy ? 'Memproses...' : 'Simpan Verifikasi'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
