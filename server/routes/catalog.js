import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { uploadCatalog } from '../middleware/upload.js';
import { logActivity } from '../utils/helpers.js';

const router = express.Router();

const uploadCatalogFields = uploadCatalog.fields([
  { name: 'photo', maxCount: 1 },
  { name: 'exterior_files', maxCount: 15 },
  { name: 'interior_files', maxCount: 15 },
  { name: 'gallery_files', maxCount: 15 },
]);

function inferCategory(item) {
  if (item?.category === 'exterior' || item?.category === 'interior') return item.category;
  return /eksterior|exterior/i.test(item?.label || '') ? 'exterior' : 'interior';
}

function normalizeGallery(raw) {
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (typeof item === 'string') {
          return { url: item, label: 'Foto Interior', category: 'interior' };
        }
        if (!item?.url) return null;
        const category = inferCategory(item);
        return {
          url: item.url,
          label: item.label || (category === 'exterior' ? 'Eksterior Bus' : 'Interior Kabin'),
          category,
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function dedupeByUrl(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item?.url || seen.has(item.url)) continue;
    seen.add(item.url);
    out.push(item);
  }
  return out;
}

router.get('/', authenticate, async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT cc.*,
              (SELECT COUNT(*) FROM fleet_units fu WHERE fu.category_id = cc.id) AS unit_count
       FROM catalog_categories cc
       ORDER BY cc.sort_order ASC, cc.id ASC`
    );
    res.json(rows.map((r) => ({ ...r, gallery_photos: normalizeGallery(r.gallery_photos) })));
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat data katalog.' });
  }
});

router.post('/', authenticate, requirePermission('catalog'), uploadCatalogFields, async (req, res) => {
  try {
    const { name, seat_capacity, has_toilet, description, is_active = '1', sort_order = '0', existing_gallery } = req.body;
    if (!name?.trim() || !seat_capacity) {
      return res.status(400).json({ message: 'Nama kategori dan kapasitas kursi wajib diisi.' });
    }
    const toiletFlag = has_toilet === '1' || has_toilet === true || has_toilet === 'true' ? 1 : 0;
    const toiletLabel = toiletFlag ? 'Toilet' : 'Non Toilet';
    const mainFile = req.files?.photo?.[0] || null;
    const exteriorFiles = req.files?.exterior_files || [];
    const interiorFiles = req.files?.interior_files || [];
    const galleryFiles = req.files?.gallery_files || [];

    const mappedExterior = exteriorFiles.map((f) => ({
      url: `/uploads/catalog/${f.filename}`,
      label: 'Eksterior Bus',
      category: 'exterior',
    }));
    const mappedInterior = interiorFiles.map((f) => ({
      url: `/uploads/catalog/${f.filename}`,
      label: 'Interior Kabin',
      category: 'interior',
    }));
    const mappedLegacy = galleryFiles.map((f) => ({
      url: `/uploads/catalog/${f.filename}`,
      label: f.originalname.replace(/\.[^.]+$/, ''),
      category: 'interior',
    }));

    const gallery = dedupeByUrl([
      ...normalizeGallery(existing_gallery),
      ...mappedExterior,
      ...mappedInterior,
      ...mappedLegacy,
    ]);

    const firstExteriorUrl = gallery.find((g) => g.category === 'exterior')?.url;
    const photoUrl = mainFile
      ? `/uploads/catalog/${mainFile.filename}`
      : firstExteriorUrl || '/images/big-bus.jpg';

    const [result] = await pool.query(
      `INSERT INTO catalog_categories
       (name, seat_capacity, has_toilet, toilet_label, description, photo_url, gallery_photos, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        name.trim(),
        Number(seat_capacity),
        toiletFlag,
        toiletLabel,
        description?.trim() || null,
        photoUrl,
        gallery.length ? JSON.stringify(gallery) : null,
        is_active === '0' || is_active === false ? 0 : 1,
        Number(sort_order || 0),
      ]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'CREATE_CATALOG',
      entityType: 'catalog_category',
      entityId: result.insertId,
      description: `Menambahkan kategori katalog baru: ${name.trim()} (${seat_capacity} seat, ${toiletLabel}).`,
    });

    res.status(201).json({ id: result.insertId, message: 'Kategori katalog berhasil ditambahkan.' });
  } catch (err) {
    console.error('[Catalog Create Error]', err);
    res.status(500).json({ message: 'Gagal menambahkan kategori katalog.' });
  }
});

