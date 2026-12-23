import express from 'express';
import pool from '../db/pool.js';
import { uploadProof } from '../middleware/upload.js';
import { calculateTotalDays, generateBookingNumber, logActivity } from '../utils/helpers.js';

const router = express.Router();

// Public catalog ONLY — never exposes plate numbers or internal operational status
router.get('/catalog', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT cc.id, cc.name, cc.seat_capacity, cc.has_toilet, cc.toilet_label, cc.description, cc.photo_url, cc.gallery_photos,
              (SELECT COUNT(*) FROM fleet_units fu WHERE fu.category_id = cc.id) AS unit_count
       FROM catalog_categories cc
       WHERE cc.is_active = 1
       ORDER BY cc.sort_order ASC, cc.id ASC`
    );
    const parsed = rows.map((r) => {
      let gallery = [];
      if (r.gallery_photos) {
        try {
          const arr = typeof r.gallery_photos === 'string' ? JSON.parse(r.gallery_photos) : r.gallery_photos;
          if (Array.isArray(arr)) {
            gallery = arr
              .map((item) => {
                if (typeof item === 'string') return { url: item, label: 'Foto Interior', category: 'interior' };
                if (!item?.url) return null;
                const category =
                  item.category === 'exterior' || item.category === 'interior'
                    ? item.category
                    : /eksterior|exterior/i.test(item.label || '')
                    ? 'exterior'
                    : 'interior';
                return {
                  url: item.url,
                  label: item.label || (category === 'exterior' ? 'Eksterior Bus' : 'Interior Kabin'),
                  category,
                };
              })
              .filter(Boolean);
          }
        } catch {
          gallery = [];
        }
      }
      return { ...r, gallery_photos: gallery };
    });
    res.json(parsed);
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat katalog armada.' });
  }
});

// Public showcase of fleet units belonging to a selected catalog category (excludes internal status & plates)
router.get('/catalog/:id/units', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[category]] = await pool.query(
      `SELECT id, name, seat_capacity, has_toilet, toilet_label, description, photo_url
       FROM catalog_categories
       WHERE id = ? AND is_active = 1`,
      [id]
    );
    if (!category) {
      return res.status(404).json({ message: 'Kategori katalog tidak ditemukan.' });
    }

    const [units] = await pool.query(
      `SELECT id, unit_name, seat_capacity, photo_url, notes
       FROM fleet_units
       WHERE category_id = ?
       ORDER BY unit_name ASC`,
      [id]
    );

    res.json({ category, units });
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat daftar armada untuk kategori ini.' });
  }
});

// Public company contact & bank settings
router.get('/settings', async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT setting_key, setting_value FROM app_settings');
    const settings = Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value]));
    res.json(settings);
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat informasi kontak.' });
  }
});

// Public tracking endpoint: check booking status by booking_number or so_number
router.get('/track', async (req, res) => {
  try {
    const code = (req.query.code || '').trim();
    if (!code) {
      return res.status(400).json({ message: 'Masukkan Kode Booking atau Nomor SO.' });
    }

    const [[row]] = await pool.query(
      `SELECT
        b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days,
        b.pickup_point, b.destination, b.passenger_count, b.bus_count,
        b.validation_status, b.rejection_reason,
        b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
        b.created_at, b.approved_at,
        c.full_name AS customer_name,
        cc.name AS category_name, cc.seat_capacity,
        (SELECT COUNT(*) FROM fleet_schedules fs WHERE fs.booking_id = b.id AND fs.status = 'ACTIVE') AS assigned_unit_count,
        (SELECT pp.verification_status FROM payment_proofs pp WHERE pp.booking_id = b.id ORDER BY pp.created_at DESC LIMIT 1) AS latest_proof_status
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      WHERE b.booking_number = ? OR b.so_number = ?
      LIMIT 1`,
      [code, code]
    );

    if (!row) {
      return res.status(404).json({ message: `Kode "${code}" tidak ditemukan. Periksa kembali nomor booking atau nomor SO Anda.` });
    }

    res.json(row);
  } catch (err) {
    console.error('[Public Track Error]', err);
    res.status(500).json({ message: 'Gagal memeriksa status pemesanan.' });
  }
});

// Public consumer booking submission (with optional payment proof upload)
router.post('/bookings', uploadProof.single('payment_proof'), async (req, res) => {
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
    bus_count,
    category_id,
    trip_purpose,
    notes,
    transfer_amount,
    transfer_date,
    payment_notes,
  } = req.body;

  if (!full_name?.trim() || !whatsapp_number?.trim() || !start_date || !end_date || !pickup_point?.trim() || !destination?.trim() || !category_id) {
    return res.status(400).json({ message: 'Mohon lengkapi seluruh data wajib pada formulir pemesanan.' });
  }

  const totalDays = calculateTotalDays(start_date, end_date);
  if (totalDays <= 0) {
    return res.status(400).json({ message: 'Tanggal selesai harus sama atau lebih besar dari tanggal mulai.' });
  }

  const pax = Number(passenger_count || 0);
  if (pax <= 0) {
    return res.status(400).json({ message: 'Jumlah penumpang harus lebih dari 0.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Verify category exists and is active
    const [[cat]] = await conn.query(
      'SELECT id, name, seat_capacity FROM catalog_categories WHERE id = ? AND is_active = 1',
      [Number(category_id)]
    );
    if (!cat) {
      await conn.rollback();
      return res.status(400).json({ message: 'Kategori bus yang dipilih tidak tersedia.' });
    }

    const autoBusCount = Math.max(1, Math.ceil(pax / Number(cat.seat_capacity || 1)));
    const parsedBusCount = Number(bus_count || 0);
    const busCount = parsedBusCount >= 1 ? parsedBusCount : autoBusCount;

    // Create customer record
    const [custResult] = await conn.query(
      `INSERT INTO customers (full_name, whatsapp_number, address_or_institution)
       VALUES (?, ?, ?)`,
      [full_name.trim(), whatsapp_number.trim(), address_or_institution?.trim() || null]
    );
    const customerId = custResult.insertId;

    const bookingNumber = await generateBookingNumber(conn);

    // Insert booking (payment_status ALWAYS starts as 'BELUM PANJAR' until verified by admin)
    const [bookingResult] = await conn.query(
      `INSERT INTO bookings
       (booking_number, customer_id, category_id, start_date, end_date, total_days,
        pickup_point, destination, route, passenger_count, bus_count, trip_purpose, notes,
        validation_status, payment_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BARU', 'BELUM PANJAR')`,
      [
        bookingNumber,
        customerId,
        cat.id,
        start_date,
        end_date,
        totalDays,
        pickup_point.trim(),
        destination.trim(),
        route?.trim() || null,
        pax,
        busCount,
        trip_purpose?.trim() || null,
        notes?.trim() || null,
      ]
    );
    const bookingId = bookingResult.insertId;

    // Default payment settings (3 components strictly INCLUDE / TIDAK INCLUDE)
    await conn.query(
      `INSERT INTO payment_settings (booking_id, harga_sewa_bus, uang_panjar_dp, uang_tol)
       VALUES (?, 'INCLUDE', 'INCLUDE', 'TIDAK INCLUDE')`,
      [bookingId]
    );

    // Optional consumer payment proof
    let proofUploaded = false;
    if (req.file) {
      proofUploaded = true;
      const filePath = `/uploads/proofs/${req.file.filename}`;
      const parsedAmount = transfer_amount ? Number(transfer_amount) : null;
      await conn.query(
        `INSERT INTO payment_proofs
         (booking_id, source, payment_type, transfer_amount, transfer_date, sender_name, file_path, file_name, notes, verification_status)
         VALUES (?, 'CONSUMER', 'DP', ?, ?, ?, ?, ?, ?, 'MENUNGGU VERIFIKASI')`,
        [
          bookingId,
          Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : null,
          transfer_date || null,
          full_name.trim(),
          filePath,
          req.file.originalname,
          payment_notes?.trim() || null,
        ]
      );
    }

    await logActivity(conn, {
      userId: null,
      userName: full_name.trim(),
      action: 'CREATE_BOOKING',
      entityType: 'booking',
      entityId: bookingId,
      bookingNumber,
      description: `Permintaan booking baru dari konsumen ${full_name.trim()} (${cat.name}, ${totalDays} hari)${proofUploaded ? ' beserta unggahan bukti transfer (menunggu verifikasi)' : ''}.`,
    });

    await conn.commit();

    res.status(201).json({
      booking_id: bookingId,
      booking_number: bookingNumber,
      total_days: totalDays,
      bus_count: busCount,
      category_name: cat.name,
      proof_uploaded: proofUploaded,
      message:
        'Permintaan pemesanan Anda telah diterima. Tim marketing PO TAM akan melakukan pengecekan jadwal dan menghubungi Anda untuk konfirmasi lebih lanjut. Pemesanan belum dianggap dikonfirmasi sebelum mendapatkan persetujuan dari pihak PO TAM.',
    });
  } catch (err) {
    await conn.rollback();
    console.error('[Public Booking Error]', err);
    res.status(500).json({ message: 'Terjadi kesalahan saat menyimpan permintaan pemesanan.' });
  } finally {
    conn.release();
  }
});

export default router;
