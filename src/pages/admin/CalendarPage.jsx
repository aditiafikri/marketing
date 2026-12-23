import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bus,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Filter,
  MessageCircle,
  Navigation,
  SearchCheck,
  Table2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { buildWhatsAppUrl, formatDateID, formatRupiah } from '../../lib/format';
import { PaymentStatusBadge } from '../../components/Badges';

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const DAYS_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function toYMD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getGroupHeaderStyle(groupName, isBackup) {
  if (isBackup) return 'bg-rose-200 text-rose-950 border-rose-300';
  if (/medium/i.test(groupName)) return 'bg-sky-200 text-slate-950 border-sky-300';
  if (/40/i.test(groupName) || /toilet/i.test(groupName)) return 'bg-indigo-200 text-indigo-950 border-indigo-300';
  return 'bg-emerald-200 text-emerald-950 border-emerald-300';
}

function getCellTone(paymentStatus) {
  if (paymentStatus === 'LUNAS') return 'bg-sky-200/95 hover:bg-sky-300 text-slate-950';
  if (paymentStatus === 'SUDAH PANJAR') return 'bg-amber-200/95 hover:bg-amber-300 text-slate-950';
  return 'bg-rose-100 hover:bg-rose-200 text-rose-950';
}

export default function CalendarPage() {
  const navigate = useNavigate();
  const todayYMD = useMemo(() => toYMD(new Date()), []);

  const [viewMode, setViewMode] = useState('sheet'); // 'sheet' | 'month'
  const [cursor, setCursor] = useState(() => new Date());
  const [categories, setCategories] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [unitFilter, setUnitFilter] = useState('ALL');
  const [data, setData] = useState({ units: [], schedules: [], backupSchedules: [], pendingBookings: [] });
  const [loading, setLoading] = useState(true);

  const [selectedDate, setSelectedDate] = useState(null);
  const [selectedSchedule, setSelectedSchedule] = useState(null);
  const [selectedPending, setSelectedPending] = useState(null);
  const [showPendingBar, setShowPendingBar] = useState(false);

  // Quick date-range availability checker
  const [checkStart, setCheckStart] = useState('');
  const [checkEnd, setCheckEnd] = useState('');
  const [checkerOpen, setCheckerOpen] = useState(false);

  const range = useMemo(() => {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    return { startDate: toYMD(start), endDate: toYMD(end), startObj: start, endObj: end };
  }, [cursor]);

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
      setData({
        units: calRes.units || [],
        schedules: calRes.schedules || [],
        backupSchedules: calRes.backupSchedules || [],
        pendingBookings: calRes.pendingBookings || [],
      });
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

  function stepMonth(dir) {
    const d = new Date(cursor);
    d.setMonth(d.getMonth() + dir);
    setCursor(d);
  }

  function setMonthIndex(monthIdx) {
    const d = new Date(cursor);
    d.setDate(1);
    d.setMonth(monthIdx);
    setCursor(d);
  }

  function stepYear(dir) {
    const d = new Date(cursor);
    d.setFullYear(d.getFullYear() + dir);
    setCursor(d);
  }

  function goToday() {
    setCursor(new Date());
  }

  // Every day 1..28/29/30/31 for the Spreadsheet Matrix rows
  const daysInSelectedMonth = useMemo(() => {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const count = new Date(y, m + 1, 0).getDate();
    const arr = [];
    for (let day = 1; day <= count; day++) {
      const d = new Date(y, m, day);
      const ymd = toYMD(d);
      arr.push({
        ymd,
        dayNum: day,
        dayLabel: `${String(day).padStart(2, '0')} ${MONTHS_SHORT[m]}`,
        dayNameFull: DAYS_FULL[d.getDay()],
        isSunday: d.getDay() === 0,
        isToday: ymd === todayYMD,
      });
    }
    return arr;
  }, [cursor, todayYMD]);

  // Cells for the secondary monthly grid view
  const monthGridCells = useMemo(() => {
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

  const visibleUnitIds = useMemo(() => new Set(data.units.map((u) => u.id)), [data.units]);
  const visibleSchedules = useMemo(
    () => data.schedules.filter((s) => visibleUnitIds.has(s.fleet_unit_id)),
    [data.schedules, visibleUnitIds]
  );

  // Build 2-row spreadsheet column groups: categories + optional UNIT TAMBAHAN (backup units)
  const columnGroups = useMemo(() => {
    const groupMap = new Map();
    for (const u of data.units) {
      const key = u.category_name || 'ARMADA';
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          key,
          label: key.replace(/\s*\(NON TOILET\)/i, '').replace(/\s*\(TOILET\)/i, ' (TOILET)'),
          isBackup: false,
          columns: [],
        });
      }
      groupMap.get(key).columns.push({
        colKey: `unit-${u.id}`,
        type: 'regular',
        unit: u,
        title: u.unit_name,
        subtitle: u.plate_number || `${u.seat_capacity} Seat`,
      });
    }

    const groups = Array.from(groupMap.values());

    // Add backup / temporary unit columns on the right (only if booked in this month and unitFilter is ALL)
    if (unitFilter === 'ALL' && data.backupSchedules.length > 0) {
      const backupColMap = new Map();
      for (const bs of data.backupSchedules) {
        if (!backupColMap.has(bs.backup_key)) {
          backupColMap.set(bs.backup_key, {
            colKey: `backup-${bs.backup_key}`,
            type: 'backup',
            backupKey: bs.backup_key,
            title: bs.unit_name,
            subtitle: bs.plate_number || 'BACKUP',
          });
        }
      }
      groups.push({
        key: 'UNIT_TAMBAHAN',
        label: 'UNIT TAMBAHAN (BACKUP)',
        isBackup: true,
        columns: Array.from(backupColMap.values()),
      });
    }

    return groups;
  }, [data.units, data.backupSchedules, unitFilter]);

  const allColumns = useMemo(
    () => columnGroups.flatMap((g) => g.columns),
    [columnGroups]
  );

  // Fast schedule lookup per column + date
  function findScheduleForCell(col, ymd) {
    if (col.type === 'backup') {
      return data.backupSchedules.find(
        (s) => s.backup_key === col.backupKey && s.start_date <= ymd && s.end_date >= ymd
      );
    }
    return visibleSchedules.find(
      (s) => s.fleet_unit_id === col.unit.id && s.start_date <= ymd && s.end_date >= ymd
    );
  }

  // Availability check results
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

  // Selected date breakdown (for Monthly grid click)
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
    const dayBackups = data.backupSchedules.filter(
      (s) => s.start_date <= selectedDate && s.end_date >= selectedDate
    );
    const dayPending = data.pendingBookings.filter(
      (p) => p.start_date <= selectedDate && p.end_date >= selectedDate
    );
    return {
      date: selectedDate,
      units: dayUnits,
      backups: dayBackups,
      pending: dayPending,
      bookedCount: dayUnits.filter((x) => x.status === 'BOOKED').length,
      readyCount: dayUnits.filter((x) => x.status === 'READY').length,
      maintCount: dayUnits.filter((x) => x.status === 'MAINTENANCE').length,
    };
  }, [selectedDate, data.units, visibleSchedules, data.backupSchedules, data.pendingBookings]);

  return (
    <div className="space-y-4">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Kalender Jadwal Armada
          </h1>
          <p className="text-sm text-slate-500">
            Tampilan spreadsheet jadwal bus: nama armada di atas, tanggal 1–31 di kiri. Klik kotak jadwal untuk melihat rincian.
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
            Cek Tanggal Kosong
          </button>

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-bold shadow-xs">
            <button
              type="button"
              onClick={() => setViewMode('sheet')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                viewMode === 'sheet'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Spreadsheet
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                viewMode === 'month'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Bulanan
            </button>
          </div>
        </div>
      </div>

      {/* Quick Date Availability Checker */}
      {checkerOpen && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-blue-950">Cek Cepat Ketersediaan Armada</h3>
              <p className="text-xs text-slate-600">
                Masukkan tanggal rencana perjalanan untuk melihat unit yang kosong & siap pakai.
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
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {availabilityResults.map((u) => (
                  <div
                    key={u.id}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      u.isAvailable
                        ? 'border-emerald-200 bg-white text-slate-900'
                        : 'border-rose-200 bg-rose-50/70 text-rose-900'
                    }`}
                  >
                    <div className="font-bold truncate">{u.unit_name}</div>
                    <div className={`text-[10px] truncate ${u.isAvailable ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {u.note}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Toolbar: Period Nav, Filters, Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => stepMonth(-1)}
            className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-blue-50 hover:text-blue-700"
            title="Bulan sebelumnya"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[130px] text-center text-sm font-extrabold text-slate-900">
            {MONTHS_ID[cursor.getMonth()]} {cursor.getFullYear()}
          </span>
          <button
            type="button"
            onClick={() => stepMonth(1)}
            className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-blue-50 hover:text-blue-700"
            title="Bulan berikutnya"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goToday}
            className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
          >
            Bulan Ini
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-slate-400" />
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setUnitFilter('ALL');
            }}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">Semua Unit</option>
            {data.units.map((u) => (
              <option key={u.id} value={u.id}>{u.unit_name}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-600">
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-slate-300 bg-white" /> Kosong / Ready
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-sky-100 px-2 py-0.5 text-sky-900">
            <span className="h-2.5 w-2.5 rounded-xs bg-sky-300" /> Lunas
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-amber-900">
            <span className="h-2.5 w-2.5 rounded-xs bg-amber-300" /> Sudah Panjar
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-rose-800">
            <span className="h-2.5 w-2.5 rounded-xs bg-rose-200" /> Belum Panjar
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 text-white">
            <span className="h-2.5 w-2.5 rounded-xs bg-slate-500" /> Reparasi
          </span>
        </div>
      </div>

      {/* Compact Pending Bookings Strip (does not lock fleet) */}
      {data.pendingBookings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setShowPendingBar(!showPendingBar)}
            className="flex w-full items-center justify-between gap-2 font-bold text-amber-900"
          >
            <span className="inline-flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600" />
              {data.pendingBookings.length} Booking Menunggu Validasi pada {MONTHS_ID[cursor.getMonth()]} (belum mengunci unit)
            </span>
            <span className="text-[11px] underline">{showPendingBar ? 'Sembunyikan' : 'Lihat Daftar'}</span>
          </button>
          {showPendingBar && (
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.pendingBookings.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPending(p)}
                  className="rounded-xl border border-amber-300 bg-white px-3 py-2 text-left transition hover:bg-amber-100/70"
                >
                  <div className="font-bold text-slate-900 truncate">{p.customer_name}</div>
                  <div className="text-[10px] text-amber-800 truncate">
                    {formatDateID(p.start_date, true)} – {formatDateID(p.end_date, true)} • {p.destination}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 1: SPREADSHEET DISPATCH MATRIX */}
      {viewMode === 'sheet' && (
        <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
          {loading ? (
            <div className="p-12 text-center text-sm text-slate-500">
              Memuat jadwal spreadsheet armada...
            </div>
          ) : allColumns.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              Belum ada unit armada yang sesuai filter.
            </div>
          ) : (
            <div className="max-h-[68vh] overflow-auto">
              <table className="w-max min-w-full border-collapse text-[11px]">
                <thead className="sticky top-0 z-20">
                  {/* Row 1: Category Group Headers */}
                  <tr>
                    <th
                      rowSpan={2}
                      className="sticky left-0 z-30 w-[84px] min-w-[84px] border-r border-b-2 border-slate-300 bg-[#0B1B46] px-2 py-2.5 text-center text-[10px] font-extrabold tracking-wider text-white uppercase"
                    >
                      HARI
                    </th>
                    <th
                      rowSpan={2}
                      className="sticky left-[84px] z-30 w-[68px] min-w-[68px] border-r-2 border-b-2 border-slate-400 bg-[#0F2459] px-2 py-2.5 text-center text-[10px] font-extrabold tracking-wider text-sky-200 uppercase"
                    >
                      TGL
                    </th>
                    {columnGroups.map((g) => (
                      <th
                        key={g.key}
                        colSpan={g.columns.length}
                        className={`border-r-2 border-b border-slate-400 px-2 py-1.5 text-center text-[10px] font-extrabold tracking-wider uppercase ${getGroupHeaderStyle(
                          g.label,
                          g.isBackup
                        )}`}
                      >
                        {g.label}
                      </th>
                    ))}
                  </tr>

                  {/* Row 2: Individual Unit Columns (Plate + Bold Unit Name) */}
                  <tr>
                    {columnGroups.map((g) =>
                      g.columns.map((col, colIdx) => {
                        const isLastInGroup = colIdx === g.columns.length - 1;
                        const isMaint = col.type === 'regular' && col.unit.operational_status === 'MAINTENANCE';
                        return (
                          <th
                            key={col.colKey}
                            className={`w-[138px] min-w-[138px] max-w-[156px] border-b-2 px-2 py-2 text-center align-middle ${
                              isLastInGroup ? 'border-r-2 border-r-slate-400' : 'border-r border-r-slate-300'
                            } ${
                              isMaint
                                ? 'bg-slate-900 border-b-slate-700 text-white'
                                : col.type === 'backup'
                                ? 'bg-rose-50 border-b-rose-300 text-rose-950'
                                : 'bg-amber-50 border-b-slate-400 text-slate-900'
                            }`}
                          >
                            <div
                              className={`text-[9px] font-semibold tracking-wide truncate ${
                                isMaint ? 'text-slate-400' : col.type === 'backup' ? 'text-rose-700' : 'text-slate-500'
                              }`}
                            >
                              {col.subtitle}
                            </div>
                            <div className="mt-0.5 text-[11px] font-extrabold leading-tight truncate">
                              {col.title}
                            </div>
                          </th>
                        );
                      })
                    )}
                  </tr>
                </thead>

                <tbody>
                  {daysInSelectedMonth.map((day, rowIdx) => {
                    const prevDay = daysInSelectedMonth[rowIdx - 1];
                    const nextDay = daysInSelectedMonth[rowIdx + 1];

                    return (
                      <tr key={day.ymd} className="group">
                        {/* Sticky Left Col 1: HARI */}
                        <td
                          className={`sticky left-0 z-10 w-[84px] min-w-[84px] border-r border-b border-slate-200 px-2 py-2 text-center font-bold whitespace-nowrap ${
                            day.isToday
                              ? 'bg-blue-100 text-blue-800'
                              : day.isSunday
                              ? 'bg-rose-50 text-rose-600'
                              : 'bg-white text-slate-700'
                          }`}
                        >
                          {day.dayNameFull}
                        </td>

                        {/* Sticky Left Col 2: TGL */}
                        <td
                          className={`sticky left-[84px] z-10 w-[68px] min-w-[68px] border-r-2 border-b border-r-slate-400 border-b-slate-200 px-2 py-2 text-center font-extrabold whitespace-nowrap tabular-nums ${
                            day.isToday
                              ? 'bg-blue-600 text-white'
                              : day.isSunday
                              ? 'bg-rose-50 text-rose-600'
                              : 'bg-slate-50 text-slate-900'
                          }`}
                        >
                          {day.dayLabel}
                        </td>

                        {/* Unit Cells */}
                        {columnGroups.map((g) =>
                          g.columns.map((col, colIdx) => {
                            const isLastInGroup = colIdx === g.columns.length - 1;
                            const rightBorder = isLastInGroup
                              ? 'border-r-2 border-r-slate-400'
                              : 'border-r border-r-slate-200';

                            // Maintenance unit column = continuous dark charcoal REPARASI bar
                            if (col.type === 'regular' && col.unit.operational_status === 'MAINTENANCE') {
                              return (
                                <td
                                  key={col.colKey}
                                  className={`${rightBorder} border-b border-b-slate-800 bg-slate-900 px-1.5 py-2 text-center text-[9px] font-extrabold tracking-widest text-slate-300 select-none`}
                                >
                                  REPARASI
                                </td>
                              );
                            }

                            const sched = findScheduleForCell(col, day.ymd);
                            if (!sched) {
                              return (
                                <td
                                  key={col.colKey}
                                  className={`${rightBorder} border-b border-b-slate-200 px-1.5 py-2 ${
                                    day.isToday ? 'bg-blue-50/40' : day.isSunday ? 'bg-slate-50/60' : 'bg-white'
                                  }`}
                                />
                              );
                            }

                            const prevSched = prevDay ? findScheduleForCell(col, prevDay.ymd) : null;
                            const nextSched = nextDay ? findScheduleForCell(col, nextDay.ymd) : null;
                            const sameAsPrev = prevSched && prevSched.booking_id === sched.booking_id;
                            const sameAsNext = nextSched && nextSched.booking_id === sched.booking_id;

                            return (
                              <td
                                key={col.colKey}
                                onClick={() => setSelectedSchedule(sched)}
                                title={`${sched.customer_name} — ${sched.destination} (${sched.payment_status})`}
                                className={`${rightBorder} cursor-pointer px-2 py-1.5 text-center align-middle transition ${
                                  sameAsNext ? 'border-b border-b-black/5' : 'border-b-2 border-b-slate-400'
                                } ${getCellTone(sched.payment_status)}`}
                              >
                                <div className="leading-tight">
                                  <div className={`text-[10px] font-extrabold truncate ${sameAsPrev ? 'opacity-85' : ''}`}>
                                    {sched.customer_name}
                                  </div>
                                  <div className="text-[9px] font-medium opacity-80 truncate">
                                    {sched.destination}
                                  </div>
                                </div>
                              </td>
                            );
                          })
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Spreadsheet-style Bottom Month Sheet Tabs */}
          <div className="flex flex-wrap items-center gap-1 border-t-2 border-slate-300 bg-slate-100 px-3 py-2">
            <div className="mr-2 inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-extrabold text-slate-900">
              <button
                type="button"
                onClick={() => stepYear(-1)}
                className="rounded p-0.5 hover:bg-slate-100"
                title="Tahun sebelumnya"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1 tabular-nums">{cursor.getFullYear()}</span>
              <button
                type="button"
                onClick={() => stepYear(1)}
                className="rounded p-0.5 hover:bg-slate-100"
                title="Tahun berikutnya"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-1 gap-1 overflow-x-auto pb-0.5">
              {MONTHS_ID.map((mName, idx) => {
                const active = cursor.getMonth() === idx;
                return (
                  <button
                    key={mName}
                    type="button"
                    onClick={() => setMonthIndex(idx)}
                    className={`shrink-0 rounded-t-lg border px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wide transition ${
                      active
                        ? 'border-blue-600 bg-blue-700 text-white shadow-xs'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                    }`}
                  >
                    {mName}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: MONTHLY CALENDAR GRID */}
      {viewMode === 'month' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-[11px] font-bold tracking-wider text-slate-500 uppercase">
            {DAYS_SHORT.map((d) => (
              <div key={d} className="py-2.5">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {monthGridCells.map((ymd, idx) => {
              if (!ymd) return <div key={`empty-${idx}`} className="min-h-[104px] bg-slate-50/50" />;
              const dayScheds = visibleSchedules.filter((s) => s.start_date <= ymd && s.end_date >= ymd);
              const dayPending = data.pendingBookings.filter((p) => p.start_date <= ymd && p.end_date >= ymd);
              const isToday = ymd === todayYMD;
              const dayNum = Number(ymd.slice(8, 10));

              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => setSelectedDate(ymd)}
                  className={`flex min-h-[104px] flex-col p-2 text-left transition hover:bg-blue-50/60 ${
                    isToday ? 'bg-blue-50/40' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold tabular-nums ${
                        isToday ? 'bg-blue-700 text-white' : 'text-slate-700'
                      }`}
                    >
                      {dayNum}
                    </span>
                    {dayPending.length > 0 && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                        {dayPending.length} pending
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 space-y-1 w-full">
                    {dayScheds.slice(0, 3).map((s) => (
                      <div
                        key={s.id}
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold truncate ${getCellTone(s.payment_status)}`}
                      >
                        {s.unit_name || s.unit_code}
                      </div>
                    ))}
                    {dayScheds.length > 3 && (
                      <div className="text-[9px] font-bold text-blue-600">
                        +{dayScheds.length - 3} unit lainnya
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected Date Breakdown Modal (from Monthly view) */}
      {selectedDateInfo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setSelectedDate(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between bg-[#0B1B46] px-6 py-4 text-white">
              <div>
                <div className="text-xs font-semibold text-sky-300">Status Armada Harian</div>
                <div className="text-lg font-extrabold">{formatDateID(selectedDateInfo.date)}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="rounded-xl bg-white/10 p-1.5 text-slate-200 hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                  <div className="text-[10px] font-bold text-emerald-700 uppercase">Ready</div>
                  <div className="text-lg font-extrabold text-emerald-800">{selectedDateInfo.readyCount}</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-2.5">
                  <div className="text-[10px] font-bold text-sky-700 uppercase">Beroperasi</div>
                  <div className="text-lg font-extrabold text-sky-900">{selectedDateInfo.bookedCount}</div>
                </div>
                <div className="rounded-xl border border-slate-300 bg-slate-100 p-2.5">
                  <div className="text-[10px] font-bold text-slate-600 uppercase">Reparasi</div>
                  <div className="text-lg font-extrabold text-slate-800">{selectedDateInfo.maintCount}</div>
                </div>
              </div>

              <div className="space-y-2">
                {selectedDateInfo.units.map(({ unit, status, schedule }) => {
                  if (status === 'BOOKED') {
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => setSelectedSchedule(schedule)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-left transition hover:bg-sky-100"
                      >
                        <div>
                          <div className="font-extrabold text-slate-900">{unit.unit_name}</div>
                          <div className="text-[11px] text-slate-600">
                            {schedule.customer_name} • {schedule.destination} ({schedule.so_number || schedule.booking_number})
                          </div>
                        </div>
                        <span className="rounded-lg bg-blue-700 px-2.5 py-1 text-[10px] font-bold text-white">
                          Detail →
                        </span>
                      </button>
                    );
                  }
                  if (status === 'MAINTENANCE') {
                    return (
                      <div key={unit.id} className="flex items-center justify-between rounded-xl border border-slate-300 bg-slate-900 px-3 py-2.5 text-white">
                        <div>
                          <div className="font-bold">{unit.unit_name}</div>
                          <div className="text-[10px] text-slate-400">{unit.plate_number}</div>
                        </div>
                        <span className="rounded bg-slate-700 px-2 py-0.5 text-[10px] font-bold">REPARASI</span>
                      </div>
                    );
                  }
                  return (
                    <div key={unit.id} className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3 py-2.5">
                      <div>
                        <div className="font-bold text-slate-900">{unit.unit_name}</div>
                        <div className="text-[10px] text-slate-500">{unit.plate_number} • {unit.category_name}</div>
                      </div>
                      <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">READY</span>
                    </div>
                  );
                })}
                {selectedDateInfo.backups.map((bs) => (
                  <button
                    key={bs.id}
                    type="button"
                    onClick={() => setSelectedSchedule(bs)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-left transition hover:bg-amber-100"
                  >
                    <div>
                      <div className="font-extrabold text-slate-900">
                        {bs.unit_name} <span className="ml-1 rounded bg-amber-200 px-1.5 py-0.5 text-[9px] text-amber-900">BACKUP</span>
                      </div>
                      <div className="text-[11px] text-slate-600">{bs.customer_name} • {bs.destination}</div>
                    </div>
                    <span className="rounded-lg bg-amber-600 px-2.5 py-1 text-[10px] font-bold text-white">Detail →</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Rich Dispatch Detail Modal (matching spreadsheet comment popup) */}
      {selectedSchedule && (() => {
        const totalPrice = Number(selectedSchedule.total_rental_price || 0);
        const totalDays = Number(selectedSchedule.total_days || 1);
        const perDay = totalDays > 0 ? totalPrice / totalDays : 0;

        return (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
            onClick={() => setSelectedSchedule(null)}
          >
            <div
              className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-start justify-between bg-gradient-to-r from-[#0B1120] via-[#0F172A] to-blue-950 px-6 py-4 text-white">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-blue-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                      NO. SO: {selectedSchedule.so_number || selectedSchedule.booking_number}
                    </span>
                    <PaymentStatusBadge status={selectedSchedule.payment_status} />
                    {selectedSchedule.is_backup && (
                      <span className="rounded-md bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                        UNIT BACKUP
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-lg font-extrabold flex items-center gap-2">
                    <Bus className="h-4 w-4 text-sky-400" />
                    {selectedSchedule.unit_name || selectedSchedule.unit_code}
                  </div>
                  <div className="text-xs text-slate-300">
                    {selectedSchedule.plate_number || 'Tanpa Plat'} • {selectedSchedule.category_name}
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

              <div className="flex-1 overflow-y-auto space-y-4 p-6 text-xs">
                {/* Summary Info */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Penyewa</span>
                    <strong className="text-slate-900 text-right">{selectedSchedule.customer_name}</strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">No. HP / WhatsApp</span>
                    <strong className="text-blue-700 text-right">{selectedSchedule.whatsapp_number}</strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Pemakaian</span>
                    <strong className="text-slate-900 text-right">
                      {formatDateID(selectedSchedule.start_date, true)} s.d. {formatDateID(selectedSchedule.end_date, true)} ({selectedSchedule.total_days} Hari)
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Driver / Kru</span>
                    <strong className="text-slate-900 text-right">
                      {selectedSchedule.driver_name || '-'} / {selectedSchedule.crew_name || '-'}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Kode Booking</span>
                    <span className="text-slate-600 text-right">{selectedSchedule.booking_number}</span>
                  </div>
                </div>

                {/* Route */}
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
                  {selectedSchedule.route && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                      <strong className="text-slate-500 uppercase text-[10px]">Rute:</strong> {selectedSchedule.route}
                    </div>
                  )}
                </div>

                {/* Financial Mini Strip (Biaya/Hari, Total, DP/Terbayar, Sisa) */}
                {totalPrice > 0 && (
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                      <div className="text-[10px] text-slate-500 font-semibold">Biaya Sewa</div>
                      <div className="mt-0.5 font-extrabold text-slate-900 tabular-nums">{formatRupiah(totalPrice)}</div>
                      <div className="text-[9px] text-blue-600 font-semibold">{formatRupiah(perDay)}/hr</div>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                      <div className="text-[10px] text-emerald-700 font-semibold">Terbayar</div>
                      <div className="mt-0.5 font-extrabold text-emerald-700 tabular-nums">{formatRupiah(selectedSchedule.total_paid)}</div>
                      <div className="text-[9px] text-emerald-700/80">DP: {formatRupiah(selectedSchedule.total_dp)}</div>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5">
                      <div className="text-[10px] text-rose-700 font-semibold">Sisa</div>
                      <div className="mt-0.5 font-extrabold text-rose-700 tabular-nums">{formatRupiah(selectedSchedule.remaining_amount)}</div>
                    </div>
                  </div>
                )}
              </div>

              <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
                <a
                  href={buildWhatsAppUrl(
                    selectedSchedule.whatsapp_number,
                    `Yth. Bapak/Ibu ${selectedSchedule.customer_name}, konfirmasi jadwal armada PO TAM (${selectedSchedule.so_number || selectedSchedule.booking_number}) tanggal ${formatDateID(selectedSchedule.start_date)}.`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSchedule(null);
                    navigate('/admin/tenants');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Buka Data Penyewa
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Pending Booking Quick Preview */}
      {selectedPending && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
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
