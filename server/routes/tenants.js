import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { uploadSO } from '../middleware/upload.js';
import { calculateTotalDays, logActivity } from '../utils/helpers.js';

const router = express.Router();

function normalizeBackupUnits(raw, fallbackSeats = 48) {
  if (!raw) return [];
  let arr = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .map((u, idx) => {
      const name = String(u?.unit_name || '').trim();
      if (!name) return null;
      const cap = Number(u?.seat_capacity || fallbackSeats || 48);
      return {
        id: String(u?.id || `backup-${Date.now()}-${idx}`),
        unit_name: name,
        plate_number: String(u?.plate_number || '').trim().toUpperCase(),
        seat_capacity: Number.isFinite(cap) && cap > 0 ? cap : Number(fallbackSeats || 48),
        notes: String(u?.notes || '').trim(),
        is_backup: true,
      };
    })
    .filter(Boolean);
}

// List ONLY approved tenants (validation_status = 'DISETUJUI')
router.get('/', authenticate, requirePermission('tenants'), async (req, res) => {
  try {
    const { search, soNumber, paymentStatus, categoryId } = req.query;
    const where = ["b.validation_status = 'DISETUJUI'"];
    const params = [];

    if (soNumber && soNumber !== 'ALL' && soNumber.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }
    if (categoryId && categoryId !== 'ALL') {
      where.push('b.category_id = ?');
      params.push(Number(categoryId));
    }
    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(b.so_number LIKE ? OR b.booking_number LIKE ? OR c.full_name LIKE ? OR c.whatsapp_number LIKE ? OR b.destination LIKE ?)');
      params.push(q, q, q, q, q);
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
      where.push('b.payment_status = ?');
      params.push(paymentStatus);
    }

    const [rows] = await pool.query(
      `SELECT
        b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days,
        b.pickup_point, b.destination, b.route, b.passenger_count, b.bus_count, b.backup_units, b.trip_purpose,
        b.driver_name, b.crew_name,
        b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
        b.approved_at, b.created_at,
        c.full_name AS customer_name, c.whatsapp_number, c.address_or_institution,
        cc.name AS category_name, cc.seat_capacity AS category_capacity,
        fu.id AS fleet_unit_id, fu.unit_code, fu.unit_name, fu.plate_number, fu.seat_capacity AS unit_capacity,
        (SELECT GROUP_CONCAT(fu2.unit_name ORDER BY fu2.unit_name SEPARATOR ', ')
         FROM fleet_schedules fs2 JOIN fleet_units fu2 ON fu2.id = fs2.fleet_unit_id
         WHERE fs2.booking_id = b.id AND fs2.status = 'ACTIVE') AS assigned_unit_names,
        (SELECT COUNT(*) FROM fleet_schedules fs3 WHERE fs3.booking_id = b.id AND fs3.status = 'ACTIVE') AS assigned_unit_count,
        (SELECT so.file_path FROM surat_orders so WHERE so.booking_id = b.id AND so.is_current = 1 LIMIT 1) AS current_so_path
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
      WHERE ${where.join(' AND ')}
      ORDER BY b.start_date DESC, b.id DESC`,
      params
    );

    const enriched = rows.map((r) => {
      const backupUnits = normalizeBackupUnits(r.backup_units, r.category_capacity || 48);
      const regularNames = r.assigned_unit_names ? [r.assigned_unit_names] : [];
      const backupNames = backupUnits.map((u) => `${u.unit_name} (Backup)`);
      const combinedNames = [...regularNames, ...backupNames].join(', ');
      return {
        ...r,
        backup_units: backupUnits,
        assigned_unit_names: combinedNames || r.unit_name || r.unit_code || null,
        assigned_unit_count: Number(r.assigned_unit_count || 0) + backupUnits.length,
      };
    });

    res.json(enriched);
  } catch (err) {
    console.error('[Tenants List Error]', err);
    res.status(500).json({ message: 'Gagal memuat data penyewa.' });
  }
});

