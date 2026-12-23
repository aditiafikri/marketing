import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { logActivity, recalculateBookingPayment } from '../utils/helpers.js';

const router = express.Router();

// List approved bookings with their payment settings & payment history
router.get('/', authenticate, requirePermission('payments'), async (req, res) => {
  try {
    const { search, soNumber, paymentStatus, uangTol } = req.query;
    const where = ["b.validation_status = 'DISETUJUI'"];
    const params = [];

    if (soNumber && soNumber !== 'ALL' && soNumber.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }
    if (uangTol && uangTol !== 'ALL') {
      where.push("COALESCE(ps.uang_tol, 'TIDAK INCLUDE') = ?");
      params.push(uangTol);
    }

    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(b.so_number LIKE ? OR b.booking_number LIKE ? OR c.full_name LIKE ? OR c.whatsapp_number LIKE ?)');
      params.push(q, q, q, q);
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
      where.push('b.payment_status = ?');
      params.push(paymentStatus);
    }

    const [rows] = await pool.query(
      `SELECT
        b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days, b.destination,
        b.backup_units,
        b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
        c.full_name AS customer_name, c.whatsapp_number,
        cc.name AS category_name,
        fu.unit_code, fu.unit_name, fu.plate_number,
        (SELECT GROUP_CONCAT(fu2.unit_name ORDER BY fu2.unit_name SEPARATOR ', ')
         FROM fleet_schedules fs2 JOIN fleet_units fu2 ON fu2.id = fs2.fleet_unit_id
         WHERE fs2.booking_id = b.id AND fs2.status = 'ACTIVE') AS assigned_unit_names,
        COALESCE(ps.harga_sewa_bus, 'INCLUDE') AS harga_sewa_bus,
        COALESCE(ps.uang_panjar_dp, 'INCLUDE') AS uang_panjar_dp,
        COALESCE(ps.uang_tol, 'TIDAK INCLUDE') AS uang_tol,
        (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.booking_id = b.id AND p.payment_type = 'DP') AS total_dp
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
      LEFT JOIN payment_settings ps ON ps.booking_id = b.id
      WHERE ${where.join(' AND ')}
      ORDER BY b.start_date DESC, b.id DESC`,
      params
    );

    const [allPayments] = await pool.query(
      `SELECT p.*, ur.full_name AS recorded_by_name, uv.full_name AS verified_by_name,
              pp.file_path AS proof_file_path, pp.file_name AS proof_file_name
       FROM payments p
       LEFT JOIN users ur ON ur.id = p.recorded_by
       LEFT JOIN users uv ON uv.id = p.verified_by
       LEFT JOIN payment_proofs pp ON pp.id = p.proof_id
       ORDER BY p.payment_date DESC, p.created_at DESC`
    );

    const grouped = rows.map((r) => {
      let backupUnits = [];
      if (r.backup_units) {
        try {
          const parsed = typeof r.backup_units === 'string' ? JSON.parse(r.backup_units) : r.backup_units;
          if (Array.isArray(parsed)) backupUnits = parsed.filter((u) => u?.unit_name);
        } catch {
          backupUnits = [];
        }
      }
      const backupLabel = backupUnits.map((u) => `${u.unit_name} (Backup)`).join(', ');
      const combinedName = [r.assigned_unit_names || r.unit_name, backupLabel].filter(Boolean).join(', ');
      return {
        ...r,
        unit_name: combinedName || r.unit_name || '-',
        payments: allPayments.filter((p) => p.booking_id === r.id),
      };
    });

    res.json(grouped);
  } catch (err) {
    console.error('[Payments List Error]', err);
    res.status(500).json({ message: 'Gagal memuat data pembayaran.' });
  }
});

