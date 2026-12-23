import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { uploadSO } from '../middleware/upload.js';
import { calculateTotalDays, logActivity, recalculateBookingPayment } from '../utils/helpers.js';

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

// List incoming bookings (only non-ACC bookings by default; approved bookings move to Data Penyewa)
router.get('/', authenticate, requirePermission('bookings'), async (req, res) => {
  try {
    const { search, soNumber, startDate, endDate, paymentStatus, validationStatus, includeApproved } = req.query;
    const where = includeApproved === '1' ? [] : ["b.validation_status NOT IN ('DISETUJUI', 'DIBATALKAN')"];
    const params = [];

    if (soNumber?.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }

    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(b.so_number LIKE ? OR b.booking_number LIKE ? OR c.full_name LIKE ? OR c.whatsapp_number LIKE ?)');
      params.push(q, q, q, q);
    }
    if (startDate) {
      where.push('b.start_date >= ?');
      params.push(startDate);
    }
    if (endDate) {
      where.push('b.end_date <= ?');
      params.push(endDate);
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
      where.push('b.payment_status = ?');
      params.push(paymentStatus);
    }
    if (validationStatus && validationStatus !== 'ALL') {
      where.push('b.validation_status = ?');
      params.push(validationStatus);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [rows] = await pool.query(
      `SELECT
        b.*,
        c.full_name AS customer_name,
        c.whatsapp_number,
        c.address_or_institution,
        cc.name AS category_name,
        cc.seat_capacity AS category_capacity,
        fu.unit_code,
        fu.unit_name,
        fu.plate_number,
        (SELECT pp.file_path FROM payment_proofs pp WHERE pp.booking_id = b.id ORDER BY pp.created_at DESC LIMIT 1) AS latest_proof_path,
        (SELECT pp.transfer_amount FROM payment_proofs pp WHERE pp.booking_id = b.id ORDER BY pp.created_at DESC LIMIT 1) AS latest_proof_amount,
        (SELECT pp.verification_status FROM payment_proofs pp WHERE pp.booking_id = b.id ORDER BY pp.created_at DESC LIMIT 1) AS latest_proof_status,
        (SELECT COUNT(*) FROM payment_proofs pp WHERE pp.booking_id = b.id) AS proof_count
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
      ${whereSql}
      ORDER BY b.created_at DESC`,
      params
    );

    res.json(rows);
  } catch (err) {
    console.error('[Bookings List Error]', err);
    res.status(500).json({ message: 'Gagal memuat data booking masuk.' });
  }
});

// Detail single booking
router.get('/:id', authenticate, requirePermission('bookings'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[booking]] = await pool.query(
      `SELECT
        b.*,
        c.full_name AS customer_name,
        c.whatsapp_number,
        c.address_or_institution,
        cc.name AS category_name,
        cc.seat_capacity AS category_capacity,
        cc.toilet_label,
        fu.unit_code,
        fu.unit_name,
        fu.plate_number,
        fu.seat_capacity AS unit_capacity,
        u.full_name AS approved_by_name
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
      LEFT JOIN users u ON u.id = b.approved_by
      WHERE b.id = ?`,
      [id]
    );

    if (!booking) {
      return res.status(404).json({ message: 'Data booking tidak ditemukan.' });
    }

    const [[paymentSettings]] = await pool.query(
      'SELECT * FROM payment_settings WHERE booking_id = ?',
      [id]
    );
    const [proofs] = await pool.query(
      `SELECT pp.*, uv.full_name AS verified_by_name, uu.full_name AS uploaded_by_name
       FROM payment_proofs pp
       LEFT JOIN users uv ON uv.id = pp.verified_by
       LEFT JOIN users uu ON uu.id = pp.uploaded_by
       WHERE pp.booking_id = ?
       ORDER BY pp.created_at DESC`,
      [id]
    );
    const [payments] = await pool.query(
      `SELECT p.*, ur.full_name AS recorded_by_name, uv.full_name AS verified_by_name
       FROM payments p
       LEFT JOIN users ur ON ur.id = p.recorded_by
       LEFT JOIN users uv ON uv.id = p.verified_by
       WHERE p.booking_id = ?
       ORDER BY p.payment_date DESC, p.created_at DESC`,
      [id]
    );
    const [suratOrders] = await pool.query(
      `SELECT so.*, u.full_name AS uploaded_by_name
       FROM surat_orders so
       LEFT JOIN users u ON u.id = so.uploaded_by
       WHERE so.booking_id = ?
       ORDER BY so.version DESC`,
      [id]
    );

    res.json({
      ...booking,
      payment_settings: paymentSettings || {
        harga_sewa_bus: 'INCLUDE',
        uang_panjar_dp: 'INCLUDE',
        uang_tol: 'TIDAK INCLUDE',
      },
      proofs,
      payments,
      surat_orders: suratOrders,
    });
  } catch (err) {
    console.error('[Booking Detail Error]', err);
    res.status(500).json({ message: 'Gagal memuat detail booking.' });
  }
});