// Detail tenant (approved booking)
router.get('/:id', authenticate, requirePermission('tenants'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[tenant]] = await pool.query(
      `SELECT
        b.*,
        c.full_name AS customer_name, c.whatsapp_number, c.address_or_institution,
        cc.name AS category_name, cc.seat_capacity AS category_capacity, cc.has_toilet, cc.toilet_label,
        fu.unit_code, fu.unit_name, fu.plate_number, fu.seat_capacity AS unit_capacity, fu.operational_status AS unit_status,
        u.full_name AS approved_by_name
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
      LEFT JOIN users u ON u.id = b.approved_by
      WHERE b.id = ? AND b.validation_status = 'DISETUJUI'`,
      [id]
    );

    if (!tenant) {
      return res.status(404).json({ message: 'Data penyewa tidak ditemukan.' });
    }

    const [[paymentSettings]] = await pool.query('SELECT * FROM payment_settings WHERE booking_id = ?', [id]);
    const [suratOrders] = await pool.query(
      `SELECT so.*, u.full_name AS uploaded_by_name
       FROM surat_orders so
       LEFT JOIN users u ON u.id = so.uploaded_by
       WHERE so.booking_id = ?
       ORDER BY so.version DESC`,
      [id]
    );
    const [payments] = await pool.query(
      `SELECT p.*, ur.full_name AS recorded_by_name, uv.full_name AS verified_by_name,
              pp.file_path AS proof_file_path, pp.file_name AS proof_file_name
       FROM payments p
       LEFT JOIN users ur ON ur.id = p.recorded_by
       LEFT JOIN users uv ON uv.id = p.verified_by
       LEFT JOIN payment_proofs pp ON pp.id = p.proof_id
       WHERE p.booking_id = ?
       ORDER BY p.payment_date DESC, p.created_at DESC`,
      [id]
    );
    const [proofs] = await pool.query(
      `SELECT pp.*, uv.full_name AS verified_by_name
       FROM payment_proofs pp
       LEFT JOIN users uv ON uv.id = pp.verified_by
       WHERE pp.booking_id = ?
       ORDER BY pp.created_at DESC`,
      [id]
    );

    const [assignedUnits] = await pool.query(
      `SELECT fu.id, fu.unit_code, fu.unit_name, fu.plate_number, fu.seat_capacity, fu.operational_status
       FROM fleet_schedules fs
       JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
       WHERE fs.booking_id = ? AND fs.status = 'ACTIVE'
       ORDER BY fu.unit_name ASC`,
      [id]
    );

    const backupUnits = normalizeBackupUnits(tenant.backup_units, tenant.category_capacity || 48);

    res.json({
      ...tenant,
      assigned_units: assignedUnits,
      backup_units: backupUnits,
      payment_settings: paymentSettings || {
        harga_sewa_bus: 'INCLUDE',
        uang_panjar_dp: 'INCLUDE',
        uang_tol: 'TIDAK INCLUDE',
      },
      surat_orders: suratOrders,
      payments,
      proofs,
    });
  } catch (err) {
    console.error('[Tenant Detail Error]', err);
    res.status(500).json({ message: 'Gagal memuat detail penyewa.' });
  }
});

// Update driver & crew
router.put('/:id/crew', authenticate, requirePermission('tenants'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { driver_name, crew_name } = req.body;
    const [[booking]] = await pool.query('SELECT booking_number FROM bookings WHERE id = ?', [id]);
    if (!booking) return res.status(404).json({ message: 'Data penyewa tidak ditemukan.' });

    await pool.query(
      'UPDATE bookings SET driver_name = ?, crew_name = ? WHERE id = ?',
      [driver_name?.trim() || null, crew_name?.trim() || null, id]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_CREW',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Memperbarui driver (${driver_name || '-'}) dan kru (${crew_name || '-'}) pada ${booking.booking_number}.`,
    });

    res.json({ message: 'Data driver dan kru berhasil disimpan.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal menyimpan data driver dan kru.' });
  }
});

