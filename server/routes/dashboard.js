import express from 'express';
import pool from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';

const router = express.Router();

router.get('/dashboard', authenticate, async (_req, res) => {
  try {
    // 1. Booking & tenant counts
    const [[bookingStats]] = await pool.query(`
      SELECT
        COUNT(*) AS total_booking,
        SUM(CASE WHEN validation_status = 'BARU' THEN 1 ELSE 0 END) AS booking_baru,
        SUM(CASE WHEN validation_status IN ('BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL') THEN 1 ELSE 0 END) AS menunggu_validasi,
        SUM(CASE WHEN validation_status = 'DISETUJUI' THEN 1 ELSE 0 END) AS booking_disetujui,
        SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_rental_price ELSE 0 END) AS total_pendapatan,
        SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_paid ELSE 0 END) AS total_pembayaran,
        SUM(CASE WHEN validation_status = 'DISETUJUI' THEN remaining_amount ELSE 0 END) AS total_sisa_tagihan
      FROM bookings
    `);

    const [[dpRow]] = await pool.query(`
      SELECT COALESCE(SUM(p.amount), 0) AS total_dp
      FROM payments p
      JOIN bookings b ON b.id = p.booking_id
      WHERE p.payment_type = 'DP' AND b.validation_status = 'DISETUJUI'
    `);

    // 2. Fleet counts
    const [[fleetStats]] = await pool.query(`
      SELECT
        COUNT(*) AS total_armada,
        SUM(CASE WHEN operational_status = 'READY' THEN 1 ELSE 0 END) AS armada_ready,
        SUM(CASE WHEN operational_status = 'BEROPERASIONAL' THEN 1 ELSE 0 END) AS armada_beroperasional,
        SUM(CASE WHEN operational_status = 'MAINTENANCE' THEN 1 ELSE 0 END) AS armada_maintenance
      FROM fleet_units
    `);

    // 3. Latest bookings
    const [latestBookings] = await pool.query(`
      SELECT
        b.id, b.booking_number, b.so_number, b.created_at, b.start_date, b.end_date, b.total_days,
        b.destination, b.payment_status, b.validation_status,
        c.full_name AS customer_name, c.whatsapp_number,
        cc.name AS category_name
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      ORDER BY b.created_at DESC
      LIMIT 10
    `);

    // 4. Monthly bookings, revenue, operational days (last 12 months)
    const [monthlyRows] = await pool.query(`
      SELECT
        DATE_FORMAT(start_date, '%Y-%m') AS ym,
        DATE_FORMAT(start_date, '%b %Y') AS label,
        COUNT(*) AS total_booking,
        SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_rental_price ELSE 0 END) AS pendapatan,
        SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_days ELSE 0 END) AS hari_operasional
      FROM bookings
      GROUP BY ym, label
      ORDER BY ym ASC
      LIMIT 12
    `);

    // 5. Rentals by category
    const [categoryRows] = await pool.query(`
      SELECT
        cc.name AS category_name,
        COUNT(b.id) AS total_sewa,
        COALESCE(SUM(CASE WHEN b.validation_status = 'DISETUJUI' THEN b.total_days ELSE 0 END), 0) AS total_hari
      FROM catalog_categories cc
      LEFT JOIN bookings b ON b.category_id = cc.id
      GROUP BY cc.id, cc.name
      ORDER BY total_sewa DESC, cc.sort_order ASC
    `);

    // 6. Payment status distribution (approved tenants)
    const [paymentDist] = await pool.query(`
      SELECT payment_status AS status, COUNT(*) AS count
      FROM bookings
      WHERE validation_status = 'DISETUJUI'
      GROUP BY payment_status
    `);

    res.json({
      stats: {
        total_booking: Number(bookingStats.total_booking || 0),
        booking_baru: Number(bookingStats.booking_baru || 0),
        menunggu_validasi: Number(bookingStats.menunggu_validasi || 0),
        booking_disetujui: Number(bookingStats.booking_disetujui || 0),
        total_penyewa: Number(bookingStats.booking_disetujui || 0),
        total_armada: Number(fleetStats.total_armada || 0),
        armada_ready: Number(fleetStats.armada_ready || 0),
        armada_beroperasional: Number(fleetStats.armada_beroperasional || 0),
        armada_maintenance: Number(fleetStats.armada_maintenance || 0),
        total_pendapatan: Number(bookingStats.total_pendapatan || 0),
        total_dp_diterima: Number(dpRow.total_dp || 0),
        total_pembayaran: Number(bookingStats.total_pembayaran || 0),
        total_sisa_tagihan: Number(bookingStats.total_sisa_tagihan || 0),
      },
      latestBookings,
      charts: {
        monthly: monthlyRows.map((r) => ({
          ym: r.ym,
          label: r.label,
          total_booking: Number(r.total_booking || 0),
          pendapatan: Number(r.pendapatan || 0),
          hari_operasional: Number(r.hari_operasional || 0),
        })),
        byCategory: categoryRows.map((r) => ({
          name: r.category_name.replace(' (NON TOILET)', '').replace(' (TOILET)', ' (T)'),
          fullName: r.category_name,
          total_sewa: Number(r.total_sewa || 0),
          total_hari: Number(r.total_hari || 0),
        })),
        paymentStatus: ['BELUM PANJAR', 'SUDAH PANJAR', 'LUNAS'].map((st) => ({
          status: st,
          count: Number(paymentDist.find((p) => p.status === st)?.count || 0),
        })),
      },
    });
  } catch (err) {
    console.error('[Dashboard Error]', err);
    res.status(500).json({ message: 'Gagal memuat data dashboard.' });
  }
});