// Edit booking info if customer requested changes
router.put('/:id', authenticate, requirePermission('bookings'), async (req, res) => {
  const id = Number(req.params.id);
  const {
    full_name,
    whatsapp_number,
    address_or_institution,
    start_date,
    end_date,
    pickup_point,
    destination,
    route,
    passenger_count,
    category_id,
    trip_purpose,
    notes,
  } = req.body;

  const totalDays = calculateTotalDays(start_date, end_date);
  if (totalDays <= 0) {
    return res.status(400).json({ message: 'Tanggal selesai harus sama atau lebih besar dari tanggal mulai.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[existing]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!existing) {
      await conn.rollback();
      return res.status(404).json({ message: 'Booking tidak ditemukan.' });
    }

    await conn.query(
      `UPDATE customers SET full_name = ?, whatsapp_number = ?, address_or_institution = ? WHERE id = ?`,
      [full_name, whatsapp_number, address_or_institution || null, existing.customer_id]
    );

    await conn.query(
      `UPDATE bookings
       SET start_date = ?, end_date = ?, total_days = ?, pickup_point = ?, destination = ?,
           route = ?, passenger_count = ?, category_id = ?, trip_purpose = ?, notes = ?
       WHERE id = ?`,
      [
        start_date,
        end_date,
        totalDays,
        pickup_point,
        destination,
        route || null,
        Number(passenger_count),
        Number(category_id),
        trip_purpose || null,
        notes || null,
        id,
      ]
    );

    // If approved, also update active schedule dates after checking overlap
    if (existing.validation_status === 'DISETUJUI' && existing.fleet_unit_id) {
      const [conflicts] = await conn.query(
        `SELECT id FROM fleet_schedules
         WHERE fleet_unit_id = ? AND status = 'ACTIVE' AND booking_id <> ?
           AND start_date <= ? AND end_date >= ?`,
        [existing.fleet_unit_id, id, end_date, start_date]
      );
      if (conflicts.length > 0) {
        await conn.rollback();
        return res.status(409).json({ message: 'Perubahan tanggal bentrok dengan jadwal armada yang sudah ada.' });
      }
      await conn.query(
        `UPDATE fleet_schedules SET start_date = ?, end_date = ? WHERE booking_id = ? AND status = 'ACTIVE'`,
        [start_date, end_date, id]
      );
    }

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: existing.booking_number,
      description: `Memperbarui data booking ${existing.booking_number} (${start_date} s.d. ${end_date}, ${totalDays} hari).`,
    });

    await conn.commit();
    res.json({ message: 'Data booking berhasil diperbarui.' });
  } catch (err) {
    await conn.rollback();
    console.error('[Booking Update Error]', err);
    res.status(500).json({ message: 'Gagal memperbarui data booking.' });
  } finally {
    conn.release();
  }
});