// Update operational schedule (start_date / end_date / total_days) by Admin or Marketing
router.put('/:id/schedule', authenticate, requirePermission('tenants'), async (req, res) => {
  const id = Number(req.params.id);
  const { start_date, end_date, reason } = req.body;
  const totalDays = calculateTotalDays(start_date, end_date);
  if (!start_date || !end_date || totalDays <= 0) {
    return res.status(400).json({ message: 'Tanggal selesai harus sama atau lebih besar dari tanggal mulai.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[booking]] = await conn.query(
      `SELECT * FROM bookings WHERE id = ? AND validation_status = 'DISETUJUI' FOR UPDATE`,
      [id]
    );
    if (!booking) {
      await conn.rollback();
      return res.status(404).json({ message: 'Data penyewa tidak ditemukan.' });
    }

    const [activeScheds] = await conn.query(
      `SELECT fleet_unit_id FROM fleet_schedules WHERE booking_id = ? AND status = 'ACTIVE'`,
      [id]
    );
    const unitIds = [...new Set(activeScheds.map((s) => s.fleet_unit_id).filter(Boolean))];

    if (unitIds.length > 0) {
      const [conflicts] = await conn.query(
        `SELECT fs.id, fu.unit_name, b.booking_number, b.so_number, fs.start_date, fs.end_date
         FROM fleet_schedules fs
         JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
         JOIN bookings b ON b.id = fs.booking_id
         WHERE fs.fleet_unit_id IN (?)
           AND fs.status = 'ACTIVE'
           AND fs.booking_id <> ?
           AND fs.start_date <= ?
           AND fs.end_date >= ?`,
        [unitIds, id, end_date, start_date]
      );
      if (conflicts.length > 0) {
        await conn.rollback();
        const c = conflicts[0];
        return res.status(409).json({
          message: `Jadwal bentrok: Unit ${c.unit_name} sudah terpakai oleh ${c.so_number || c.booking_number} (${c.start_date} s.d. ${c.end_date}).`,
        });
      }
    }

    await conn.query(
      'UPDATE bookings SET start_date = ?, end_date = ?, total_days = ? WHERE id = ?',
      [start_date, end_date, totalDays, id]
    );

    if (unitIds.length > 0) {
      await conn.query(
        `UPDATE fleet_schedules SET start_date = ?, end_date = ? WHERE booking_id = ? AND status = 'ACTIVE'`,
        [start_date, end_date, id]
      );
    }

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_SCHEDULE',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Mengubah jadwal ${booking.so_number || booking.booking_number} dari ${booking.start_date} s.d. ${booking.end_date} menjadi ${start_date} s.d. ${end_date} (${totalDays} hari). Alasan: ${reason?.trim() || '-'}`,
    });

    await conn.commit();
    res.json({
      message: `Jadwal berhasil diperbarui menjadi ${start_date} s.d. ${end_date} (${totalDays} hari).`,
      start_date,
      end_date,
      total_days: totalDays,
    });
  } catch (err) {
    await conn.rollback();
    console.error('[Update Schedule Error]', err);
    res.status(500).json({ message: 'Gagal memperbarui jadwal penyewaan.' });
  } finally {
    conn.release();
  }
});