router.get('/notifications', authenticate, async (_req, res) => {
  try {
    const notifications = [];

    // 1. Booking baru masuk
    const [newBookings] = await pool.query(`
      SELECT b.id, b.booking_number, b.created_at, c.full_name
      FROM bookings b JOIN customers c ON c.id = b.customer_id
      WHERE b.validation_status = 'BARU'
      ORDER BY b.created_at DESC LIMIT 8
    `);
    for (const b of newBookings) {
      notifications.push({
        id: `new-booking-${b.id}`,
        type: 'BOOKING_BARU',
        title: `Booking Baru ${b.booking_number}`,
        message: `Permintaan baru dari ${b.full_name} menunggu validasi.`,
        link: '/admin/bookings',
        created_at: b.created_at,
      });
    }

    // 2. Bukti transfer menunggu verifikasi
    const [pendingProofs] = await pool.query(`
      SELECT pp.id, pp.transfer_amount, pp.created_at, b.booking_number, c.full_name
      FROM payment_proofs pp
      JOIN bookings b ON b.id = pp.booking_id
      JOIN customers c ON c.id = b.customer_id
      WHERE pp.verification_status = 'MENUNGGU VERIFIKASI'
      ORDER BY pp.created_at DESC LIMIT 8
    `);
    for (const p of pendingProofs) {
      notifications.push({
        id: `proof-${p.id}`,
        type: 'BUKTI_TRANSFER',
        title: `Bukti Transfer Menunggu Verifikasi`,
        message: `${p.booking_number} (${p.full_name}) mengunggah bukti transfer.`,
        link: '/admin/proofs',
        created_at: p.created_at,
      });
    }

    // 3. Jadwal armada berdekatan (selisih <= 1 hari antar jadwal aktif pada unit yang sama)
    const [tightSchedules] = await pool.query(`
      SELECT s1.id, fu.unit_code, s1.end_date AS prev_end, s2.start_date AS next_start
      FROM fleet_schedules s1
      JOIN fleet_schedules s2
        ON s1.fleet_unit_id = s2.fleet_unit_id
       AND s1.id <> s2.id
       AND s1.status = 'ACTIVE' AND s2.status = 'ACTIVE'
       AND DATEDIFF(s2.start_date, s1.end_date) BETWEEN 0 AND 1
      JOIN fleet_units fu ON fu.id = s1.fleet_unit_id
      WHERE s2.start_date >= CURDATE()
      LIMIT 5
    `);
    for (const ts of tightSchedules) {
      notifications.push({
        id: `tight-${ts.id}-${ts.next_start}`,
        type: 'JADWAL_DEKAT',
        title: `Jadwal Armada Berdekatan (${ts.unit_code})`,
        message: `Unit ${ts.unit_code} selesai ${ts.prev_end} dan langsung dijadwalkan lagi ${ts.next_start}.`,
        link: '/admin/calendar',
        created_at: new Date().toISOString(),
      });
    }

    // 4. Tagihan belum lunas
    const [unpaid] = await pool.query(`
      SELECT b.id, b.booking_number, b.remaining_amount, b.start_date, c.full_name
      FROM bookings b JOIN customers c ON c.id = b.customer_id
      WHERE b.validation_status = 'DISETUJUI' AND b.payment_status <> 'LUNAS'
      ORDER BY b.start_date ASC LIMIT 6
    `);
    for (const u of unpaid) {
      notifications.push({
        id: `unpaid-${u.id}`,
        type: 'TAGIHAN_BELUM_LUNAS',
        title: `Tagihan Belum Lunas (${u.booking_number})`,
        message: `${u.full_name} — keberangkatan ${u.start_date}.`,
        link: '/admin/payments',
        created_at: new Date().toISOString(),
      });
    }

    const [[badgeRow]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM bookings WHERE validation_status IN ('BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL')) AS pending_bookings,
        (SELECT COUNT(*) FROM payment_proofs WHERE verification_status = 'MENUNGGU VERIFIKASI') AS pending_proofs
    `);

    res.json({
      count: notifications.length,
      items: notifications,
      sidebarCounts: {
        pending_bookings: Number(badgeRow.pending_bookings || 0),
        pending_proofs: Number(badgeRow.pending_proofs || 0),
      },
    });
  } catch (err) {
    console.error('[Notifications Error]', err);
    res.status(500).json({ message: 'Gagal memuat notifikasi.' });
  }
});

export default router;