// Update total rental price + Uang Tol INCLUDE / TIDAK INCLUDE setting
router.put('/:bookingId/settings', authenticate, requirePermission('payments'), async (req, res) => {
  const bookingId = Number(req.params.bookingId);
  const {
    total_rental_price,
    harga_sewa_bus = 'INCLUDE',
    uang_panjar_dp = 'INCLUDE',
    uang_tol,
  } = req.body;

  const validToggle = (v) => (v === 'INCLUDE' || v === 'TIDAK INCLUDE' ? v : null);
  const hSewa = validToggle(harga_sewa_bus) || 'INCLUDE';
  const uDp = validToggle(uang_panjar_dp) || 'INCLUDE';
  const uTol = validToggle(uang_tol);

  if (!uTol) {
    return res.status(400).json({ message: 'Pilihan Uang Tol hanya boleh INCLUDE atau TIDAK INCLUDE.' });
  }

  const price = Number(total_rental_price || 0);
  if (price < 0) {
    return res.status(400).json({ message: 'Total harga sewa tidak boleh negatif.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[booking]] = await conn.query('SELECT booking_number, so_number, total_days FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
    if (!booking) {
      await conn.rollback();
      return res.status(404).json({ message: 'Booking tidak ditemukan.' });
    }

    await conn.query('UPDATE bookings SET total_rental_price = ? WHERE id = ?', [price, bookingId]);
    await conn.query(
      `INSERT INTO payment_settings (booking_id, harga_sewa_bus, uang_panjar_dp, uang_tol, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         harga_sewa_bus = VALUES(harga_sewa_bus),
         uang_panjar_dp = VALUES(uang_panjar_dp),
         uang_tol = VALUES(uang_tol),
         updated_by = VALUES(updated_by)`,
      [bookingId, hSewa, uDp, uTol, req.user.id]
    );

    const calc = await recalculateBookingPayment(conn, bookingId);
    const perDay = booking.total_days > 0 ? Math.round(price / booking.total_days) : price;

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_PAYMENT_SETTINGS',
      entityType: 'payment_settings',
      entityId: bookingId,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Mengatur biaya ${booking.so_number || booking.booking_number}: Total Rp${price.toLocaleString('id-ID')} (${booking.total_days} hari @ Rp${perDay.toLocaleString('id-ID')}/hari), Uang Tol: ${uTol}. Status: ${calc.paymentStatus}.`,
    });

    await conn.commit();
    res.json({ message: 'Pengaturan biaya sewa dan Uang Tol berhasil disimpan.', summary: calc });
  } catch (err) {
    await conn.rollback();
    console.error('[Payment Settings Error]', err);
    res.status(500).json({ message: 'Gagal menyimpan pengaturan biaya.' });
  } finally {
    conn.release();
  }
});

// Record a verified payment directly
router.post('/:bookingId/record', authenticate, requirePermission('payments'), async (req, res) => {
  const bookingId = Number(req.params.bookingId);
  const { payment_type = 'DP', amount, payment_date, notes } = req.body;
  const numAmount = Number(amount);

  if (!numAmount || numAmount <= 0 || !payment_date) {
    return res.status(400).json({ message: 'Nominal pembayaran (> 0) dan tanggal pembayaran wajib diisi.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[booking]] = await conn.query('SELECT booking_number FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
    if (!booking) {
      await conn.rollback();
      return res.status(404).json({ message: 'Booking tidak ditemukan.' });
    }

    await conn.query(
      `INSERT INTO payments (booking_id, payment_type, amount, payment_date, notes, recorded_by, verified_by, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [bookingId, payment_type, numAmount, payment_date, notes?.trim() || null, req.user.id, req.user.id]
    );

    const calc = await recalculateBookingPayment(conn, bookingId);

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'RECORD_PAYMENT',
      entityType: 'payment',
      entityId: bookingId,
      bookingNumber: booking.booking_number,
      description: `Mencatat pembayaran ${payment_type} sebesar Rp${numAmount.toLocaleString('id-ID')} untuk ${booking.booking_number}. Status pembayaran: ${calc.paymentStatus}.`,
    });

    await conn.commit();
    res.status(201).json({ message: 'Pembayaran berhasil dicatat.', summary: calc });
  } catch (err) {
    await conn.rollback();
    console.error('[Record Payment Error]', err);
    res.status(500).json({ message: 'Gagal mencatat pembayaran.' });
  } finally {
    conn.release();
  }
});

// Delete a payment record (admin correction)
router.delete('/entry/:paymentId', authenticate, requirePermission('can_verify_payment'), async (req, res) => {
  const paymentId = Number(req.params.paymentId);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[pay]] = await conn.query('SELECT * FROM payments WHERE id = ? FOR UPDATE', [paymentId]);
    if (!pay) {
      await conn.rollback();
      return res.status(404).json({ message: 'Transaksi pembayaran tidak ditemukan.' });
    }
    const [[booking]] = await conn.query('SELECT booking_number FROM bookings WHERE id = ?', [pay.booking_id]);

    await conn.query('DELETE FROM payments WHERE id = ?', [paymentId]);
    if (pay.proof_id) {
      await conn.query(
        `UPDATE payment_proofs SET verification_status = 'MENUNGGU VERIFIKASI', verified_by = NULL, verified_at = NULL WHERE id = ?`,
        [pay.proof_id]
      );
    }

    const calc = await recalculateBookingPayment(conn, pay.booking_id);

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'DELETE_PAYMENT',
      entityType: 'payment',
      entityId: paymentId,
      bookingNumber: booking?.booking_number || null,
      description: `Menghapus catatan pembayaran Rp${Number(pay.amount).toLocaleString('id-ID')} pada ${booking?.booking_number}. Status kini: ${calc?.paymentStatus}.`,
    });

    await conn.commit();
    res.json({ message: 'Catatan pembayaran dihapus dan status diperbarui.' });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ message: 'Gagal menghapus catatan pembayaran.' });
  } finally {
    conn.release();
  }
});

export default router;
