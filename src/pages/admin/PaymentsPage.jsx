import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CreditCard, Download, Eye, FileCheck2, Search, Settings2, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateID, formatRupiah } from '../../lib/format';
import { PaymentStatusBadge } from '../../components/Badges';

export default function PaymentsPage() {
  const { hasPerm, canEdit } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [allSoOptions, setAllSoOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [soFilter, setSoFilter] = useState('ALL');
  const [uangTolFilter, setUangTolFilter] = useState('ALL');
  const [paymentStatus, setPaymentStatus] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const [previewProof, setPreviewProof] = useState(null);

  const [settingsForm, setSettingsForm] = useState({
    total_rental_price: '',
    harga_sewa_bus: 'INCLUDE',
    uang_panjar_dp: 'INCLUDE',
    uang_tol: 'TIDAK INCLUDE',
  });

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function loadPayments() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (soFilter && soFilter !== 'ALL') qs.set('soNumber', soFilter);
      if (uangTolFilter !== 'ALL') qs.set('uangTol', uangTolFilter);
      if (search) qs.set('search', search);
      if (paymentStatus !== 'ALL') qs.set('paymentStatus', paymentStatus);
      const data = await api.get(`/api/payments?${qs.toString()}`);
      setRows(data);
      if (soFilter === 'ALL' && !search && uangTolFilter === 'ALL' && paymentStatus === 'ALL') {
        setAllSoOptions([...new Set(data.map((r) => r.so_number).filter(Boolean))]);
      }
      if (selected) {
        const refreshed = data.find((r) => r.id === selected.id);
        if (refreshed) setSelected(refreshed);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPayments();
  }, [soFilter, uangTolFilter, paymentStatus]);

  function openManage(row) {
    setSelected(row);
    setSettingsForm({
      total_rental_price: String(row.total_rental_price || 0),
      harga_sewa_bus: row.harga_sewa_bus || 'INCLUDE',
      uang_panjar_dp: row.uang_panjar_dp || 'INCLUDE',
      uang_tol: row.uang_tol || 'TIDAK INCLUDE',
    });
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.put(`/api/payments/${selected.id}/settings`, settingsForm);
      setFeedback({ type: 'success', text: res.message });
      await loadPayments();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePayment(paymentId) {
    if (!window.confirm('Hapus catatan pembayaran ini? Status pembayaran akan dihitung ulang otomatis.')) return;
    setBusy(true);
    try {
      const res = await api.delete(`/api/payments/entry/${paymentId}`);
      setFeedback({ type: 'success', text: res.message });
      await loadPayments();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">Manage Pembayaran</h1>
        <p className="text-sm text-slate-500">
          Fokus pengaturan harga sewa (keseluruhan & per hari), pengaturan Uang Tol, serta pemantauan sisa tagihan. Seluruh input pembayaran wajib menyertai bukti dan diverifikasi di menu <strong>Bukti Transfer</strong>.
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
            <option key={so} value={so}>SO: {so}</option>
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

        <select
          value={uangTolFilter}
          onChange={(e) => setUangTolFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="ALL">Semua Uang Tol</option>
          <option value="INCLUDE">Tol INCLUDE</option>
          <option value="TIDAK INCLUDE">Tol TIDAK INCLUDE</option>
        </select>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-blue-600" />
          <input
            type="text"
            placeholder="Cari nama penyewa atau WhatsApp..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadPayments()}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs"
          />
        </div>

        <button
          type="button"
          onClick={loadPayments}
          className="rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
        >
          Cari
        </button>
        <button
          type="button"
          onClick={() => {
            setSoFilter('ALL');
            setUangTolFilter('ALL');
            setPaymentStatus('ALL');
            setSearch('');
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
        >
          Reset
        </button>
      </div>

      {/* Payments Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-3.5 py-3">No. SO</th>
                <th className="px-3.5 py-3">Penyewa</th>
                <th className="px-3.5 py-3">Armada</th>
                <th className="px-3.5 py-3">Uang Tol</th>
                <th className="px-3.5 py-3 text-right">Harga Sewa & Per Hari</th>
                <th className="px-3.5 py-3 text-right">Total DP</th>
                <th className="px-3.5 py-3 text-right">Total Bayar</th>
                <th className="px-3.5 py-3 text-right">Sisa Bayar</th>
                <th className="px-3.5 py-3">Status</th>
                <th className="px-3.5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">Memuat data pembayaran...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">Belum ada data penyewa untuk dikelola pembayarannya.</td></tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{r.so_number || '-'}</div>
                      <div className="text-[10px] text-slate-400">{r.booking_number}</div>
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="font-semibold">{r.customer_name}</div>
                      <div className="text-[11px] text-slate-500">{r.destination} ({r.total_days} hari)</div>
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <div className="font-bold">{r.unit_name || r.unit_code || '-'}</div>
                      <div className="text-[10px] text-slate-500">{r.category_name}</div>
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                          r.uang_tol === 'INCLUDE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-stone-100 text-stone-700 border-stone-200'
                        }`}
                      >
                        Tol: {r.uang_tol}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums whitespace-nowrap">
                      <div className="font-bold text-slate-900">{formatRupiah(r.total_rental_price)}</div>
                      {r.total_days > 0 && r.total_rental_price > 0 && (
                        <div className="text-[10px] text-slate-500">
                          {formatRupiah(r.total_rental_price / r.total_days)}/hari ({r.total_days} hr)
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-right text-amber-800 font-semibold tabular-nums whitespace-nowrap">{formatRupiah(r.total_dp)}</td>
                    <td className="px-3.5 py-3 text-right text-emerald-700 font-bold tabular-nums whitespace-nowrap">{formatRupiah(r.total_paid)}</td>
                    <td className="px-3.5 py-3 text-right text-red-700 font-bold tabular-nums whitespace-nowrap">{formatRupiah(r.remaining_amount)}</td>
                    <td className="px-3.5 py-3"><PaymentStatusBadge status={r.payment_status} /></td>
                    <td className="px-3.5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openManage(r)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Kelola
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Executive Centered Modal: Manage Payment */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setSelected(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-slate-50 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-[#0B1120] via-[#0F172A] to-blue-950 px-6 py-5 text-white">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-blue-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-300 ring-1 ring-sky-400/30">
                      NO. SO: {selected.so_number || '-'}
                    </span>
                    <span className="text-[11px] text-slate-400">{selected.booking_number}</span>
                    <PaymentStatusBadge status={selected.payment_status} />
                  </div>
                  <h2 className="mt-1.5 text-xl font-extrabold tracking-tight text-white">
                    {selected.customer_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-300">
                    {selected.destination} • {selected.total_days} Hari Operasional • {selected.category_name}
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

            <div className="flex-1 overflow-y-auto space-y-5 p-6 text-xs">
              {/* Summary Strip */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] text-slate-500">Total Harga Sewa Bus</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">{formatRupiah(selected.total_rental_price)}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                  <div className="text-[11px] text-emerald-800">Total Pembayaran Terverifikasi</div>
                  <div className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">{formatRupiah(selected.total_paid)}</div>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50 p-3.5">
                  <div className="text-[11px] text-red-800">Sisa Pembayaran</div>
                  <div className="mt-1 text-lg font-extrabold text-red-700 tabular-nums">{formatRupiah(selected.remaining_amount)}</div>
                </div>
              </div>

              {/* 1. Rincian Harga Sewa & Uang Tol */}
              <form onSubmit={handleSaveSettings} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center gap-2 font-bold text-blue-600 uppercase tracking-wider">
                  <Settings2 className="h-4 w-4" />
                  1. Rincian Harga Sewa ({selected.total_days} Hari) & Pengaturan Uang Tol
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="font-semibold text-slate-700">
                      Harga Sewa Keseluruhan ({selected.total_days} Hari) (Rp)
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={settingsForm.total_rental_price}
                      onChange={(e) => setSettingsForm({ ...settingsForm, total_rental_price: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-bold"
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
                        settingsForm.total_rental_price && selected.total_days > 0
                          ? Math.round(Number(settingsForm.total_rental_price) / selected.total_days)
                          : ''
                      }
                      onChange={(e) => {
                        const perDay = Number(e.target.value || 0);
                        setSettingsForm({
                          ...settingsForm,
                          total_rental_price: perDay > 0 ? String(perDay * selected.total_days) : '0',
                        });
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-bold text-blue-600"
                    />
                  </div>
                </div>

                {Number(settingsForm.total_rental_price) > 0 && selected.total_days > 0 && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2 text-xs text-slate-900">
                    Rincian:{' '}
                    <strong>{formatRupiah(Number(settingsForm.total_rental_price) / selected.total_days)} / hari</strong>
                    {' '}× <strong>{selected.total_days} hari</strong> ={' '}
                    <strong className="text-blue-600">{formatRupiah(settingsForm.total_rental_price)}</strong>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3">
                    <div className="font-bold text-slate-900">UANG TOL</div>
                    <div className="mt-2 flex gap-2">
                      {['INCLUDE', 'TIDAK INCLUDE'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setSettingsForm({ ...settingsForm, uang_tol: opt })}
                          className={`flex-1 rounded-lg px-2 py-1.5 text-[10px] font-bold border transition ${
                            settingsForm.uang_tol === opt
                              ? 'bg-[#0F172A] text-sky-300 border-[#2A1A12]'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50/80'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 flex flex-col justify-center">
                    <div className="font-bold text-amber-950">Uang Panjar / DP</div>
                    <p className="mt-1 text-[11px] text-amber-900">
                      Konfirmasi DP dilakukan di menu <strong>Bukti Transfer</strong> agar terverifikasi otomatis.
                    </p>
                  </div>
                </div>

                {canEdit && (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#0F172A] px-4 py-2 font-semibold text-white hover:bg-blue-800"
                    >
                      Simpan Pengaturan Biaya
                    </button>
                  </div>
                )}
              </form>

              {/* 2. Arahkan Input Pembayaran ke Menu Bukti Transfer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F172A] text-sky-300">
                    <FileCheck2 className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-bold text-slate-900">Input & Verifikasi Pembayaran (Wajib Bukti Transfer)</div>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Pencatatan DP, pembayaran bertahap, maupun pelunasan dilakukan melalui menu <strong>Bukti Transfer</strong> dengan melampirkan bukti transfer agar terverifikasi otomatis.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/admin/proofs?uploadFor=${selected.id}`)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-sky-300 hover:bg-blue-800"
                >
                  Buka Menu Bukti Transfer
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* 3. Histori Pembayaran */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <h4 className="font-bold text-blue-600 uppercase tracking-wider">
                  2. Histori Pembayaran Terverifikasi ({selected.payments?.length || 0})
                </h4>
                {!selected.payments?.length ? (
                  <p className="mt-2 text-slate-500">Belum ada pembayaran yang tercatat.</p>
                ) : (
                  <div className="mt-2.5 divide-y divide-slate-100">
                    {selected.payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-bold text-slate-900">
                            {p.payment_type.replace('_', ' ')} — {formatDateID(p.payment_date)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Dicatat oleh {p.recorded_by_name || 'Admin'}
                            {p.notes ? ` • ${p.notes}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          {p.proof_file_path && (
                            <button
                              type="button"
                              onClick={() => setPreviewProof(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-400 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-900 hover:bg-blue-50/80"
                            >
                              <Eye className="h-3.5 w-3.5 text-blue-600" />
                              Lihat Bukti
                            </button>
                          )}
                          <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                            {formatRupiah(p.amount)}
                          </span>
                          {hasPerm('can_verify_payment') && (
                            <button
                              type="button"
                              onClick={() => handleDeletePayment(p.id)}
                              className="rounded-lg p-1 text-red-600 hover:bg-red-50"
                              title="Hapus transaksi"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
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
      {/* Preview Bukti Transfer Modal */}
      {previewProof && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPreviewProof(null)}
        >
          <div className="w-full max-w-2xl rounded-2xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between text-xs">
              <div>
                <strong className="text-slate-900">
                  Bukti Transfer — {previewProof.payment_type.replace('_', ' ')} ({formatRupiah(previewProof.amount)})
                </strong>
                <div className="text-[11px] text-slate-500">{formatDateID(previewProof.payment_date)}</div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewProof.proof_file_path}
                  download={previewProof.proof_file_name || 'bukti-transfer.jpg'}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-900 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Unduh
                </a>
                <button type="button" onClick={() => setPreviewProof(null)} className="rounded-lg p-1 hover:bg-stone-100">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <img
              src={previewProof.proof_file_path}
              alt="Bukti Transfer"
              className="mx-auto max-h-[72vh] w-auto rounded-xl border border-slate-200/80"
            />
          </div>
        </div>
      )}
    </div>
  );
}
