import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, Images, Plus, Power, Trash2, Upload, Users, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';

const EMPTY_FORM = {
  name: '',
  seat_capacity: '',
  has_toilet: false,
  description: '',
  is_active: true,
  sort_order: '0',
};

export default function CatalogPage({ embedded = false }) {
  const { canEdit } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [existingGallery, setExistingGallery] = useState([]);
  const [exteriorFiles, setExteriorFiles] = useState([]);
  const [interiorFiles, setInteriorFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const exteriorPreviews = useMemo(
    () => exteriorFiles.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [exteriorFiles]
  );
  const interiorPreviews = useMemo(
    () => interiorFiles.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [interiorFiles]
  );

  useEffect(() => {
    return () => {
      exteriorPreviews.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [exteriorPreviews]);

  useEffect(() => {
    return () => {
      interiorPreviews.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [interiorPreviews]);

  const existingExterior = useMemo(
    () =>
      existingGallery
        .map((g, idx) => ({ item: g, idx }))
        .filter(({ item }) => {
          if (typeof item === 'object' && item?.category === 'exterior') return true;
          return /eksterior|exterior/i.test(typeof item === 'object' ? item?.label || '' : '');
        }),
    [existingGallery]
  );

  const existingInterior = useMemo(
    () =>
      existingGallery
        .map((g, idx) => ({ item: g, idx }))
        .filter(({ item }) => {
          if (typeof item === 'object' && item?.category === 'exterior') return false;
          return !/eksterior|exterior/i.test(typeof item === 'object' ? item?.label || '' : '');
        }),
    [existingGallery]
  );

  async function loadCatalog() {
    setLoading(true);
    try {
      const data = await api.get('/api/catalog');
      setItems(data);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCatalog();
  }, []);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setExistingGallery([]);
    setExteriorFiles([]);
    setInteriorFiles([]);
    setModalOpen(true);
  }

  function openEdit(item) {
    setEditingId(item.id);
    setForm({
      name: item.name,
      seat_capacity: String(item.seat_capacity),
      has_toilet: Boolean(item.has_toilet),
      description: item.description || '',
      is_active: Boolean(item.is_active),
      sort_order: String(item.sort_order || 0),
    });
    const rawGallery = Array.isArray(item.gallery_photos)
      ? item.gallery_photos
          .map((g) => {
            if (typeof g === 'string') return { url: g, label: 'Interior Kabin', category: 'interior' };
            if (!g?.url) return null;
            const category =
              g.category === 'exterior' || g.category === 'interior'
                ? g.category
                : /eksterior|exterior/i.test(g.label || '')
                ? 'exterior'
                : 'interior';
            return { url: g.url, label: g.label || (category === 'exterior' ? 'Eksterior Bus' : 'Interior Kabin'), category };
          })
          .filter(Boolean)
      : [];
    const merged = [...rawGallery];
    if (item.photo_url && !merged.some((g) => g.url === item.photo_url)) {
      merged.unshift({ url: item.photo_url, label: 'Eksterior Bus', category: 'exterior' });
    }
    setExistingGallery(merged);
    setExteriorFiles([]);
    setInteriorFiles([]);
    setModalOpen(true);
  }

  function togglePhotoCategory(index) {
    setExistingGallery((prev) =>
      prev.map((g, i) => {
        if (i !== index) return g;
        const currentCat =
          g?.category === 'exterior' || g?.category === 'interior'
            ? g.category
            : /eksterior|exterior/i.test(g?.label || '')
            ? 'exterior'
            : 'interior';
        const nextCat = currentCat === 'exterior' ? 'interior' : 'exterior';
        return {
          ...g,
          category: nextCat,
          label: nextCat === 'exterior' ? 'Eksterior Bus' : 'Interior Kabin',
        };
      })
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('name', form.name);
      fd.append('seat_capacity', form.seat_capacity);
      fd.append('has_toilet', form.has_toilet ? '1' : '0');
      fd.append('description', form.description);
      fd.append('is_active', form.is_active ? '1' : '0');
      fd.append('sort_order', form.sort_order || '0');
      fd.append('existing_gallery', JSON.stringify(existingGallery));
      for (const ef of exteriorFiles) {
        fd.append('exterior_files', ef);
      }
      for (const inf of interiorFiles) {
        fd.append('interior_files', inf);
      }

      if (editingId) {
        await api.put(`/api/catalog/${editingId}`, fd, { isFormData: true });
        setFeedback({ type: 'success', text: 'Kategori katalog berhasil diperbarui.' });
      } else {
        await api.post('/api/catalog', fd, { isFormData: true });
        setFeedback({ type: 'success', text: 'Kategori katalog baru berhasil ditambahkan.' });
      }
      setModalOpen(false);
      await loadCatalog();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggle(item) {
    try {
      const res = await api.patch(`/api/catalog/${item.id}/toggle`);
      setFeedback({ type: 'success', text: res.message });
      await loadCatalog();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleDelete(item) {
    if (!window.confirm(`Hapus kategori "${item.name}"?`)) return;
    try {
      await api.delete(`/api/catalog/${item.id}`);
      setFeedback({ type: 'success', text: 'Kategori berhasil dihapus.' });
      await loadCatalog();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <div>
            <h1 className="font-sans tracking-tight text-2xl font-bold text-slate-900 sm:text-3xl">Data Katalog Armada</h1>
            <p className="text-sm text-slate-500">
              Kelola kategori bus yang ditampilkan pada halaman konsumen (terpisah dari data unit armada operasional).
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            Kategori katalog yang ditampilkan pada halaman konsumen.
          </p>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-4 py-2.5 text-xs font-extrabold text-white shadow hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            Tambah Kategori Katalog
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

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => <div key={i} className="h-72 animate-pulse rounded-2xl bg-slate-200" />)}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <div
              key={item.id}
              className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm ${
                item.is_active ? 'border-slate-200/90' : 'border-stone-300 opacity-75'
              }`}
            >
              <div className="relative h-44 bg-[#0F172A]">
                <img
                  src={item.photo_url || '/images/big-bus.jpg'}
                  alt={item.name}
                  className="h-full w-full object-cover"
                />
                <div className="absolute top-3 right-3">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      item.is_active ? 'bg-emerald-600 text-white' : 'bg-stone-700 text-stone-200'
                    }`}
                  >
                    {item.is_active ? 'Aktif di Katalog' : 'Nonaktif'}
                  </span>
                </div>
              </div>
              <div className="flex flex-1 flex-col p-5">
                <h3 className="text-base font-bold text-slate-900">{item.name}</h3>
                <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold text-slate-500">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 border border-slate-200/80">
                    <Users className="h-3.5 w-3.5 text-blue-600" /> {item.seat_capacity} Seat
                  </span>
                  <span className="rounded-lg bg-slate-50 px-2.5 py-1 border border-slate-200/80">
                    {item.toilet_label}
                  </span>
                  <span className="rounded-lg bg-blue-50/80 px-2.5 py-1 text-slate-900">
                    {item.unit_count} Unit Terhubung
                  </span>
                  {Array.isArray(item.gallery_photos) && item.gallery_photos.length > 0 && (() => {
                    const extCount = item.gallery_photos.filter(
                      (g) => g?.category === 'exterior' || /eksterior|exterior/i.test(g?.label || '')
                    ).length;
                    const intCount = item.gallery_photos.length - extCount;
                    return (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1 border border-sky-200/80 text-sky-800">
                        <Images className="h-3 w-3" />
                        {extCount > 0 ? `${extCount} Eksterior` : ''}
                        {extCount > 0 && intCount > 0 ? ' • ' : ''}
                        {intCount > 0 ? `${intCount} Interior` : ''}
                      </span>
                    );
                  })()}
                </div>
                <p className="mt-3 flex-1 text-xs leading-relaxed text-slate-600">{item.description}</p>
                {canEdit && (
                  <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#0F172A] px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggle(item)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                      title={item.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="inline-flex items-center justify-center rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                      title="Hapus"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-xl rounded-3xl border border-blue-200 bg-slate-50 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#0F172A] px-6 py-4 text-white">
              <h3 className="text-base font-bold">
                {editingId ? 'Edit Kategori Katalog' : 'Tambah Kategori Katalog'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-sky-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[78vh] overflow-y-auto space-y-4 p-6 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Nama Kategori *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Contoh: BIG BUS 48 SEAT (NON TOILET)"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-semibold text-slate-700">Kapasitas Penumpang *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={form.seat_capacity}
                    onChange={(e) => setForm({ ...form, seat_capacity: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Fasilitas Toilet</label>
                  <select
                    value={form.has_toilet ? '1' : '0'}
                    onChange={(e) => setForm({ ...form, has_toilet: e.target.value === '1' })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                  >
                    <option value="0">Non Toilet</option>
                    <option value="1">Toilet</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Deskripsi Singkat</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                />
              </div>
              {/* Multi-photo Exterior Uploader */}
              <div className="rounded-2xl border border-blue-200/80 bg-blue-50/40 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="font-bold text-blue-900">
                      Foto Eksterior Bus (Bisa Lebih dari 1 Foto)
                    </label>
                    <p className="text-[10px] text-blue-700/80">
                      Foto eksterior pertama otomatis dijadikan cover kartu katalog.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                    {existingExterior.length + exteriorFiles.length} Foto
                  </span>
                </div>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-blue-400 bg-white px-4 py-2.5 text-blue-800 font-semibold hover:bg-blue-50">
                  <Upload className="h-4 w-4 text-blue-600" />
                  <span>Tambah Foto Eksterior (bisa pilih banyak sekaligus)</span>
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length) setExteriorFiles((prev) => [...prev, ...picked]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {(existingExterior.length > 0 || exteriorPreviews.length > 0) && (
                  <div className="flex flex-wrap gap-2">
                    {existingExterior.map(({ item: g, idx }, pos) => {
                      const url = typeof g === 'string' ? g : g.url;
                      return (
                        <div
                          key={`ext-old-${url}-${idx}`}
                          className="relative h-16 w-24 overflow-hidden rounded-lg border border-blue-200 bg-white"
                        >
                          <img src={url} alt="Eksterior" className="h-full w-full object-cover" />
                          {pos === 0 && (
                            <span className="absolute top-0.5 left-0.5 rounded bg-blue-700/90 px-1 py-0.5 text-[8px] font-bold text-white">
                              Cover
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => togglePhotoCategory(idx)}
                            className="absolute bottom-0.5 left-0.5 rounded bg-slate-900/80 px-1 py-0.5 text-[8px] font-bold text-white hover:bg-sky-600"
                            title="Pindahkan ke foto Interior"
                          >
                            → Int
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExistingGallery((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
                            title="Hapus foto eksterior"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      );
                    })}
                    {exteriorPreviews.map((p, idx) => (
                      <div
                        key={`ext-new-${idx}`}
                        className="relative h-16 w-24 overflow-hidden rounded-lg border-2 border-blue-500 bg-white"
                      >
                        <img src={p.url} alt={p.file.name} className="h-full w-full object-cover" />
                        <span className="absolute bottom-0 left-0 rounded-tr bg-blue-600 px-1 py-0.5 text-[8px] font-bold text-white">
                          Baru
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExteriorFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
                          title="Batalkan foto"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Multi-photo Interior Uploader */}
              <div className="rounded-2xl border border-sky-200/80 bg-sky-50/40 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="font-bold text-sky-900">
                      Foto Interior & Kabin Bus (Bisa Lebih dari 1 Foto)
                    </label>
                    <p className="text-[10px] text-sky-700/80">
                      Klik tombol <strong>→ Ekst</strong> pada foto lama jika ingin memindahkannya ke Eksterior.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                    {existingInterior.length + interiorFiles.length} Foto
                  </span>
                </div>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-sky-400 bg-white px-4 py-2.5 text-sky-800 font-semibold hover:bg-sky-50">
                  <Upload className="h-4 w-4 text-sky-600" />
                  <span>Tambah Foto Interior / Kabin / Toilet (bisa pilih banyak)</span>
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length) setInteriorFiles((prev) => [...prev, ...picked]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {(existingInterior.length > 0 || interiorPreviews.length > 0) && (
                  <div className="flex flex-wrap gap-2">
                    {existingInterior.map(({ item: g, idx }) => {
                      const url = typeof g === 'string' ? g : g.url;
                      return (
                        <div
                          key={`int-old-${url}-${idx}`}
                          className="relative h-16 w-24 overflow-hidden rounded-lg border border-sky-200 bg-white"
                        >
                          <img src={url} alt="Interior" className="h-full w-full object-cover" />
                          <button
                            type="button"
                            onClick={() => togglePhotoCategory(idx)}
                            className="absolute bottom-0.5 left-0.5 rounded bg-slate-900/80 px-1 py-0.5 text-[8px] font-bold text-white hover:bg-blue-600"
                            title="Pindahkan ke foto Eksterior"
                          >
                            → Ekst
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExistingGallery((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
                            title="Hapus foto interior"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      );
                    })}
                    {interiorPreviews.map((p, idx) => (
                      <div
                        key={`int-new-${idx}`}
                        className="relative h-16 w-24 overflow-hidden rounded-lg border-2 border-sky-500 bg-white"
                      >
                        <img src={p.url} alt={p.file.name} className="h-full w-full object-cover" />
                        <span className="absolute bottom-0 left-0 rounded-tr bg-sky-600 px-1 py-0.5 text-[8px] font-bold text-white">
                          Baru
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setInteriorFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
                          title="Batalkan foto"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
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
                  className="rounded-xl bg-[#0F172A] px-5 py-2 font-bold text-white hover:bg-blue-800"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Kategori'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