// Check available fleet units for a booking's date range & category (supports optional categoryId override)
router.get('/:id/available-units', authenticate, requirePermission('bookings'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const overrideCatId = req.query.categoryId ? Number(req.query.categoryId) : null;

    const [[booking]] = await pool.query('SELECT * FROM bookings WHERE id = ?', [id]);
    if (!booking) {
      return res.status(404).json({ message: 'Booking tidak ditemukan.' });
    }

    const targetCategoryId = overrideCatId || booking.category_id;

    const [units] = await pool.query(
      `SELECT fu.*, cc.name AS category_name
       FROM fleet_units fu
       JOIN catalog_categories cc ON cc.id = fu.category_id
       WHERE fu.category_id = ?
       ORDER BY fu.unit_code ASC`,
      [targetCategoryId]
    );

    const [activeSchedules] = await pool.query(
      `SELECT fs.*, b.booking_number, c.full_name AS customer_name
       FROM fleet_schedules fs
       JOIN bookings b ON b.id = fs.booking_id
       JOIN customers c ON c.id = b.customer_id
       WHERE fs.status = 'ACTIVE' AND fs.booking_id <> ?`,
      [id]
    );

    const result = units.map((u) => {
      const unitScheds = activeSchedules.filter((s) => s.fleet_unit_id === u.id);
      const overlapping = unitScheds.filter(
        (s) => s.start_date <= booking.end_date && s.end_date >= booking.start_date
      );
      const adjacent = unitScheds.filter((s) => {
        if (overlapping.includes(s)) return false;
        const d1 = Math.abs((new Date(s.start_date) - new Date(booking.end_date)) / 86400000);
        const d2 = Math.abs((new Date(booking.start_date) - new Date(s.end_date)) / 86400000);
        return d1 <= 1 || d2 <= 1;
      });

      let available = true;
      let reason = 'Tersedia pada tanggal ini';

      if (u.operational_status === 'MAINTENANCE') {
        available = false;
        reason = 'Armada sedang MAINTENANCE (tidak dapat dipilih)';
      } else if (overlapping.length > 0) {
        available = false;
        const c = overlapping[0];
        reason = `Bentrok jadwal dengan ${c.booking_number} (${c.start_date} s.d. ${c.end_date})`;
      } else if (adjacent.length > 0) {
        reason = `Tersedia — catatan: jadwal berdekatan dengan ${adjacent[0].booking_number} (perhatikan waktu persiapan)`;
      }

      return {
        ...u,
        available,
        reason,
        has_turnaround_warning: adjacent.length > 0,
      };
    });

    res.json(result);
  } catch (err) {
    console.error('[Available Units Error]', err);
    res.status(500).json({ message: 'Gagal memeriksa ketersediaan armada.' });
  }
});

// Manual SO number input/update by Marketing or Super Admin
router.patch('/:id/so-number', authenticate, requirePermission('bookings'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const soNumber = (req.body.so_number || '').trim();
    if (!soNumber) {
      return res.status(400).json({ message: 'Nomor SO wajib diisi.' });
    }

    const [[booking]] = await pool.query('SELECT id, booking_number, so_number FROM bookings WHERE id = ?', [id]);
    if (!booking) return res.status(404).json({ message: 'Booking tidak ditemukan.' });

    const [dup] = await pool.query('SELECT id FROM bookings WHERE so_number = ? AND id <> ?', [soNumber, id]);
    if (dup.length > 0) {
      return res.status(409).json({ message: `Nomor SO "${soNumber}" sudah digunakan pada booking lain.` });
    }

    await pool.query('UPDATE bookings SET so_number = ? WHERE id = ?', [soNumber, id]);

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_SO_NUMBER',
      entityType: 'booking',
      entityId: id,
      bookingNumber: soNumber,
      description: `Mengisi/memperbarui Nomor SO manual menjadi "${soNumber}" (Ref: ${booking.booking_number}).`,
    });

    res.json({ so_number: soNumber, message: `Nomor SO berhasil disimpan: ${soNumber}` });
  } catch (err) {
    console.error('[Update SO Number Error]', err);
    res.status(500).json({ message: 'Gagal menyimpan Nomor SO.' });
  }
});

