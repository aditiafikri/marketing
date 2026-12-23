import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bus, Edit3, Layers, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { FleetStatusBadge } from '../../components/Badges';
import CatalogPage from './CatalogPage';

const EMPTY_FORM = {
  unit_name: '',
  plate_number: '',
  category_id: '',
  seat_capacity: '',
  notes: '',
  operational_status: 'READY',
};

export default function FleetPage() {
  const { canEdit } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'catalog' ? 'catalog' : 'fleet';

  const [units, setUnits] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', categoryId: 'ALL', status: 'ALL' });
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function loadData() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.search) qs.set('search', filters.search);
      if (filters.categoryId !== 'ALL') qs.set('categoryId', filters.categoryId);
      if (filters.status !== 'ALL') qs.set('status', filters.status);

      const [uList, cList] = await Promise.all([
        api.get(`/api/fleet?${qs.toString()}`),
        api.get('/api/catalog'),
      ]);
      setUnits(uList);
      setCategories(cList);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === 'fleet') {
      loadData();
    }
  }, [activeTab, filters.categoryId, filters.status]);

  function switchTab(tab) {
    if (tab === 'catalog') {
      setSearchParams({ tab: 'catalog' });
    } else {
      setSearchParams({});
    }
  }

  function openCreate() {
    setEditingId(null);
    const firstCat = categories[0];
    setForm({
      ...EMPTY_FORM,
      category_id: firstCat ? String(firstCat.id) : '',
      seat_capacity: firstCat ? String(firstCat.seat_capacity) : '',
    });
    setPhoto(null);
    setModalOpen(true);
  }

  function openEdit(u) {
    setEditingId(u.id);
    setForm({
      unit_name: u.unit_name,
      plate_number: u.plate_number,
      category_id: String(u.category_id),
      seat_capacity: String(u.seat_capacity),
      notes: u.notes || '',
      operational_status: u.operational_status,
    });
    setPhoto(null);
    setModalOpen(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (photo) fd.append('photo', photo);

      if (editingId) {
        await api.put(`/api/fleet/${editingId}`, fd, { isFormData: true });
        setFeedback({ type: 'success', text: 'Data unit armada berhasil diperbarui.' });
      } else {
        await api.post('/api/fleet', fd, { isFormData: true });
        setFeedback({ type: 'success', text: 'Unit armada baru berhasil ditambahkan.' });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickStatus(u, newStatus) {
    try {
      const res = await api.patch(`/api/fleet/${u.id}/status`, { operational_status: newStatus });
      setFeedback({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleDelete(u) {
    if (!window.confirm(`Hapus unit armada ${u.unit_name} (${u.plate_number})?`)) return;
    try {
      await api.delete(`/api/fleet/${u.id}`);
      setFeedback({ type: 'success', text: 'Unit armada berhasil dihapus.' });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  return (
    <div className="space-y-5">
      {/* Unified Header + Panel Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">
            Data Armada
          </h1>
          <p className="text-sm text-slate-500">
            Kelola unit armada operasional dan katalog kategori bus konsumen dalam satu panel terpadu.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-bold shadow-sm">
          <button
            type="button"
            onClick={() => switchTab('fleet')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 transition ${
              activeTab === 'fleet'
                ? 'bg-[#0F172A] text-sky-300 shadow-sm'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Bus className="h-4 w-4" />
            Data Armada
          </button>
          <button
            type="button"
            onClick={() => switchTab('catalog')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 transition ${
              activeTab === 'catalog'
                ? 'bg-[#0F172A] text-sky-300 shadow-sm'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Layers className="h-4 w-4" />
            Data Katalog
          </button>
        </div>
      </div>

      {/* TAB 2: DATA KATALOG */}
      {activeTab === 'catalog' ? (
        <CatalogPage embedded />
      ) : (
        /* TAB 1: DATA ARMADA */
        <div className="space-y-5">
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

          {/* Filter Bar + Add Button */}
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-blue-600" />
              <input
                type="text"
                placeholder="Cari nama unit atau nomor polisi..."
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && loadData()}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs"
              />
            </div>
            <select
              value={filters.categoryId}
              onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <option value="ALL">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <option value="ALL">Semua Status</option>
              <option value="READY">READY</option>
              <option value="BEROPERASIONAL">BEROPERASIONAL</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
            </select>
            <button
              type="button"
              onClick={loadData}
              className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white"
            >
              Cari
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-4 py-2 text-xs font-extrabold text-white shadow hover:brightness-110"
              >
                <Plus className="h-4 w-4" />
                Tambah Unit Armada
              </button>
            )}
          </div>

          {/* Fleet Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Unit Armada</th>
                    <th className="px-4 py-3">No. Polisi</th>
                    <th className="px-4 py-3">Kategori Bus</th>
                    <th className="px-4 py-3 text-center">Kapasitas Kursi</th>
                    <th className="px-4 py-3">Status Operasional</th>
                    <th className="px-4 py-3 text-center">Jadwal Aktif</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">Memuat data armada...</td></tr>
                  ) : units.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">Tidak ada unit armada ditemukan.</td></tr>
                  ) : (
                    units.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <img
                              src={u.photo_url || '/images/big-bus.jpg'}
                              alt={u.unit_name}
                              className="h-11 w-16 rounded-lg object-cover border border-slate-200"
                            />
                            <div>
                              <div className="font-bold text-slate-900">{u.unit_name}</div>
                              {u.notes && <div className="text-[11px] text-slate-500 max-w-[200px] truncate">{u.notes}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-bold whitespace-nowrap">{u.plate_number}</td>
                        <td className="px-4 py-3 whitespace-nowrap">{u.category_name}</td>
                        <td className="px-4 py-3 text-center font-bold">{u.seat_capacity} Seat</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <FleetStatusBadge status={u.operational_status} />
                            {canEdit && (
                              <select
                                value={u.operational_status}
                                onChange={(e) => handleQuickStatus(u, e.target.value)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                              >
                                <option value="READY">READY</option>
                                <option value="BEROPERASIONAL">BEROPERASIONAL</option>
                                <option value="MAINTENANCE">MAINTENANCE</option>
                              </select>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center font-bold">{u.upcoming_schedules || 0}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {canEdit ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(u)}
                                className="mr-1.5 inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                              >
                                <Edit3 className="h-3.5 w-3.5" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(u)}
                                className="inline-flex items-center rounded-lg border border-red-200 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-400">Lihat saja</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Fleet Modal (Simplified: no Kode Unit, no Tahun Kendaraan, no Fasilitas) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSubmit}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-blue-200 bg-slate-50 shadow-2xl"
          >
            <div className="flex items-center justify-between bg-[#0F172A] px-6 py-4 text-white">
              <h3 className="text-base font-bold">{editingId ? 'Edit Unit Armada' : 'Tambah Unit Armada Baru'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-sky-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3.5 p-6 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-semibold text-slate-700">Nama Unit *</label>
                  <input
                    type="text"
                    required
                    value={form.unit_name}
                    onChange={(e) => setForm({ ...form, unit_name: e.target.value })}
                    placeholder="Contoh: TAM Executive 48-D"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Nomor Polisi *</label>
                  <input
                    type="text"
                    required
                    value={form.plate_number}
                    onChange={(e) => setForm({ ...form, plate_number: e.target.value })}
                    placeholder="Contoh: B 7011 TAM"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">Kategori Bus *</label>
                  <select
                    required
                    value={form.category_id}
                    onChange={(e) => {
                      const cat = categories.find((c) => String(c.id) === e.target.value);
                      setForm({
                        ...form,
                        category_id: e.target.value,
                        seat_capacity: cat ? String(cat.seat_capacity) : form.seat_capacity,
                      });
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="">-- Pilih Kategori Katalog --</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">
                    Kapasitas Kursi * <span className="font-normal text-slate-500">(Otomatis dari katalog, bisa diubah sesuai request)</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={form.seat_capacity}
                    onChange={(e) => setForm({ ...form, seat_capacity: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">Status Operasional</label>
                  <select
                    value={form.operational_status}
                    onChange={(e) => setForm({ ...form, operational_status: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                  >
                    <option value="READY">READY — Armada siap digunakan</option>
                    <option value="BEROPERASIONAL">BEROPERASIONAL — Sedang digunakan perjalanan</option>
                    <option value="MAINTENANCE">MAINTENANCE — Sedang perawatan (tidak dapat dipilih)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">Keterangan</label>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Catatan tambahan unit (opsional)"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700">Foto Armada (JPG/PNG)</label>
                  <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-blue-400 bg-white px-4 py-2.5">
                    <Upload className="h-4 w-4 text-blue-600" />
                    <span>{photo ? photo.name : 'Pilih foto armada (opsional)'}</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                      onChange={(e) => setPhoto(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#0F172A] px-5 py-2 font-bold text-white"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Armada'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
