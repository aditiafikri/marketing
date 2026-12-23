import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { uploadProof } from '../middleware/upload.js';
import { logActivity, recalculateBookingPayment } from '../utils/helpers.js';

const router = express.Router();

// List all payment proofs (from both consumer & marketing)
router.get('/', authenticate, requirePermission('proofs'), async (req, res) => {
  try {
    const { status, source, search, soNumber, bookingId, paymentType } = req.query;
    const where = [];
    const params = [];

    if (bookingId && bookingId !== 'ALL') {
      where.push('pp.booking_id = ?');
      params.push(Number(bookingId));
    }
    if (paymentType && paymentType !== 'ALL') {
      where.push('pp.payment_type = ?');
      params.push(paymentType);
    }
    if (soNumber && soNumber !== 'ALL' && soNumber.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }

    if (status && status !== 'ALL') {
      where.push('pp.verification_status = ?');
      params.push(status);
    }
    if (source && source !== 'ALL') {
      where.push('pp.source = ?');
      params.push(source);
    }
    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(b.so_number LIKE ? OR b.booking_number LIKE ? OR c.full_name LIKE ? OR pp.sender_name LIKE ?)');
      params.push(q, q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT
        pp.*,
        b.booking_number, b.so_number, b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status, b.validation_status,
        c.full_name AS customer_name, c.whatsapp_number,
        uv.full_name AS verified_by_name,
        uu.full_name AS uploaded_by_name
       FROM payment_proofs pp
       JOIN bookings b ON b.id = pp.booking_id
       JOIN customers c ON c.id = b.customer_id
       LEFT JOIN users uv ON uv.id = pp.verified_by
       LEFT JOIN users uu ON uu.id = pp.uploaded_by
       ${whereSql}
       ORDER BY pp.created_at DESC`,
      params
    );

    res.json(rows);
  } catch (err) {
    console.error('[Proofs List Error]', err);
    res.status(500).json({ message: 'Gagal memuat data bukti transfer.' });
  }
});

// Marketing manual upload of payment proof
router.post('/', authenticate, requirePermission('proofs'), uploadProof.single('proof_file'), async (req, res) => {
  try {
    const {
      booking_id,
      payment_type = 'DP',
      transfer_amount,
      transfer_date,
      sender_name,
      destination_account,
      notes,
    } = req.body;

    if (!booking_id || !req.file) {
      return res.status(400).json({ message: 'Nomor booking dan gambar bukti transfer (JPG/PNG) wajib diisi.' });
    }

    const [[booking]] = await pool.query('SELECT id, booking_number FROM bookings WHERE id = ?', [Number(booking_id)]);
    if (!booking) return res.status(404).json({ message: 'Booking tidak ditemukan.' });

    const filePath = `/uploads/proofs/${req.file.filename}`;
    const parsedAmt = transfer_amount ? Number(transfer_amount) : null;

    const [result] = await pool.query(
      `INSERT INTO payment_proofs
       (booking_id, source, payment_type, transfer_amount, transfer_date, sender_name, destination_account,
        file_path, file_name, notes, verification_status, uploaded_by)
       VALUES (?, 'MARKETING', ?, ?, ?, ?, ?, ?, ?, ?, 'MENUNGGU VERIFIKASI', ?)`,
      [
        booking.id,
        payment_type,
        Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : null,
        transfer_date || null,
        sender_name?.trim() || null,
        destination_account?.trim() || null,
        filePath,
        req.file.originalname,
        notes?.trim() || null,
        req.user.id,
      ]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPLOAD_PROOF',
      entityType: 'payment_proof',
      entityId: result.insertId,
      bookingNumber: booking.booking_number,
      description: `Mengunggah bukti transfer manual (${payment_type}) untuk ${booking.booking_number}${parsedAmt ? ` senilai Rp${parsedAmt.toLocaleString('id-ID')}` : ''}.`,
    });

    res.status(201).json({ id: result.insertId, message: 'Bukti transfer berhasil diunggah dan menunggu verifikasi.' });
  } catch (err) {
    console.error('[Proof Upload Error]', err);
    res.status(500).json({ message: 'Gagal mengunggah bukti transfer.' });
  }
});

// Replace proof image if wrong
router.put('/:id/replace', authenticate, requirePermission('proofs'), uploadProof.single('proof_file'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!req.file) {
      return res.status(400).json({ message: 'File gambar bukti transfer baru wajib diunggah.' });
    }
    const [[existing]] = await pool.query(
      `SELECT pp.*, b.booking_number FROM payment_proofs pp JOIN bookings b ON b.id = pp.booking_id WHERE pp.id = ?`,
      [id]
    );
    if (!existing) return res.status(404).json({ message: 'Bukti transfer tidak ditemukan.' });

    const filePath = `/uploads/proofs/${req.file.filename}`;
    await pool.query(
      'UPDATE payment_proofs SET file_path = ?, file_name = ? WHERE id = ?',
      [filePath, req.file.originalname, id]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'REPLACE_PROOF',
      entityType: 'payment_proof',
      entityId: id,
      bookingNumber: existing.booking_number,
      description: `Mengganti gambar bukti transfer #${id} untuk ${existing.booking_number}.`,
    });

    res.json({ file_path: filePath, message: 'Gambar bukti transfer berhasil diganti.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal mengganti gambar bukti transfer.' });
  }
});