// Mark booking as Menunggu Pemeriksaan
router.post('/:id/status', authenticate, requirePermission('bookings'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { validation_status } = req.body;
    if (!['BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL'].includes(validation_status)) {
      return res.status(400).json({ message: 'Status validasi tidak valid.' });
    }
    const [[booking]] = await pool.query('SELECT booking_number FROM bookings WHERE id = ?', [id]);
    if (!booking) return res.status(404).json({ message: 'Booking tidak ditemukan.' });

    await pool.query('UPDATE bookings SET validation_status = ? WHERE id = ?', [validation_status, id]);
    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_VALIDATION_STATUS',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Mengubah status validasi internal ${booking.booking_number} menjadi ${validation_status}.`,
    });
    res.json({ message: 'Status validasi berhasil diperbarui.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal memperbarui status validasi.' });
  }
});

// ACC / Approve booking with atomic DB-level multi-bus fleet conflict lock + initial SO + payment settings
router.post('/:id/approve', authenticate, requirePermission('can_approve_booking'), uploadSO.single('so_file'), async (req, res) => {
  const id = Number(req.params.id);
  const {
    so_number,
    category_id,
    fleet_unit_id,
    fleet_unit_ids,
    backup_units,
    driver_name,
    crew_name,
    total_rental_price,
    harga_sewa_bus = 'INCLUDE',
    uang_panjar_dp = 'INCLUDE',
    uang_tol = 'TIDAK INCLUDE',
    so_notes,
  } = req.body;

  // Support both multi-bus (fleet_unit_ids) and single-bus (fleet_unit_id)
  let selectedIds = [];
  if (fleet_unit_ids) {
    try {
      const parsed = typeof fleet_unit_ids === 'string' ? JSON.parse(fleet_unit_ids) : fleet_unit_ids;
      if (Array.isArray(parsed)) selectedIds = parsed.map(Number).filter((n) => n > 0);
    } catch {
      selectedIds = String(fleet_unit_ids)
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => n > 0);
    }
  } else if (fleet_unit_id) {
    selectedIds = [Number(fleet_unit_id)];
  }
  selectedIds = [...new Set(selectedIds)];

  const backupUnits = normalizeBackupUnits(backup_units, 48);

  if (selectedIds.length === 0 && backupUnits.length === 0) {
    return res.status(400).json({ message: 'Minimal 1 unit armada (unit PO TAM atau unit backup) wajib dipilih saat menyetujui booking.' });
  }

  const validToggle = (v) => (v === 'INCLUDE' || v === 'TIDAK INCLUDE' ? v : 'TIDAK INCLUDE');
  const rentalPrice = Number(total_rental_price || 0);
  if (rentalPrice < 0) {
    return res.status(400).json({ message: 'Harga sewa bus tidak boleh negatif.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Lock booking row
    const [[booking]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!booking) {
      await conn.rollback();
      return res.status(404).json({ message: 'Data booking tidak ditemukan.' });
    }
    if (booking.validation_status === 'DISETUJUI') {
      await conn.rollback();
      return res.status(400).json({ message: 'Booking ini sudah disetujui sebelumnya.' });
    }

    const effectiveCategoryId = category_id ? Number(category_id) : booking.category_id;
    let units = [];

    if (selectedIds.length > 0) {
      // Lock all selected fleet unit rows to prevent concurrent double-booking
      const [rows] = await conn.query(
        'SELECT * FROM fleet_units WHERE id IN (?) ORDER BY id ASC FOR UPDATE',
        [selectedIds]
      );
      units = rows;
      if (units.length !== selectedIds.length) {
        await conn.rollback();
        return res.status(404).json({ message: 'Sebagian unit armada tidak ditemukan.' });
      }

      for (const unit of units) {
        if (unit.category_id !== effectiveCategoryId) {
          await conn.rollback();
          return res.status(400).json({ message: `Unit ${unit.unit_name} tidak sesuai dengan kategori katalog yang dipilih.` });
        }
        if (unit.operational_status === 'MAINTENANCE') {
          await conn.rollback();
          return res.status(409).json({ message: `Unit ${unit.unit_name} sedang MAINTENANCE dan tidak dapat dipilih.` });
        }
      }

      // Check overlapping active schedules in DB across all selected units
      const [conflicts] = await conn.query(
        `SELECT fs.id, fu.unit_name, b.booking_number, b.so_number, fs.start_date, fs.end_date
         FROM fleet_schedules fs
         JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
         JOIN bookings b ON b.id = fs.booking_id
         WHERE fs.fleet_unit_id IN (?)
           AND fs.status = 'ACTIVE'
           AND fs.start_date <= ?
           AND fs.end_date >= ?`,
        [selectedIds, booking.end_date, booking.start_date]
      );

      if (conflicts.length > 0) {
        await conn.rollback();
        const c = conflicts[0];
        return res.status(409).json({
          message: `Gagal ACC: Unit ${c.unit_name} bentrok jadwal dengan ${c.so_number || c.booking_number} (${c.start_date} s.d. ${c.end_date}).`,
        });
      }
    }

    const finalSoNumber = so_number?.trim() || booking.so_number || null;
    if (finalSoNumber) {
      const [dupSo] = await conn.query('SELECT id FROM bookings WHERE so_number = ? AND id <> ?', [finalSoNumber, id]);
      if (dupSo.length > 0) {
        await conn.rollback();
        return res.status(409).json({ message: `Nomor SO "${finalSoNumber}" sudah digunakan pada booking lain.` });
      }
    }

    const totalBusCount = units.length + backupUnits.length;

    // Approve booking
    await conn.query(
      `UPDATE bookings
       SET validation_status = 'DISETUJUI',
           so_number = ?,
           category_id = ?,
           fleet_unit_id = ?,
           bus_count = ?,
           backup_units = ?,
           driver_name = ?,
           crew_name = ?,
           total_rental_price = ?,
           approved_by = ?,
           approved_at = NOW(),
           rejection_reason = NULL
       WHERE id = ?`,
      [
        finalSoNumber,
        effectiveCategoryId,
        units[0]?.id || null,
        totalBusCount,
        backupUnits.length ? JSON.stringify(backupUnits) : null,
        driver_name?.trim() || null,
        crew_name?.trim() || null,
        rentalPrice,
        req.user.id,
        id,
      ]
    );

    // Lock fleet schedule for EVERY selected regular PO TAM unit (backup units do NOT enter Data Armada)
    for (const unit of units) {
      await conn.query(
        `INSERT INTO fleet_schedules (fleet_unit_id, booking_id, start_date, end_date, status, created_by)
         VALUES (?, ?, ?, ?, 'ACTIVE', ?)`,
        [unit.id, id, booking.start_date, booking.end_date, req.user.id]
      );
    }

    const unitNamesSummary = [
      ...units.map((u) => `${u.unit_name} (${u.plate_number})`),
      ...backupUnits.map((u) => `${u.unit_name} [Backup${u.plate_number ? ` - ${u.plate_number}` : ''}]`),
    ].join(', ');

    // Upsert payment settings (strictly 3 components)
    await conn.query(
      `INSERT INTO payment_settings (booking_id, harga_sewa_bus, uang_panjar_dp, uang_tol, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         harga_sewa_bus = VALUES(harga_sewa_bus),
         uang_panjar_dp = VALUES(uang_panjar_dp),
         uang_tol = VALUES(uang_tol),
         updated_by = VALUES(updated_by)`,
      [id, validToggle(harga_sewa_bus), validToggle(uang_panjar_dp), validToggle(uang_tol), req.user.id]
    );

    // Initial SO upload if provided
    if (req.file) {
      const filePath = `/uploads/so/${req.file.filename}`;
      await conn.query('UPDATE surat_orders SET is_current = 0 WHERE booking_id = ?', [id]);
      await conn.query(
        `INSERT INTO surat_orders (booking_id, file_path, file_name, file_type, version, is_current, notes, uploaded_by)
         VALUES (?, ?, ?, ?, 1, 1, ?, ?)`,
        [id, filePath, req.file.originalname, req.file.mimetype, so_notes?.trim() || 'SO awal saat ACC booking', req.user.id]
      );
    }

    // Recalculate payment status
    await recalculateBookingPayment(conn, id);

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'APPROVE_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: finalSoNumber || booking.booking_number,
      description: `Menyetujui (ACC) booking ${finalSoNumber || booking.booking_number}, menetapkan ${totalBusCount} armada: ${unitNamesSummary}, harga sewa Rp${rentalPrice.toLocaleString('id-ID')}${req.file ? ', dan mengunggah dokumen SO' : ''}.`,
    });

    await conn.commit();
    res.json({ message: `Booking ${finalSoNumber || booking.booking_number} berhasil di-ACC (${totalBusCount} armada ditetapkan).` });
  } catch (err) {
    await conn.rollback();
    console.error('[Approve Booking Error]', err);
    res.status(500).json({ message: 'Gagal menyetujui booking.' });
  } finally {
    conn.release();
  }
});

