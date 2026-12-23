import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { uploadFleet } from '../middleware/upload.js';
import { logActivity } from '../utils/helpers.js';

const router = express.Router();

router.get('/', authenticate, async (req, res) => {
  try {
    const { categoryId, status, search } = req.query;
    const where = [];
    const params = [];

    if (categoryId && categoryId !== 'ALL') {
      where.push('fu.category_id = ?');
      params.push(Number(categoryId));
    }
    if (status && status !== 'ALL') {
      where.push('fu.operational_status = ?');
      params.push(status);
    }
    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(fu.unit_name LIKE ? OR fu.unit_code LIKE ? OR fu.plate_number LIKE ?)');
      params.push(q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT fu.*, cc.name AS category_name,
              (SELECT COUNT(*) FROM fleet_schedules fs WHERE fs.fleet_unit_id = fu.id AND fs.status = 'ACTIVE' AND fs.end_date >= CURDATE()) AS upcoming_schedules
       FROM fleet_units fu
       JOIN catalog_categories cc ON cc.id = fu.category_id
       ${whereSql}
       ORDER BY fu.unit_code ASC`,
      params
    );

    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat data armada.' });
  }
});

router.post('/', authenticate, requirePermission('fleet'), uploadFleet.single('photo'), async (req, res) => {
  try {
    const {
      unit_name,
      unit_code,
      plate_number,
      category_id,
      seat_capacity,
      facilities,
      vehicle_year,
      notes,
      operational_status = 'READY',
    } = req.body;

    if (!unit_name?.trim() || !plate_number?.trim() || !category_id || !seat_capacity) {
      return res.status(400).json({ message: 'Nama unit, nomor polisi, kategori, dan kapasitas kursi wajib diisi.' });
    }

    const generatedCode =
      unit_code?.trim().toUpperCase() ||
      `TAM-${plate_number.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}-${String(Date.now()).slice(-4)}`;

    const photoUrl = req.file ? `/uploads/fleet/${req.file.filename}` : '/images/big-bus.jpg';

    const [result] = await pool.query(
      `INSERT INTO fleet_units
       (category_id, unit_name, unit_code, plate_number, seat_capacity, photo_url, facilities, vehicle_year, notes, operational_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(category_id),
        unit_name.trim(),
        generatedCode,
        plate_number.trim().toUpperCase(),
        Number(seat_capacity),
        photoUrl,
        facilities?.trim() || null,
        vehicle_year ? Number(vehicle_year) : null,
        notes?.trim() || null,
        operational_status,
      ]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'CREATE_FLEET',
      entityType: 'fleet_unit',
      entityId: result.insertId,
      description: `Menambahkan unit armada baru: ${unit_name.trim()} (${plate_number.trim().toUpperCase()}, ${seat_capacity} seat).`,
    });

    res.status(201).json({ id: result.insertId, message: 'Unit armada berhasil ditambahkan.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Kode unit atau nomor polisi sudah terdaftar.' });
    }
    console.error('[Fleet Create Error]', err);
    res.status(500).json({ message: 'Gagal menambahkan unit armada.' });
  }
});

router.put('/:id', authenticate, requirePermission('fleet'), uploadFleet.single('photo'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT * FROM fleet_units WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ message: 'Unit armada tidak ditemukan.' });

    const {
      unit_name,
      unit_code,
      plate_number,
      category_id,
      seat_capacity,
      facilities,
      vehicle_year,
      notes,
      operational_status,
    } = req.body;

    const photoUrl = req.file ? `/uploads/fleet/${req.file.filename}` : existing.photo_url;

    await pool.query(
      `UPDATE fleet_units
       SET category_id = ?, unit_name = ?, unit_code = ?, plate_number = ?, seat_capacity = ?,
           photo_url = ?, facilities = ?, vehicle_year = ?, notes = ?, operational_status = ?
       WHERE id = ?`,
      [
        Number(category_id || existing.category_id),
        unit_name?.trim() || existing.unit_name,
        (unit_code?.trim() || existing.unit_code).toUpperCase(),
        (plate_number?.trim() || existing.plate_number).toUpperCase(),
        Number(seat_capacity || existing.seat_capacity),
        photoUrl,
        facilities !== undefined ? facilities.trim() : existing.facilities,
        vehicle_year ? Number(vehicle_year) : existing.vehicle_year,
        notes !== undefined ? notes.trim() : existing.notes,
        operational_status || existing.operational_status,
        id,
      ]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_FLEET',
      entityType: 'fleet_unit',
      entityId: id,
      description: `Memperbarui unit armada ${unit_code || existing.unit_code} (Status: ${operational_status || existing.operational_status}).`,
    });

    res.json({ message: 'Data armada berhasil diperbarui.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Kode unit atau nomor polisi sudah digunakan unit lain.' });
    }
    res.status(500).json({ message: 'Gagal memperbarui data armada.' });
  }
});

router.patch('/:id/status', authenticate, requirePermission('fleet'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { operational_status } = req.body;
    if (!['READY', 'BEROPERASIONAL', 'MAINTENANCE'].includes(operational_status)) {
      return res.status(400).json({ message: 'Status operasional tidak valid.' });
    }

    const [[existing]] = await pool.query('SELECT unit_code FROM fleet_units WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ message: 'Unit armada tidak ditemukan.' });

    await pool.query('UPDATE fleet_units SET operational_status = ? WHERE id = ?', [operational_status, id]);

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_FLEET_STATUS',
      entityType: 'fleet_unit',
      entityId: id,
      description: `Mengubah status operasional armada ${existing.unit_code} menjadi ${operational_status}.`,
    });

    res.json({ message: `Status armada ${existing.unit_code} diubah menjadi ${operational_status}.` });
  } catch (err) {
    res.status(500).json({ message: 'Gagal mengubah status armada.' });
  }
});

router.delete('/:id', authenticate, requirePermission('fleet'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[used]] = await pool.query('SELECT COUNT(*) AS cnt FROM fleet_schedules WHERE fleet_unit_id = ? AND status = "ACTIVE"', [id]);
    if (used.cnt > 0) {
      return res.status(409).json({ message: 'Unit armada masih memiliki jadwal aktif dan tidak dapat dihapus.' });
    }
    const [[existing]] = await pool.query('SELECT unit_code FROM fleet_units WHERE id = ?', [id]);
    await pool.query('DELETE FROM fleet_units WHERE id = ?', [id]);

    if (existing) {
      await logActivity(pool, {
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'DELETE_FLEET',
        entityType: 'fleet_unit',
        entityId: id,
        description: `Menghapus unit armada ${existing.unit_code}.`,
      });
    }

    res.json({ message: 'Unit armada berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal menghapus unit armada.' });
  }
});

export default router;
