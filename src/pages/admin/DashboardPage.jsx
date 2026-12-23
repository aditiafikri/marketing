import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Bus,
  CheckCircle2,
  Clock,
  Eye,
  Inbox,
  RefreshCw,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateID, formatRupiah } from '../../lib/format';
import { PaymentStatusBadge } from '../../components/Badges';

const PIE_COLORS = ['#DC2626', '#D97706', '#059669'];

export default function DashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [chartTab, setChartTab] = useState('booking'); // 'booking' | 'revenue'
  const [sideTab, setSideTab] = useState('payment'); // 'payment' | 'category'

  async function fetchDashboard() {
    setLoading(true);
    try {
      const res = await api.get('/api/dashboard');
      setData(res);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDashboard();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  const s = data?.stats || {};
  const charts = data?.charts || { monthly: [], byCategory: [], paymentStatus: [] };
  const latestBookings = data?.latestBookings || [];

  const bookingMetrics = [
    { label: 'Total', value: s.total_booking ?? 0, color: 'text-slate-900', dot: 'bg-blue-600' },
    { label: 'Baru', value: s.booking_baru ?? 0, color: 'text-blue-700', dot: 'bg-sky-500' },
    { label: 'Validasi', value: s.menunggu_validasi ?? 0, color: 'text-amber-600', dot: 'bg-amber-400' },
    { label: 'Disetujui', value: s.booking_disetujui ?? 0, color: 'text-emerald-700', dot: 'bg-emerald-500' },
    { label: 'Penyewa', value: s.total_penyewa ?? 0, color: 'text-indigo-700', dot: 'bg-indigo-500' },
  ];

  const fleetMetrics = [
    { label: 'Total', value: s.total_armada ?? 0, color: 'text-slate-900', dot: 'bg-slate-700' },
    { label: 'Ready', value: s.armada_ready ?? 0, color: 'text-emerald-700', dot: 'bg-emerald-500' },
    { label: 'Operasional', value: s.armada_beroperasional ?? 0, color: 'text-rose-600', dot: 'bg-rose-500' },
    { label: 'Maintenance', value: s.armada_maintenance ?? 0, color: 'text-slate-500', dot: 'bg-slate-400' },
  ];

  const financeCards = [
    { label: 'Total Pendapatan', value: formatRupiah(s.total_pendapatan), iconBg: 'bg-blue-50 text-blue-700', valCls: 'text-slate-900', ring: 'border-blue-100' },
    { label: 'Total DP Diterima', value: formatRupiah(s.total_dp_diterima), iconBg: 'bg-amber-50 text-amber-600', valCls: 'text-amber-700', ring: 'border-amber-100' },
    { label: 'Total Pembayaran', value: formatRupiah(s.total_pembayaran), iconBg: 'bg-emerald-50 text-emerald-700', valCls: 'text-emerald-700', ring: 'border-emerald-100' },
    { label: 'Total Sisa Tagihan', value: formatRupiah(s.total_sisa_tagihan), iconBg: 'bg-rose-50 text-rose-600', valCls: 'text-rose-600', ring: 'border-rose-100' },
  ];

  return (
    <div className="space-y-4">
      {/* Clean Simple Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Dashboard</h1>
          <p className="text-xs text-slate-500">
            Ringkasan real-time pemesanan, armada, dan keuangan PO TAM.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchDashboard}
          className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/80 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Sinkron
        </button>
      </div>

      {/* Row 1: 4 Simple Mini Financial KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {financeCards.map((c, idx) =>
          idx === 0 ? (
            <div
              key={c.label}
              className="flex flex-col justify-between rounded-2xl bg-gradient-to-br from-[#16368A] to-[#2563EB] px-4 py-3.5 text-white shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold tracking-wider text-sky-200 uppercase">{c.label}</span>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15 text-white">
                  <Wallet className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-1 text-lg font-extrabold tabular-nums">{c.value}</div>
            </div>
          ) : (
            <div
              key={c.label}
              className="flex flex-col justify-between rounded-2xl border border-white bg-white/95 px-4 py-3.5 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">{c.label}</span>
                <div className={`flex h-8 w-8 items-center justify-center rounded-xl ${c.iconBg}`}>
                  <Wallet className="h-4 w-4" />
                </div>
              </div>
              <div className={`mt-1 text-lg font-extrabold tabular-nums ${c.valCls}`}>{c.value}</div>
            </div>
          )
        )}
      </div>

      {/* Compact Row 2: Grouped Mini Panels (Booking & Armada side-by-side) */}
      <div className="grid gap-3 lg:grid-cols-12">
        {/* Booking & Penyewa Mini Strip */}
        <div className="lg:col-span-7 rounded-2xl border border-white bg-white/95 px-4 py-3 shadow-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <Inbox className="h-3.5 w-3.5 text-blue-600" />
              Ringkasan Booking & Penyewa
            </span>
          </div>
          <div className="grid grid-cols-5 divide-x divide-slate-100">
            {bookingMetrics.map((m) => (
              <div key={m.label} className="px-2 first:pl-0 last:pr-0 text-center">
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                  <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
                  {m.label}
                </div>
                <div className={`mt-0.5 text-lg font-extrabold tabular-nums ${m.color}`}>{m.value}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Status Armada Mini Strip */}
        <div className="lg:col-span-5 rounded-2xl border border-white bg-white/95 px-4 py-3 shadow-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <Bus className="h-3.5 w-3.5 text-blue-600" />
              Status Operasional Armada
            </span>
          </div>
          <div className="grid grid-cols-4 divide-x divide-slate-100">
            {fleetMetrics.map((m) => (
              <div key={m.label} className="px-2 first:pl-0 last:pr-0 text-center">
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                  <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
                  {m.label}
                </div>
                <div className={`mt-0.5 text-lg font-extrabold tabular-nums ${m.color}`}>{m.value}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Minimal & Mobile-Friendly Analytics Row (2 clean cards instead of 4 bulky charts) */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left (7 cols): Monthly Chart with Tab Switcher */}
        <div className="lg:col-span-7 rounded-2xl border border-white bg-white/95 p-4 sm:p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                {chartTab === 'booking' ? 'Booking & Hari Operasional' : 'Pendapatan Sewa per Bulan'}
              </h2>
              <p className="text-[11px] text-slate-400">Ringkasan performa bulanan PO TAM</p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setChartTab('booking')}
                className={`rounded-lg px-3 py-1 transition ${
                  chartTab === 'booking' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Booking & Hari
              </button>
              <button
                type="button"
                onClick={() => setChartTab('revenue')}
                className={`rounded-lg px-3 py-1 transition ${
                  chartTab === 'revenue' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Pendapatan
              </button>
            </div>
          </div>

          <div className="mt-4 h-52">
            <ResponsiveContainer width="100%" height="100%">
              {chartTab === 'booking' ? (
                <BarChart data={charts.monthly} barGap={8}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748B' }} width={28} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                  <Bar dataKey="total_booking" name="Booking" fill="#1D4ED8" maxBarSize={32} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="hari_operasional" name="Hari Ops" fill="#38BDF8" maxBarSize={32} radius={[6, 6, 0, 0]} />
                </BarChart>
              ) : (
                <BarChart data={charts.monthly}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickFormatter={(v) => (v >= 1000000 ? `${Math.round(v / 1000000)}jt` : v)}
                    width={42}
                  />
                  <Tooltip
                    formatter={(v) => formatRupiah(v)}
                    contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }}
                  />
                  <Bar dataKey="pendapatan" name="Pendapatan" fill="#2563EB" maxBarSize={42} radius={[8, 8, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right (5 cols): Payment Status Donut + Category Progress Bars (Tab Switcher) */}
        <div className="lg:col-span-5 rounded-2xl border border-white bg-white/95 p-4 sm:p-5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                {sideTab === 'payment' ? 'Status Pembayaran' : 'Kategori Bus Terlaris'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {sideTab === 'payment' ? 'Distribusi pembayaran penyewa ACC' : 'Jumlah penyewaan per tipe bus'}
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setSideTab('payment')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  sideTab === 'payment' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Pembayaran
              </button>
              <button
                type="button"
                onClick={() => setSideTab('category')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  sideTab === 'category' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Kategori
              </button>
            </div>
          </div>

          {sideTab === 'payment' ? (
            <div className="mt-4 flex flex-1 flex-col items-center justify-center gap-4 sm:flex-row">
              <div className="relative h-40 w-40 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={charts.paymentStatus}
                      dataKey="count"
                      nameKey="status"
                      cx="50%"
                      cy="50%"
                      innerRadius={46}
                      outerRadius={68}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {charts.paymentStatus.map((entry, idx) => (
                        <Cell key={entry.status} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-extrabold text-slate-900 tabular-nums">{s.total_penyewa ?? 0}</span>
                  <span className="text-[10px] font-semibold text-slate-400">Penyewa</span>
                </div>
              </div>

              <div className="w-full flex-1 space-y-2">
                {charts.paymentStatus.map((item, idx) => {
                  const total = Number(s.total_penyewa || 0);
                  const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
                  return (
                    <div key={item.status} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                        />
                        {item.status}
                      </span>
                      <span className="font-extrabold text-slate-900 tabular-nums">
                        {item.count} <span className="text-[10px] font-medium text-slate-400">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
              {(() => {
                const maxVal = Math.max(1, ...charts.byCategory.map((c) => Number(c.total_sewa || 0)));
                return charts.byCategory.map((c) => {
                  const pct = Math.round((Number(c.total_sewa || 0) / maxVal) * 100);
                  return (
                    <div key={c.fullName} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700 truncate">{c.name}</span>
                        <span className="shrink-0 font-extrabold text-blue-700 tabular-nums">
                          {c.total_sewa} <span className="text-[10px] font-medium text-slate-400">sewa</span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Latest Bookings Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">Booking Terbaru</h2>
          <button
            type="button"
            onClick={() => navigate('/admin/bookings')}
            className="text-xs font-semibold text-blue-600 hover:underline"
          >
            Lihat Semua Booking →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">No. SO</th>
                <th className="px-4 py-3">Tgl Booking</th>
                <th className="px-4 py-3">Nama Penyewa</th>
                <th className="px-4 py-3">No. WhatsApp</th>
                <th className="px-4 py-3">Tgl Mulai</th>
                <th className="px-4 py-3">Tgl Selesai</th>
                <th className="px-4 py-3 text-center">Total Hari</th>
                <th className="px-4 py-3">Tujuan</th>
                <th className="px-4 py-3">Kategori Bus</th>
                <th className="px-4 py-3">Status Pembayaran</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {latestBookings.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    Belum ada data booking masuk.
                  </td>
                </tr>
              ) : (
                latestBookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-bold text-slate-900">
                        {b.so_number || <span className="text-[10px] font-semibold text-amber-700">Belum diisi SO</span>}
                      </div>
                      <div className="text-[10px] text-slate-400">{b.booking_number}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateID(b.created_at, true)}</td>
                    <td className="px-4 py-3 font-semibold">{b.customer_name}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{b.whatsapp_number}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateID(b.start_date, true)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateID(b.end_date, true)}</td>
                    <td className="px-4 py-3 text-center font-bold">{b.total_days} Hari</td>
                    <td className="px-4 py-3 max-w-[160px] truncate">{b.destination}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{b.category_name}</td>
                    <td className="px-4 py-3">
                      <PaymentStatusBadge status={b.payment_status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => navigate(`/admin/bookings?open=${b.id}`)}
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
    </div>
  );
}