// Reject booking (reason required)
router.post('/:id/reject', authenticate, requirePermission('can_approve_booking'), async (req, res) => {
  const id = Number(req.params.id);
  const { rejection_reason } = req.body;
  if (!rejection_reason?.trim()) {
    return res.status(400).json({ message: 'Alasan penolakan wajib diisi.' });
  }

  try {
    const [[booking]] = await pool.query('SELECT booking_number FROM bookings WHERE id = ?', [id]);
    if (!booking) return res.status(404).json({ message: 'Booking tidak ditemukan.' });

    await pool.query(
      `UPDATE bookings SET validation_status = 'DITOLAK', rejection_reason = ? WHERE id = ?`,
      [rejection_reason.trim(), id]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'REJECT_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Menolak booking ${booking.booking_number}. Alasan: ${rejection_reason.trim()}`,
    });

    res.json({ message: 'Booking telah ditolak.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal menolak booking.' });
  }
});

// Cancel an approved booking and release fleet schedule
router.post('/:id/cancel-approval', authenticate, requirePermission('can_approve_booking'), async (req, res) => {
  const id = Number(req.params.id);
  const { reason } = req.body;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[booking]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!booking) {
      await conn.rollback();
      return res.status(404).json({ message: 'Booking tidak ditemukan.' });
    }

    await conn.query(
      `UPDATE fleet_schedules SET status = 'RELEASED', notes = ? WHERE booking_id = ? AND status = 'ACTIVE'`,
      [reason?.trim() || 'Dibatalkan oleh admin', id]
    );

    await conn.query(
      `UPDATE bookings SET validation_status = 'DIBATALKAN', rejection_reason = ? WHERE id = ?`,
      [reason?.trim() || 'Pembatalan penyewaan dikonfirmasi admin', id]
    );

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'CANCEL_APPROVED_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Membatalkan penyewaan ${booking.so_number || booking.booking_number} (status di Laporan: PEMBATALAN) dan melepaskan jadwal armada. Alasan: ${reason?.trim() || '-'}`,
    });

    await conn.commit();
    res.json({ message: 'Penyewaan dibatalkan, jadwal armada dilepaskan, dan data tetap tercatat di Laporan dengan status PEMBATALAN.' });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ message: 'Gagal membatalkan penyewaan.' });
  } finally {
    conn.release();
  }
});

export default router;