// Swap / replace assigned fleet units (supports PO TAM units + ad-hoc backup units that never enter Data Armada)
router.put('/:id/fleet-unit', authenticate, requirePermission('tenants'), async (req, res) => {
  const id = Number(req.params.id);
  const { category_id, fleet_unit_id, fleet_unit_ids, backup_units, reason } = req.body;

  let selectedIds = [];
  if (Array.isArray(fleet_unit_ids)) {
    selectedIds = fleet_unit_ids.map(Number).filter((n) => n > 0);
  } else if (fleet_unit_id) {
    selectedIds = [Number(fleet_unit_id)];
  }
  selectedIds = [...new Set(selectedIds)];

  const backupUnits = normalizeBackupUnits(backup_units, 48);

  if (selectedIds.length === 0 && backupUnits.length === 0) {
    return res.status(400).json({ message: 'Minimal 1 unit armada (unit PO TAM atau unit backup) wajib dipilih.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [[booking]] = await conn.query(
      `SELECT b.*
       FROM bookings b
       WHERE b.id = ? AND b.validation_status = 'DISETUJUI' FOR UPDATE`,
      [id]
    );
    if (!booking) {
      await conn.rollback();
      return res.status(404).json({ message: 'Data penyewa tidak ditemukan.' });
    }

    const effectiveCategoryId = category_id ? Number(category_id) : booking.category_id;
    let newUnits = [];

    if (selectedIds.length > 0) {
      const [rows] = await conn.query(
        'SELECT * FROM fleet_units WHERE id IN (?) ORDER BY id ASC FOR UPDATE',
        [selectedIds]
      );
      newUnits = rows;
      if (newUnits.length !== selectedIds.length) {
        await conn.rollback();
        return res.status(404).json({ message: 'Sebagian unit armada pengganti tidak ditemukan.' });
      }

      for (const u of newUnits) {
        if (u.category_id !== effectiveCategoryId) {
          await conn.rollback();
          return res.status(400).json({ message: `Unit ${u.unit_name} tidak sesuai dengan kategori katalog yang dipilih.` });
        }
        if (u.operational_status === 'MAINTENANCE') {
          await conn.rollback();
          return res.status(409).json({ message: `Unit ${u.unit_name} (${u.plate_number}) sedang MAINTENANCE dan tidak dapat dipilih.` });
        }
      }

      // Check schedule conflicts on the new units (excluding this booking)
      const [conflicts] = await conn.query(
        `SELECT fs.id, fu.unit_name, b.booking_number, b.so_number, fs.start_date, fs.end_date
         FROM fleet_schedules fs
         JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
         JOIN bookings b ON b.id = fs.booking_id
         WHERE fs.fleet_unit_id IN (?)
           AND fs.status = 'ACTIVE'
           AND fs.booking_id <> ?
           AND fs.start_date <= ?
           AND fs.end_date >= ?`,
        [selectedIds, id, booking.end_date, booking.start_date]
      );
      if (conflicts.length > 0) {
        await conn.rollback();
        const c = conflicts[0];
        return res.status(409).json({
          message: `Unit ${c.unit_name} bentrok jadwal dengan ${c.so_number || c.booking_number} (${c.start_date} s.d. ${c.end_date}).`,
        });
      }
    }

    // Release old schedules and insert active schedules for regular PO TAM units only
    await conn.query(
      `UPDATE fleet_schedules SET status = 'RELEASED', notes = ? WHERE booking_id = ? AND status = 'ACTIVE'`,
      [reason?.trim() || 'Penggantian unit armada oleh admin/marketing', id]
    );

    for (const u of newUnits) {
      await conn.query(
        `INSERT INTO fleet_schedules (fleet_unit_id, booking_id, start_date, end_date, status, notes, created_by)
         VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`,
        [u.id, id, booking.start_date, booking.end_date, reason?.trim() || 'Penetapan unit armada', req.user.id]
      );
    }

    const totalBusCount = newUnits.length + backupUnits.length;
    await conn.query(
      'UPDATE bookings SET category_id = ?, fleet_unit_id = ?, bus_count = ?, backup_units = ? WHERE id = ?',
      [
        effectiveCategoryId,
        newUnits[0]?.id || null,
        totalBusCount,
        backupUnits.length ? JSON.stringify(backupUnits) : null,
        id,
      ]
    );

    const regularSummary = newUnits.map((u) => `${u.unit_name} (${u.plate_number})`);
    const backupSummary = backupUnits.map((u) => `${u.unit_name} [Backup${u.plate_number ? ` - ${u.plate_number}` : ''}]`);
    const summary = [...regularSummary, ...backupSummary].join(', ');
    const shortNames = [...newUnits.map((u) => u.unit_name), ...backupUnits.map((u) => `${u.unit_name} (Backup)`)].join(', ');

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'SWAP_FLEET_UNIT',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Memperbarui unit armada ${booking.so_number || booking.booking_number} menjadi ${totalBusCount} unit: ${summary}. Alasan: ${reason?.trim() || '-'}`,
    });

    await conn.commit();
    res.json({ message: `Unit armada berhasil diperbarui (${totalBusCount} unit: ${shortNames}).` });
  } catch (err) {
    await conn.rollback();
    console.error('[Swap Fleet Unit Error]', err);
    res.status(500).json({ message: 'Gagal mengganti unit armada.' });
  } finally {
    conn.release();
  }
});

// Upload or replace SO (maintains full document version history)
router.post('/:id/so', authenticate, requirePermission('can_upload_so'), uploadSO.single('so_file'), async (req, res) => {
  const id = Number(req.params.id);
  if (!req.file) {
    return res.status(400).json({ message: 'File dokumen SO (JPG/PNG/PDF) wajib diunggah.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[booking]] = await conn.query('SELECT booking_number FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!booking) {
      await conn.rollback();
      return res.status(404).json({ message: 'Data penyewa tidak ditemukan.' });
    }

    const [[verRow]] = await conn.query(
      'SELECT COALESCE(MAX(version), 0) AS max_ver FROM surat_orders WHERE booking_id = ?',
      [id]
    );
    const nextVersion = Number(verRow.max_ver) + 1;

    await conn.query('UPDATE surat_orders SET is_current = 0 WHERE booking_id = ?', [id]);
    const filePath = `/uploads/so/${req.file.filename}`;
    await conn.query(
      `INSERT INTO surat_orders (booking_id, file_path, file_name, file_type, version, is_current, notes, uploaded_by)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      [id, filePath, req.file.originalname, req.file.mimetype, nextVersion, req.body.notes?.trim() || null, req.user.id]
    );

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPLOAD_SO',
      entityType: 'surat_order',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Mengunggah dokumen SO versi ${nextVersion} (${req.file.originalname}) untuk ${booking.booking_number}.`,
    });

    await conn.commit();
    res.status(201).json({ message: `Dokumen SO versi ${nextVersion} berhasil diunggah.` });
  } catch (err) {
    await conn.rollback();
    console.error('[SO Upload Error]', err);
    res.status(500).json({ message: 'Gagal mengunggah dokumen SO.' });
  } finally {
    conn.release();
  }
});

export default router;
