import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bus,
  Calendar as CalendarIcon,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Filter,
  List,
  MessageCircle,
  Navigation,
  SearchCheck,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { buildWhatsAppUrl, formatDateID } from '../../lib/format';
import { FleetStatusBadge, PaymentStatusBadge } from '../../components/Badges';

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function toYMD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function CalendarPage() {
  const navigate = useNavigate();
  const todayYMD = useMemo(() => toYMD(new Date()), []);

  const [viewMode, setViewMode] = useState('month'); // 'month' | 'week' | 'unit'
  const [cursor, setCursor] = useState(() => new Date());
  const [categories, setCategories] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [unitFilter, setUnitFilter] = useState('ALL');
  const [data, setData] = useState({ units: [], schedules: [], pendingBookings: [] });
  const [loading, setLoading] = useState(true);

  const [selectedDate, setSelectedDate] = useState(null); // YYYY-MM-DD clicked on monthly calendar
  const [selectedSchedule, setSelectedSchedule] = useState(null);
  const [selectedPending, setSelectedPending] = useState(null);

  // Quick date-range availability checker
  const [checkStart, setCheckStart] = useState('');
  const [checkEnd, setCheckEnd] = useState('');
  const [checkerOpen, setCheckerOpen] = useState(false);

  const range = useMemo(() => {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    if (viewMode === 'week') {
      const start = new Date(cursor);
      start.setDate(start.getDate() - start.getDay());
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return { startDate: toYMD(start), endDate: toYMD(end), startObj: start, endObj: end };
    }
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    return { startDate: toYMD(start), endDate: toYMD(end), startObj: start, endObj: end };
  }, [cursor, viewMode]);

  async function loadCalendar() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        startDate: checkStart && checkEnd && checkStart < range.startDate ? checkStart : range.startDate,
        endDate: checkStart && checkEnd && checkEnd > range.endDate ? checkEnd : range.endDate,
      });
      if (categoryFilter !== 'ALL') qs.set('categoryId', categoryFilter);
      if (unitFilter !== 'ALL') qs.set('unitId', unitFilter);

      const [calRes, catRes] = await Promise.all([
        api.get(`/api/calendar?${qs.toString()}`),
        categories.length ? Promise.resolve(categories) : api.get('/api/catalog'),
      ]);
      setData(calRes);
      if (!categories.length) setCategories(catRes);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCalendar();
  }, [range.startDate, range.endDate, categoryFilter, unitFilter, checkStart, checkEnd]);

  function stepCursor(dir) {
    const d = new Date(cursor);
    if (viewMode === 'week') d.setDate(d.getDate() + dir * 7);
    else d.setMonth(d.getMonth() + dir);
    setCursor(d);
  }

  function goToday() {
    setCursor(new Date());
  }

  const monthDays = useMemo(() => {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push(toYMD(new Date(y, m, day)));
    }
    return cells;
  }, [cursor]);

  const weekDays = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(range.startObj);
      d.setDate(range.startObj.getDate() + i);
      arr.push({
        ymd: toYMD(d),
        dayName: DAYS_SHORT[d.getDay()],
        dayNum: d.getDate(),
        monthShort: MONTHS_ID[d.getMonth()].slice(0, 3),
      });
    }
    return arr;
  }, [range.startObj]);

  // Filtered schedules matching currently displayed units
  const visibleUnitIds = useMemo(() => new Set(data.units.map((u) => u.id)), [data.units]);
  const visibleSchedules = useMemo(
    () => data.schedules.filter((s) => visibleUnitIds.has(s.fleet_unit_id)),
    [data.schedules, visibleUnitIds]
  );

  // Quick availability check results
  const availabilityResults = useMemo(() => {
    if (!checkStart || !checkEnd || checkEnd < checkStart) return null;
    return data.units.map((u) => {
      if (u.operational_status === 'MAINTENANCE') {
        return { ...u, isAvailable: false, note: 'Sedang MAINTENANCE' };
      }
      const conflict = data.schedules.find(
        (s) => s.fleet_unit_id === u.id && s.start_date <= checkEnd && s.end_date >= checkStart
      );
      if (conflict) {
        return {
          ...u,
          isAvailable: false,
          note: `Terpakai (${conflict.so_number || conflict.booking_number} — ${conflict.customer_name})`,
        };
      }
      return { ...u, isAvailable: true, note: 'Tersedia pada rentang tanggal ini' };
    });
  }, [checkStart, checkEnd, data.units, data.schedules]);

  // Selected date breakdown (shown when admin clicks a date cell on the calendar)
  const selectedDateInfo = useMemo(() => {
    if (!selectedDate) return null;
    const dayUnits = data.units.map((u) => {
      if (u.operational_status === 'MAINTENANCE') {
        return { unit: u, status: 'MAINTENANCE', schedule: null };
      }
      const sched = visibleSchedules.find(
        (s) => s.fleet_unit_id === u.id && s.start_date <= selectedDate && s.end_date >= selectedDate
      );
      if (sched) {
        return { unit: u, status: 'BOOKED', schedule: sched };
      }
      return { unit: u, status: 'READY', schedule: null };
    });
    const dayPending = data.pendingBookings.filter(
      (p) => p.start_date <= selectedDate && p.end_date >= selectedDate
    );
    return {
      date: selectedDate,
      units: dayUnits,
      pending: dayPending,
      bookedCount: dayUnits.filter((x) => x.status === 'BOOKED').length,
      readyCount: dayUnits.filter((x) => x.status === 'READY').length,
      maintCount: dayUnits.filter((x) => x.status === 'MAINTENANCE').length,
    };
  }, [selectedDate, data.units, visibleSchedules, data.pendingBookings]);

  return (
    <div className="space-y-5">
      {/* Header + Quick View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Kalender Jadwal Armada
          </h1>
          <p className="text-sm text-slate-500">
            Pantau jadwal pemakaian setiap unit bus, cek ketersediaan tanggal cepat, dan cegah bentrok jadwal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCheckerOpen(!checkerOpen)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              checkerOpen
                ? 'bg-blue-700 text-white shadow-md shadow-blue-600/20'
                : 'border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
            }`}
          >
            <SearchCheck className="h-4 w-4" />
            Cek Ketersediaan Tanggal
          </button>

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-bold shadow-xs">
            {[
              { id: 'month', label: 'Bulanan', icon: CalendarDays },
              { id: 'week', label: 'Matrix Mingguan', icon: CalendarIcon },
              { id: 'unit', label: 'Per Unit', icon: List },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    viewMode === tab.id
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Date Availability Checker Drawer/Card */}
      {checkerOpen && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-blue-950">Cek Cepat Ketersediaan Armada</h3>
              <p className="text-xs text-slate-600">
                Masukkan tanggal rencana perjalanan konsumen untuk langsung melihat unit yang kosong & siap dipakai.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCheckStart('');
                setCheckEnd('');
                setCheckerOpen(false);
              }}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700">Tanggal Mulai</label>
              <input
                type="date"
                value={checkStart}
                onChange={(e) => setCheckStart(e.target.value)}
                className="mt-1 w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">Tanggal Selesai</label>
              <input
                type="date"
                min={checkStart || undefined}
                value={checkEnd}
                onChange={(e) => setCheckEnd(e.target.value)}
                className="mt-1 w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">Filter Kategori</label>
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setUnitFilter('ALL');
                }}
                className="mt-1 w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs"
              >
                <option value="ALL">Semua Kategori Bus</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          {availabilityResults && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">
                Hasil ({formatDateID(checkStart, true)} – {formatDateID(checkEnd, true)}):{' '}
                <span className="text-emerald-700">
                  {availabilityResults.filter((r) => r.isAvailable).length} unit tersedia
                </span>{' '}
                dari {availabilityResults.length} unit
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {availabilityResults.map((u) => (
                  <div
                    key={u.id}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                      u.isAvailable
                        ? 'border-emerald-200 bg-white'
                        : 'border-slate-200 bg-slate-100/80 opacity-75'
                    }`}
                  >
                    <CheckCircle2
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        u.isAvailable ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{u.unit_name}</div>
                      <div className="text-[10px] text-slate-500">{u.category_name} • {u.seat_capacity} Seat</div>
                      <div className={`mt-0.5 text-[11px] font-semibold ${u.isAvailable ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {u.note}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Toolbar: Filters + Date Navigation + Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold text-slate-900">
            <button
              type="button"
              onClick={() => stepCursor(-1)}
              className="rounded-lg p-1.5 hover:bg-white hover:text-blue-700"
              aria-label="Sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[140px] text-center">
              {viewMode === 'week'
                ? `${range.startObj.getDate()} ${MONTHS_ID[range.startObj.getMonth()].slice(0, 3)} – ${range.endObj.getDate()} ${MONTHS_ID[range.endObj.getMonth()].slice(0, 3)} ${range.endObj.getFullYear()}`
                : `${MONTHS_ID[cursor.getMonth()]} ${cursor.getFullYear()}`}
            </span>
            <button
              type="button"
              onClick={() => stepCursor(1)}
              className="rounded-lg p-1.5 hover:bg-white hover:text-blue-700"
              aria-label="Berikutnya"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={goToday}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
          >
            Hari Ini
          </button>

          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setUnitFilter('ALL');
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Unit</option>
              {data.units.map((u) => (
                <option key={u.id} value={u.id}>{u.unit_name} ({u.plate_number})</option>
              ))}
            </select>
          </div>
        </div>

        {/* Compact Color Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Ready
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Menunggu
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-600" /> Terjadwal (ACC)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Maintenance
          </span>
        </div>
      </div>

      {/* MONTH VIEW (Click any date to inspect all units on that date) */}
      {viewMode === 'month' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] font-semibold text-slate-500">
            <span>Klik tanggal pada kalender untuk melihat daftar unit armada pada hari tersebut.</span>
            {loading && <span className="text-blue-600">Memuat jadwal...</span>}
          </div>
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-[11px] font-bold tracking-wider text-slate-500 uppercase">
            {DAYS_SHORT.map((d) => (
              <div key={d} className="py-3">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {monthDays.map((ymd, idx) => {
              if (!ymd) return <div key={`empty-${idx}`} className="min-h-[104px] bg-slate-50/60" />;
              const dayNum = Number(ymd.slice(8, 10));
              const isToday = ymd === todayYMD;
              const isSelected = ymd === selectedDate;
              const dayScheds = visibleSchedules.filter((s) => s.start_date <= ymd && s.end_date >= ymd);
              const dayPending = data.pendingBookings.filter((p) => p.start_date <= ymd && p.end_date >= ymd);
              const maintOnDay = data.units.filter((u) => u.operational_status === 'MAINTENANCE').length;
              const readyOnDay = Math.max(0, data.units.length - dayScheds.length - maintOnDay);

              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => setSelectedDate(ymd)}
                  className={`group flex min-h-[104px] flex-col justify-between p-2.5 text-left transition ${
                    isSelected
                      ? 'bg-blue-50 ring-2 ring-inset ring-blue-600'
                      : isToday
                      ? 'bg-blue-50/40 hover:bg-blue-50/80'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition ${
                        isToday
                          ? 'bg-blue-600 text-white shadow-xs'
                          : isSelected
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-800 group-hover:bg-blue-100 group-hover:text-blue-700'
                      }`}
                    >
                      {dayNum}
                    </span>
                    <span className="text-[10px] font-semibold text-emerald-600">
                      {readyOnDay} Ready
                    </span>
                  </div>

                  <div className="mt-2 space-y-1">
                    {dayScheds.slice(0, 3).map((s) => (
                      <div
                        key={`chip-${s.id}-${ymd}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSchedule(s);
                        }}
                        title={`${s.unit_name || s.unit_code} — ${s.customer_name} (${s.destination})`}
                        className="truncate rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-2xs transition hover:bg-rose-700"
                      >
                        {s.unit_name || s.unit_code}
                      </div>
                    ))}
                    {dayScheds.length > 3 && (
                      <div className="rounded-md bg-rose-100 px-1.5 py-0.5 text-center text-[10px] font-bold text-rose-800">
                        +{dayScheds.length - 3} armada lainnya
                      </div>
                    )}
                    {dayPending.length > 0 && (
                      <div className="inline-flex w-full items-center justify-between rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-300">
                        <span>Menunggu</span>
                        <span>{dayPending.length}</span>
                      </div>
                    )}
                    {dayScheds.length === 0 && dayPending.length === 0 && (
                      <div className="rounded-md bg-emerald-50 px-2 py-0.5 text-center text-[10px] font-semibold text-emerald-700 border border-emerald-200/70">
                        Tersedia
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* WEEK MATRIX VIEW (Fleet Dispatch Board) */}
      {viewMode === 'week' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600">
                <tr>
                  <th className="px-4 py-3 min-w-[210px]">Unit Armada</th>
                  {weekDays.map((d) => {
                    const isToday = d.ymd === todayYMD;
                    return (
                      <th
                        key={d.ymd}
                        className={`px-2 py-3 text-center min-w-[120px] ${
                          isToday ? 'bg-blue-50 text-blue-700' : ''
                        }`}
                      >
                        <div>{d.dayName}</div>
                        <div className="text-xs font-extrabold">
                          {d.dayNum} {d.monthShort}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.units.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{u.unit_name}</div>
                      <div className="text-[10px] text-slate-500">
                        {u.plate_number} • {u.seat_capacity} Seat
                      </div>
                    </td>
                    {weekDays.map((d) => {
                      const isToday = d.ymd === todayYMD;
                      if (u.operational_status === 'MAINTENANCE') {
                        return (
                          <td key={d.ymd} className={`p-1.5 text-center ${isToday ? 'bg-blue-50/30' : ''}`}>
                            <div className="rounded-lg bg-slate-200/80 py-2.5 text-[10px] font-bold text-slate-600">
                              MAINTENANCE
                            </div>
                          </td>
                        );
                      }
                      const match = visibleSchedules.find(
                        (s) => s.fleet_unit_id === u.id && s.start_date <= d.ymd && s.end_date >= d.ymd
                      );
                      if (match) {
                        return (
                          <td key={d.ymd} className={`p-1.5 ${isToday ? 'bg-blue-50/30' : ''}`}>
                            <button
                              type="button"
                              onClick={() => setSelectedSchedule(match)}
                              className="w-full rounded-lg bg-rose-600 px-2.5 py-2 text-left text-[10px] font-bold text-white shadow-2xs transition hover:bg-rose-700"
                            >
                              <div className="truncate">{match.customer_name}</div>
                              <div className="truncate font-normal text-rose-100">{match.destination}</div>
                            </button>
                          </td>
                        );
                      }
                      return (
                        <td key={d.ymd} className={`p-1.5 text-center ${isToday ? 'bg-blue-50/30' : ''}`}>
                          <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/70 py-2.5 text-[10px] font-bold text-emerald-700">
                            READY
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PER-UNIT DISPATCH LIST */}
      {viewMode === 'unit' && (
        <div className="grid gap-4 md:grid-cols-2">
          {data.units.map((u) => {
            const unitScheds = visibleSchedules.filter((s) => s.fleet_unit_id === u.id);
            const totalBusyDays = unitScheds.reduce((sum, s) => sum + Number(s.total_days || 0), 0);
            return (
              <div key={u.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="font-extrabold text-slate-900">{u.unit_name}</div>
                    <div className="text-xs text-slate-500">
                      {u.plate_number} • {u.category_name} • {u.seat_capacity} Seat
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <FleetStatusBadge status={u.operational_status} />
                    <span className="text-[10px] font-bold text-blue-600">
                      {totalBusyDays} Hari Terjadwal
                    </span>
                  </div>
                </div>
                <div className="mt-3 space-y-2">
                  {unitScheds.length === 0 ? (
                    <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3.5 py-2.5 text-xs font-semibold text-emerald-700">
                      Tidak ada jadwal terpakai pada periode ini (Tersedia).
                    </div>
                  ) : (
                    unitScheds.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedSchedule(s)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-left text-xs transition hover:bg-rose-100/70"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-rose-950 truncate">
                            {s.so_number || s.booking_number} — {s.customer_name}
                          </div>
                          <div className="text-[11px] text-rose-700">
                            {formatDateID(s.start_date, true)} s.d. {formatDateID(s.end_date, true)} ({s.total_days} hari) • {s.destination}
                          </div>
                        </div>
                        <PaymentStatusBadge status={s.payment_status} />
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Centered Modal: Daftar Unit pada Tanggal yang Diklik */}
      {selectedDateInfo && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSelectedDate(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-gradient-to-r from-[#0B1120] via-[#0F172A] to-blue-950 px-6 py-4 text-white">
              <div>
                <div className="text-[11px] font-bold tracking-wider text-sky-300 uppercase">
                  Status Seluruh Armada pada Tanggal
                </div>
                <h3 className="mt-0.5 text-lg font-extrabold">{formatDateID(selectedDateInfo.date)}</h3>
                <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
                  <span className="rounded-md bg-rose-500/20 px-2 py-0.5 font-bold text-rose-300">
                    {selectedDateInfo.bookedCount} Terpakai
                  </span>
                  <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-300">
                    {selectedDateInfo.readyCount} Ready
                  </span>
                  {selectedDateInfo.maintCount > 0 && (
                    <span className="rounded-md bg-slate-500/30 px-2 py-0.5 font-bold text-slate-300">
                      {selectedDateInfo.maintCount} Maintenance
                    </span>
                  )}
                  {selectedDateInfo.pending.length > 0 && (
                    <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-bold text-amber-300">
                      {selectedDateInfo.pending.length} Menunggu ACC
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="rounded-xl bg-white/10 p-2 text-slate-300 hover:bg-white/20 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Unit List */}
              <div>
                <div className="mb-2 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  Daftar Unit Armada (Klik unit terpakai untuk lihat detail penyewaan)
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {selectedDateInfo.units.map(({ unit, status, schedule }) => {
                    if (status === 'BOOKED') {
                      return (
                        <button
                          key={unit.id}
                          type="button"
                          onClick={() => setSelectedSchedule(schedule)}
                          className="flex items-start justify-between gap-2 rounded-2xl border border-rose-200 bg-white p-3.5 text-left shadow-2xs transition hover:border-rose-400 hover:bg-rose-50/40"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600" />
                              <span className="font-extrabold text-slate-900 truncate">{unit.unit_name}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {unit.plate_number} • {unit.category_name}
                            </div>
                            <div className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-900">
                              <div className="font-bold truncate">
                                {schedule.so_number || schedule.booking_number} — {schedule.customer_name}
                              </div>
                              <div className="truncate text-rose-700">{schedule.destination}</div>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white">
                            Detail →
                          </span>
                        </button>
                      );
                    }

                    if (status === 'MAINTENANCE') {
                      return (
                        <div
                          key={unit.id}
                          className="flex items-start justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-100/80 p-3.5 opacity-80"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-slate-400" />
                              <span className="font-bold text-slate-700">{unit.unit_name}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {unit.plate_number} • {unit.category_name}
                            </div>
                          </div>
                          <span className="rounded-lg bg-slate-300 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                            MAINTENANCE
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={unit.id}
                        className="flex items-start justify-between gap-2 rounded-2xl border border-emerald-200/80 bg-white p-3.5"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" />
                            <span className="font-bold text-slate-900">{unit.unit_name}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {unit.plate_number} • {unit.category_name} ({unit.seat_capacity} Seat)
                          </div>
                        </div>
                        <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                          READY
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Pending Bookings on this Date */}
              {selectedDateInfo.pending.length > 0 && (
                <div>
                  <div className="mb-2 text-[11px] font-bold tracking-wider text-amber-700 uppercase">
                    Booking Menunggu Konfirmasi pada Tanggal Ini
                  </div>
                  <div className="space-y-2">
                    {selectedDateInfo.pending.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedPending(p)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-left transition hover:bg-amber-100"
                      >
                        <div>
                          <div className="font-bold text-amber-950">
                            {p.customer_name} — {p.category_name} ({p.passenger_count} Pax)
                          </div>
                          <div className="text-[11px] text-amber-800">
                            {p.booking_number} • Tujuan: {p.destination} ({p.total_days} Hari)
                          </div>
                        </div>
                        <span className="rounded-lg bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-white">
                          Lihat / ACC →
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Centered Executive Modal: Schedule Detail */}
      {selectedSchedule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setSelectedSchedule(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between bg-gradient-to-r from-[#0B1120] via-[#0F172A] to-blue-950 px-6 py-4 text-white">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-blue-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                    NO. SO: {selectedSchedule.so_number || '-'}
                  </span>
                  <PaymentStatusBadge status={selectedSchedule.payment_status} />
                </div>
                <div className="mt-1 text-lg font-extrabold">{selectedSchedule.unit_name || selectedSchedule.unit_code}</div>
                <div className="text-xs text-slate-300">
                  {selectedSchedule.plate_number} • {selectedSchedule.category_name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSchedule(null)}
                className="rounded-xl bg-white/10 p-1.5 text-slate-300 hover:bg-white/20 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-6 text-xs">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Penyewa</span>
                  <strong className="text-slate-900">{selectedSchedule.customer_name} ({selectedSchedule.whatsapp_number})</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tanggal Sewa</span>
                  <strong className="text-slate-900">
                    {formatDateID(selectedSchedule.start_date, true)} s.d. {formatDateID(selectedSchedule.end_date, true)} ({selectedSchedule.total_days} Hari)
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Driver / Kru</span>
                  <strong className="text-slate-900">
                    {selectedSchedule.driver_name || '-'} / {selectedSchedule.crew_name || '-'}
                  </strong>
                </div>
              </div>

              <div className="relative pl-5 space-y-2.5 before:absolute before:top-2 before:bottom-2 before:left-1.5 before:w-0.5 before:bg-blue-200">
                <div className="relative">
                  <span className="absolute -left-5 top-1 h-3 w-3 rounded-full border-2 border-blue-600 bg-white" />
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Titik Penjemputan</div>
                  <div className="font-bold text-slate-900">{selectedSchedule.pickup_point}</div>
                </div>
                <div className="relative">
                  <span className="absolute -left-5 top-1 h-3 w-3 rounded-full bg-blue-600" />
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Tujuan Perjalanan</div>
                  <div className="font-bold text-slate-900">{selectedSchedule.destination}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <a
                  href={buildWhatsAppUrl(
                    selectedSchedule.whatsapp_number,
                    `Yth. Bapak/Ibu ${selectedSchedule.customer_name}, konfirmasi jadwal armada PO TAM (${selectedSchedule.so_number || selectedSchedule.booking_number}) tanggal ${formatDateID(selectedSchedule.start_date)}.`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-500"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSchedule(null);
                    navigate('/admin/tenants');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Buka Data Penyewa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Centered Modal: Pending Booking Quick Preview */}
      {selectedPending && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setSelectedPending(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-amber-500 px-5 py-4 text-white">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-100">
                  Booking Menunggu Konfirmasi
                </div>
                <div className="text-base font-extrabold">{selectedPending.customer_name}</div>
              </div>
              <button type="button" onClick={() => setSelectedPending(null)} className="rounded-lg p-1 hover:bg-white/15">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <div><span className="text-slate-500">Kode Booking:</span> <strong>{selectedPending.booking_number}</strong></div>
              <div><span className="text-slate-500">Kategori Diminta:</span> <strong>{selectedPending.category_name}</strong> ({selectedPending.passenger_count} Pax)</div>
              <div>
                <span className="text-slate-500">Tanggal:</span>{' '}
                <strong>{formatDateID(selectedPending.start_date, true)} s.d. {formatDateID(selectedPending.end_date, true)} ({selectedPending.total_days} Hari)</strong>
              </div>
              <div><span className="text-slate-500">Tujuan:</span> <strong>{selectedPending.destination}</strong></div>
              <p className="rounded-xl bg-amber-50 p-3 text-[11px] text-amber-900">
                Booking ini belum mengunci jadwal armada sampai disetujui (ACC) di menu Booking Masuk.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedPending(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = selectedPending.id;
                    setSelectedPending(null);
                    navigate(`/admin/bookings?open=${id}`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800"
                >
                  <Navigation className="h-3.5 w-3.5" /> Proses Validasi / ACC
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