router.put('/:id', authenticate, requirePermission('catalog'), uploadCatalogFields, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, seat_capacity, has_toilet, description, is_active, sort_order, existing_gallery } = req.body;
    const [[existing]] = await pool.query('SELECT * FROM catalog_categories WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ message: 'Kategori tidak ditemukan.' });

    const toiletFlag = has_toilet === '1' || has_toilet === true || has_toilet === 'true' ? 1 : 0;
    const toiletLabel = toiletFlag ? 'Toilet' : 'Non Toilet';
    const mainFile = req.files?.photo?.[0] || null;
    const exteriorFiles = req.files?.exterior_files || [];
    const interiorFiles = req.files?.interior_files || [];
    const galleryFiles = req.files?.gallery_files || [];

    const mappedExterior = exteriorFiles.map((f) => ({
      url: `/uploads/catalog/${f.filename}`,
      label: 'Eksterior Bus',
      category: 'exterior',
    }));
    const mappedInterior = interiorFiles.map((f) => ({
      url: `/uploads/catalog/${f.filename}`,
      label: 'Interior Kabin',
      category: 'interior',
    }));
    const mappedLegacy = galleryFiles.map((f) => ({
      url: `/uploads/catalog/${f.filename}`,
      label: f.originalname.replace(/\.[^.]+$/, ''),
      category: 'interior',
    }));

    const activeFlag = is_active === undefined ? existing.is_active : (is_active === '0' || is_active === false ? 0 : 1);
    const baseGallery = existing_gallery !== undefined ? normalizeGallery(existing_gallery) : normalizeGallery(existing.gallery_photos);
    const nextGallery = dedupeByUrl([
      ...baseGallery,
      ...mappedExterior,
      ...mappedInterior,
      ...mappedLegacy,
    ]);
    const firstExteriorUrl = nextGallery.find((g) => g.category === 'exterior')?.url;
    const photoUrl = mainFile
      ? `/uploads/catalog/${mainFile.filename}`
      : firstExteriorUrl || existing.photo_url || '/images/big-bus.jpg';

    await pool.query(
      `UPDATE catalog_categories
       SET name = ?, seat_capacity = ?, has_toilet = ?, toilet_label = ?, description = ?,
           photo_url = ?, gallery_photos = ?, is_active = ?, sort_order = ?
       WHERE id = ?`,
      [
        name?.trim() || existing.name,
        Number(seat_capacity || existing.seat_capacity),
        toiletFlag,
        toiletLabel,
        description !== undefined ? description.trim() : existing.description,
        photoUrl,
        nextGallery.length ? JSON.stringify(nextGallery) : null,
        activeFlag,
        sort_order !== undefined ? Number(sort_order) : existing.sort_order,
        id,
      ]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_CATALOG',
      entityType: 'catalog_category',
      entityId: id,
      description: `Memperbarui kategori katalog: ${name?.trim() || existing.name}.`,
    });

    res.json({ message: 'Kategori katalog berhasil diperbarui.' });
  } catch (err) {
    console.error('[Catalog Update Error]', err);
    res.status(500).json({ message: 'Gagal memperbarui kategori katalog.' });
  }
});

router.patch('/:id/toggle', authenticate, requirePermission('catalog'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT id, name, is_active FROM catalog_categories WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ message: 'Kategori tidak ditemukan.' });

    const nextActive = existing.is_active ? 0 : 1;
    await pool.query('UPDATE catalog_categories SET is_active = ? WHERE id = ?', [nextActive, id]);

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'TOGGLE_CATALOG',
      entityType: 'catalog_category',
      entityId: id,
      description: `${nextActive ? 'Mengaktifkan' : 'Menonaktifkan'} kategori katalog ${existing.name}.`,
    });

    res.json({ is_active: nextActive, message: `Kategori berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.` });
  } catch (err) {
    res.status(500).json({ message: 'Gagal mengubah status kategori.' });
  }
});

router.delete('/:id', authenticate, requirePermission('catalog'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[usedByFleet]] = await pool.query('SELECT COUNT(*) AS cnt FROM fleet_units WHERE category_id = ?', [id]);
    const [[usedByBooking]] = await pool.query('SELECT COUNT(*) AS cnt FROM bookings WHERE category_id = ?', [id]);
    if (usedByFleet.cnt > 0 || usedByBooking.cnt > 0) {
      return res.status(409).json({
        message: 'Kategori tidak dapat dihapus karena masih terhubung dengan unit armada atau data booking. Nonaktifkan saja kategori ini.',
      });
    }
    await pool.query('DELETE FROM catalog_categories WHERE id = ?', [id]);
    res.json({ message: 'Kategori berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal menghapus kategori.' });
  }
});

export default router;