// Verify or reject a payment proof
router.post('/:id/verify', authenticate, requirePermission('can_verify_payment'), async (req, res) => {
  const id = Number(req.params.id);
  const { status, verified_amount, payment_type, payment_date, rejection_reason } = req.body;

  if (!['DIVERIFIKASI', 'DITOLAK'].includes(status)) {
    return res.status(400).json({ message: 'Status verifikasi harus DIVERIFIKASI atau DITOLAK.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[proof]] = await conn.query(
      `SELECT pp.*, b.booking_number
       FROM payment_proofs pp
       JOIN bookings b ON b.id = pp.booking_id
       WHERE pp.id = ? FOR UPDATE`,
      [id]
    );

    if (!proof) {
      await conn.rollback();
      return res.status(404).json({ message: 'Bukti transfer tidak ditemukan.' });
    }

    if (proof.verification_status === 'DIVERIFIKASI') {
      await conn.rollback();
      return res.status(400).json({ message: 'Bukti transfer ini sudah diverifikasi sebelumnya.' });
    }

    if (status === 'DITOLAK') {
      if (!rejection_reason?.trim()) {
        await conn.rollback();
        return res.status(400).json({ message: 'Alasan penolakan bukti transfer wajib diisi.' });
      }
      await conn.query(
        `UPDATE payment_proofs
         SET verification_status = 'DITOLAK', rejection_reason = ?, verified_by = ?, verified_at = NOW()
         WHERE id = ?`,
        [rejection_reason.trim(), req.user.id, id]
      );

      await logActivity(conn, {
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'REJECT_PROOF',
        entityType: 'payment_proof',
        entityId: id,
        bookingNumber: proof.booking_number,
        description: `Menolak bukti transfer #${id} untuk ${proof.booking_number}. Alasan: ${rejection_reason.trim()}`,
      });

      await conn.commit();
      return res.json({ message: 'Bukti transfer telah ditolak dan tidak dimasukkan ke perhitungan pembayaran.' });
    }

    // DIVERIFIKASI -> must have valid nominal > 0
    const finalAmount = Number(verified_amount ?? proof.transfer_amount ?? 0);
    if (!finalAmount || finalAmount <= 0) {
      await conn.rollback();
      return res.status(400).json({ message: 'Nominal transfer terverifikasi wajib diisi (> 0) sebelum menyetujui bukti.' });
    }

    const finalType = payment_type || proof.payment_type || 'DP';
    const finalDate = payment_date || proof.transfer_date || new Date().toISOString().slice(0, 10);

    await conn.query(
      `UPDATE payment_proofs
       SET verification_status = 'DIVERIFIKASI',
           transfer_amount = ?,
           payment_type = ?,
           transfer_date = ?,
           rejection_reason = NULL,
           verified_by = ?,
           verified_at = NOW()
       WHERE id = ?`,
      [finalAmount, finalType, finalDate, req.user.id, id]
    );

    // Insert verified payment entry
    await conn.query(
      `INSERT INTO payments (booking_id, proof_id, payment_type, amount, payment_date, notes, recorded_by, verified_by, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        proof.booking_id,
        id,
        finalType,
        finalAmount,
        finalDate,
        proof.notes || `Verifikasi bukti transfer #${id}`,
        proof.uploaded_by || req.user.id,
        req.user.id,
      ]
    );

    const calc = await recalculateBookingPayment(conn, proof.booking_id);

    await logActivity(conn, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'VERIFY_PROOF',
      entityType: 'payment_proof',
      entityId: id,
      bookingNumber: proof.booking_number,
      description: `Memverifikasi bukti transfer #${id} (${finalType}) sebesar Rp${finalAmount.toLocaleString('id-ID')} untuk ${proof.booking_number}. Status pembayaran otomatis: ${calc.paymentStatus}.`,
    });

    await conn.commit();
    res.json({
      message: `Bukti transfer berhasil diverifikasi. Status pembayaran kini ${calc.paymentStatus}.`,
      summary: calc,
    });
  } catch (err) {
    await conn.rollback();
    console.error('[Verify Proof Error]', err);
    res.status(500).json({ message: 'Gagal memverifikasi bukti transfer.' });
  } finally {
    conn.release();
  }
});

export default router;
