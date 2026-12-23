import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ChevronDown, Download, Eye, FileSpreadsheet, FileText, Printer, Search, X } from 'lucide-react';
import { api } from '../../lib/api';
import { formatRupiah } from '../../lib/format';
import { PaymentStatusBadge } from '../../components/Badges';

export default function ReportsPage() {
  const [report, setReport] = useState({ rows: [], summary: {} });
  const [allSoOptions, setAllSoOptions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [previewFormat, setPreviewFormat] = useState(null); // 'pdf' | 'excel' | null

  const [filters, setFilters] = useState({
    period: 'all',
    startDate: '',
    endDate: '',
    soNumber: 'ALL',
    customerName: '',
    fleetUnitId: 'ALL',
    categoryId: 'ALL',
    paymentStatus: 'ALL',
  });

  async function loadReports() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('period', filters.period);
      if (filters.startDate) qs.set('startDate', filters.startDate);
      if (filters.endDate) qs.set('endDate', filters.endDate);
      if (filters.soNumber && filters.soNumber !== 'ALL') qs.set('soNumber', filters.soNumber);
      if (filters.customerName) qs.set('customerName', filters.customerName);
      if (filters.fleetUnitId !== 'ALL') qs.set('fleetUnitId', filters.fleetUnitId);
      if (filters.categoryId !== 'ALL') qs.set('categoryId', filters.categoryId);
      if (filters.paymentStatus !== 'ALL') qs.set('paymentStatus', filters.paymentStatus);

      const [repData, catData, unitData] = await Promise.all([
        api.get(`/api/reports?${qs.toString()}`),
        api.get('/api/catalog'),
        api.get('/api/fleet'),
      ]);
      setReport(repData);
      setCategories(catData);
      setUnits(unitData);
      if (filters.soNumber === 'ALL' && !filters.customerName && filters.period === 'all') {
        setAllSoOptions([...new Set((repData.rows || []).map((r) => r.so_number).filter(Boolean))]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReports();
  }, [filters.period, filters.soNumber, filters.fleetUnitId, filters.categoryId, filters.paymentStatus, filters.startDate, filters.endDate]);

  function exportExcel() {
    const data = report.rows.map((r) => ({
      'Nomor SO': r.so_number || r.booking_number,
      'Nama Penyewa': r.customer_name,
      'Nomor HP': r.whatsapp_number,
      'Kategori Bus': r.category_name,
      'Unit Armada': r.unit_name || '-',
      'Tujuan Perjalanan': r.destination,
      'Total Hari Operasional': r.total_days,
      'Total Biaya Sewa': r.total_rental_price,
      'Total DP': r.total_dp,
      'Total Pembayaran': r.total_paid,
      'Sisa Pembayaran': r.remaining_amount,
      'Status Pembayaran': r.payment_status,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan PO TAM');
    XLSX.writeFile(wb, `Laporan-PO-TAM-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function exportPDF() {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(14);
    doc.text('LAPORAN OPERASIONAL & KEUANGAN PENYEWAAN BUS PARIWISATA', 14, 15);
    doc.setFontSize(10);
    doc.text('PT Tunas Antarnusa Muda (PO TAM)', 14, 21);

    const s = report.summary || {};
    doc.setFontSize(9);
    doc.text(
      `Total Penyewaan: ${s.total_rentals || 0} | Total Hari Operasional: ${s.total_operational_days || 0} Hari | Total Pendapatan: ${formatRupiah(s.total_revenue)} | Total Pembayaran: ${formatRupiah(s.total_paid)} | Sisa Tagihan: ${formatRupiah(s.total_remaining)}`,
      14,
      28
    );

    autoTable(doc, {
      startY: 33,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 23, 42] },
      head: [[
        'No. SO', 'Nama Penyewa', 'No. HP', 'Kategori Bus', 'Unit Armada',
        'Tujuan', 'Hari Ops', 'Biaya Sewa', 'Total DP', 'Total Bayar', 'Sisa', 'Status'
      ]],
      body: report.rows.map((r) => [
        r.so_number || r.booking_number,
        r.customer_name,
        r.whatsapp_number,
        r.category_name,
        r.unit_name || '-',
        r.destination,
        `${r.total_days} Hari`,
        formatRupiah(r.total_rental_price),
        formatRupiah(r.total_dp),
        formatRupiah(r.total_paid),
        formatRupiah(r.remaining_amount),
        r.payment_status,
      ]),
    });

    doc.save(`Laporan-PO-TAM-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  const s = report.summary || {};

  return (
    <div className="space-y-4">
      {/* Print-only Official Letterhead (Clean Single-Line Title) */}
      <div className="hidden print:flex items-center justify-between gap-4 border-b-2 border-slate-900 pb-2.5 mb-2">
        <div className="flex items-center gap-3 min-w-0">
          <img src="/images/logo-tam.png" alt="PO TAM" className="h-9 w-9 shrink-0 object-contain" />
          <div className="min-w-0">
            <div className="text-[13px] font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
              LAPORAN OPERASIONAL & KEUANGAN PENYEWAAN BUS PARIWISATA
            </div>
            <div className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
              PT Tunas Antarnusa Muda (PO TAM)
            </div>
          </div>
        </div>
        <div className="shrink-0 text-right text-[10px] font-semibold text-slate-600 whitespace-nowrap">
          Dicetak: {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">
            Laporan Operasional & Keuangan
          </h1>
          <p className="text-sm text-slate-500">
            Rekapitulasi penyewaan bus, total hari operasional armada, pendapatan, DP, dan sisa tagihan.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {/* Unified Export Dropdown (PDF / Excel with Preview) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen(!exportMenuOpen)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-110"
            >
              <Download className="h-4 w-4" />
              Export Laporan
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {exportMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setExportMenuOpen(false)} />
                <div className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      setPreviewFormat('pdf');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-slate-800 transition hover:bg-rose-50 hover:text-rose-700"
                  >
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div>
                      <div>Export PDF (.pdf)</div>
                      <div className="text-[10px] font-normal text-slate-400">Preview dokumen lalu unduh</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      setPreviewFormat('excel');
                    }}
                    className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-slate-800 transition hover:bg-emerald-50 hover:text-emerald-700"
                  >
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                      <FileSpreadsheet className="h-4 w-4" />
                    </div>
                    <div>
                      <div>Export Excel (.xlsx)</div>
                      <div className="text-[10px] font-normal text-slate-400">Preview tabel lalu unduh</div>
                    </div>
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
          >
            <Printer className="h-4 w-4" /> Cetak Laporan
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'Semua Periode' },
            { id: 'daily', label: 'Harian' },
            { id: 'weekly', label: 'Mingguan' },
            { id: 'monthly', label: 'Bulanan' },
            { id: 'yearly', label: 'Tahunan' },
            { id: 'custom', label: 'Rentang Tanggal' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setFilters({ ...filters, period: p.id })}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                filters.period === p.id
                  ? 'bg-[#0F172A] text-sky-300'
                  : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-blue-50/80'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {filters.period === 'custom' && (
            <>
              <input
                type="date"
                value={filters.startDate}
                onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
              <input
                type="date"
                value={filters.endDate}
                onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
            </>
          )}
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
            <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-blue-600" />
            <input
              type="text"
              placeholder="Nama penyewa..."
              value={filters.customerName}
              onChange={(e) => setFilters({ ...filters, customerName: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && loadReports()}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs"
            />
          </div>
          <select
            value={filters.categoryId}
            onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          >
            <option value="ALL">Semua Kategori Bus</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={filters.fleetUnitId}
            onChange={(e) => setFilters({ ...filters, fleetUnitId: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          >
            <option value="ALL">Semua Unit Armada</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.unit_name} ({u.plate_number})</option>
            ))}
          </select>
          <select
            value={filters.paymentStatus}
            onChange={(e) => setFilters({ ...filters, paymentStatus: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          >
            <option value="ALL">Semua Status Bayar</option>
            <option value="BELUM PANJAR">BELUM PANJAR</option>
            <option value="SUDAH PANJAR">SUDAH PANJAR</option>
            <option value="LUNAS">LUNAS</option>
            <option value="PEMBATALAN">PEMBATALAN</option>
          </select>
        </div>
      </div>

      {/* Compact Print-Friendly Summary Bar (replaces 8 bulky cards) */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs print:rounded-lg print:shadow-none">
        <div className="grid grid-cols-2 divide-y sm:grid-cols-3 lg:grid-cols-6 print:grid-cols-6 lg:divide-y-0 print:divide-y-0 lg:divide-x print:divide-x divide-slate-100">
          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Penyewaan</div>
            <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">{s.total_rentals || 0}</div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Hari Operasional</div>
            <div className="mt-0.5 text-base font-extrabold text-blue-700 tabular-nums">{s.total_operational_days || 0} Hari</div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Total Pendapatan</div>
            <div className="mt-0.5 text-sm font-extrabold text-slate-900 tabular-nums">{formatRupiah(s.total_revenue)}</div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Total DP</div>
            <div className="mt-0.5 text-sm font-extrabold text-amber-700 tabular-nums">{formatRupiah(s.total_dp)}</div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Pembayaran Masuk</div>
            <div className="mt-0.5 text-sm font-extrabold text-emerald-700 tabular-nums">{formatRupiah(s.total_paid)}</div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Sisa Tagihan</div>
            <div className="mt-0.5 text-sm font-extrabold text-rose-700 tabular-nums">{formatRupiah(s.total_remaining)}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Armada Terbanyak: <strong className="text-slate-900">{s.most_used_unit || '-'}</strong>
            </span>
            {Number(s.total_cancelled || 0) > 0 && (
              <span className="text-rose-700">
                Pembatalan: <strong>{s.total_cancelled}</strong>
              </span>
            )}
          </div>
          <span>
            Kategori Terlaris: <strong className="text-slate-900">{s.most_rented_category || '-'}</strong>
          </span>
        </div>
      </div>

      {/* Report Table (Main operational column: Total Hari Operasional) */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm print:overflow-visible print:rounded-lg print:shadow-none">
        <div className="print-table-wrap overflow-x-auto">
          <table className="print-report-table w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-3.5 py-3">No. SO</th>
                <th className="px-3.5 py-3">Nama Penyewa</th>
                <th className="px-3.5 py-3">No. HP</th>
                <th className="px-3.5 py-3">Kategori Bus</th>
                <th className="px-3.5 py-3">Unit Armada</th>
                <th className="px-3.5 py-3">Tujuan Perjalanan</th>
                <th className="px-3.5 py-3 text-center">Total Hari Operasional</th>
                <th className="px-3.5 py-3 text-right">Total Biaya Sewa</th>
                <th className="px-3.5 py-3 text-right">Total DP</th>
                <th className="px-3.5 py-3 text-right">Total Pembayaran</th>
                <th className="px-3.5 py-3 text-right">Sisa Pembayaran</th>
                <th className="px-3.5 py-3">Status Pembayaran</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={12} className="px-4 py-10 text-center text-slate-500">Memuat laporan...</td></tr>
              ) : report.rows.length === 0 ? (
                <tr><td colSpan={12} className="px-4 py-10 text-center text-slate-500">Tidak ada data penyewaan pada periode/filter ini.</td></tr>
              ) : (
                report.rows.map((r) => {
                  const isCancelled = r.is_cancelled || r.payment_status === 'PEMBATALAN';
                  return (
                  <tr key={r.id} className={isCancelled ? 'bg-rose-50/45 hover:bg-rose-50/80' : 'hover:bg-slate-50'}>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{r.so_number || '-'}</div>
                      <div className="text-[10px] text-slate-400">{r.booking_number}</div>
                    </td>
                    <td className="px-3.5 py-3 font-semibold whitespace-nowrap">{r.customer_name}</td>
                    <td className="px-3.5 py-3 whitespace-nowrap">{r.whatsapp_number}</td>
                    <td className="px-3.5 py-3 whitespace-nowrap">{r.category_name}</td>
                    <td className="px-3.5 py-3">
                      <div className="font-bold text-slate-900">
                        {r.unit_name || '-'}
                        {Number(r.assigned_unit_count || 0) > 1 && (
                          <span className="no-print ml-1.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                            {r.assigned_unit_count} Bus
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-3">{r.destination}</td>
                    <td className={`px-3.5 py-3 text-center font-extrabold whitespace-nowrap ${isCancelled ? 'text-slate-400 line-through' : 'text-blue-600'}`}>
                      {r.total_days} Hari
                    </td>
                    <td className={`px-3.5 py-3 text-right font-semibold tabular-nums whitespace-nowrap ${isCancelled ? 'text-slate-400 line-through' : ''}`}>{formatRupiah(r.total_rental_price)}</td>
                    <td className="px-3.5 py-3 text-right text-amber-800 tabular-nums whitespace-nowrap">{formatRupiah(r.total_dp)}</td>
                    <td className="px-3.5 py-3 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">{formatRupiah(r.total_paid)}</td>
                    <td className={`px-3.5 py-3 text-right font-bold tabular-nums whitespace-nowrap ${isCancelled ? 'text-slate-400' : 'text-red-700'}`}>{formatRupiah(r.remaining_amount)}</td>
                    <td className="px-3.5 py-3">
                      <PaymentStatusBadge status={r.payment_status} />
                      {isCancelled && r.cancellation_reason && (
                        <div className="mt-1 max-w-[160px] text-[10px] text-rose-700 leading-tight">
                          {r.cancellation_reason}
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Modal Sebelum Download (PDF / Excel) */}
      {previewFormat && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          onClick={() => setPreviewFormat(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Preview Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#0F172A] px-6 py-4 text-white">
              <div className="flex items-center gap-3">
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${previewFormat === 'pdf' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                  <Eye className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-sky-300">
                    Preview Sebelum Download ({previewFormat === 'pdf' ? 'Format PDF' : 'Format Excel'})
                  </div>
                  <div className="text-base font-extrabold">
                    Laporan Operasional & Keuangan PO TAM ({report.rows.length} data)
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl bg-white/10 p-1 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setPreviewFormat('pdf')}
                    className={`rounded-lg px-3 py-1 transition ${previewFormat === 'pdf' ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`}
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFormat('excel')}
                    className={`rounded-lg px-3 py-1 transition ${previewFormat === 'excel' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'}`}
                  >
                    Excel
                  </button>
                </div>

                {previewFormat === 'pdf' ? (
                  <button
                    type="button"
                    onClick={() => {
                      exportPDF();
                      setPreviewFormat(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow hover:bg-rose-500"
                  >
                    <Download className="h-4 w-4" /> Download PDF
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      exportExcel();
                      setPreviewFormat(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow hover:bg-emerald-500"
                  >
                    <Download className="h-4 w-4" /> Download Excel
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPreviewFormat(null)}
                  className="rounded-xl bg-white/10 p-2 text-slate-300 hover:bg-white/20 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Paper / Sheet Preview Body */}
            <div className="flex-1 overflow-auto bg-slate-100 p-5">
              <div className="mx-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                {/* Preview Letterhead */}
                <div className="flex items-center justify-between gap-4 border-b-2 border-slate-900 pb-3">
                  <div className="flex items-center gap-3">
                    <img src="/images/logo-tam.png" alt="PO TAM" className="h-9 w-9 object-contain" />
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        LAPORAN OPERASIONAL & KEUANGAN PENYEWAAN BUS PARIWISATA
                      </div>
                      <div className="text-xs font-semibold text-slate-500">
                        PT Tunas Antarnusa Muda (PO TAM)
                      </div>
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-semibold text-slate-500">
                    Tanggal: {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
                  </div>
                </div>

                {/* Preview Compact Summary */}
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-6">
                  <div>
                    <div className="text-[10px] text-slate-500">Penyewaan</div>
                    <div className="font-extrabold text-slate-900">{s.total_rentals || 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Hari Ops</div>
                    <div className="font-extrabold text-blue-700">{s.total_operational_days || 0} Hari</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Pendapatan</div>
                    <div className="font-extrabold text-slate-900 tabular-nums">{formatRupiah(s.total_revenue)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Total DP</div>
                    <div className="font-extrabold text-amber-700 tabular-nums">{formatRupiah(s.total_dp)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Pembayaran</div>
                    <div className="font-extrabold text-emerald-700 tabular-nums">{formatRupiah(s.total_paid)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Sisa Tagihan</div>
                    <div className="font-extrabold text-rose-700 tabular-nums">{formatRupiah(s.total_remaining)}</div>
                  </div>
                </div>

                {/* Preview Table */}
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-900 text-[10px] font-bold text-white uppercase">
                      <tr>
                        <th className="px-2.5 py-2">No. SO</th>
                        <th className="px-2.5 py-2">Nama Penyewa</th>
                        <th className="px-2.5 py-2">No. HP</th>
                        <th className="px-2.5 py-2">Kategori Bus</th>
                        <th className="px-2.5 py-2">Unit Armada</th>
                        <th className="px-2.5 py-2">Tujuan</th>
                        <th className="px-2.5 py-2 text-center">Hari Ops</th>
                        <th className="px-2.5 py-2 text-right">Biaya Sewa</th>
                        <th className="px-2.5 py-2 text-right">Total DP</th>
                        <th className="px-2.5 py-2 text-right">Total Bayar</th>
                        <th className="px-2.5 py-2 text-right">Sisa</th>
                        <th className="px-2.5 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.rows.length === 0 ? (
                        <tr>
                          <td colSpan={12} className="px-4 py-8 text-center text-slate-400">
                            Tidak ada data untuk diekspor.
                          </td>
                        </tr>
                      ) : (
                        report.rows.map((r) => {
                          const isCancelled = r.is_cancelled || r.payment_status === 'PEMBATALAN';
                          return (
                          <tr key={r.id} className={isCancelled ? 'bg-rose-50/50' : ''}>
                            <td className="px-2.5 py-2 font-bold text-slate-900">{r.so_number || r.booking_number}</td>
                            <td className="px-2.5 py-2 font-semibold">{r.customer_name}</td>
                            <td className="px-2.5 py-2">{r.whatsapp_number}</td>
                            <td className="px-2.5 py-2">{r.category_name}</td>
                            <td className="px-2.5 py-2">{r.unit_name || '-'}</td>
                            <td className="px-2.5 py-2">{r.destination}</td>
                            <td className={`px-2.5 py-2 text-center font-bold ${isCancelled ? 'text-slate-400 line-through' : 'text-blue-700'}`}>{r.total_days} Hari</td>
                            <td className={`px-2.5 py-2 text-right tabular-nums ${isCancelled ? 'text-slate-400 line-through' : ''}`}>{formatRupiah(r.total_rental_price)}</td>
                            <td className="px-2.5 py-2 text-right tabular-nums">{formatRupiah(r.total_dp)}</td>
                            <td className="px-2.5 py-2 text-right font-bold text-emerald-700 tabular-nums">{formatRupiah(r.total_paid)}</td>
                            <td className={`px-2.5 py-2 text-right font-bold tabular-nums ${isCancelled ? 'text-slate-400' : 'text-rose-700'}`}>{formatRupiah(r.remaining_amount)}</td>
                            <td className={`px-2.5 py-2 font-bold ${isCancelled ? 'text-rose-700' : ''}`}>
                              {r.payment_status}
                              {isCancelled && r.cancellation_reason && (
                                <div className="text-[9px] font-normal text-rose-600">{r.cancellation_reason}</div>
                              )}
                            </td>
                          </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
