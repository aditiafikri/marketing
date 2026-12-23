import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';

const router = express.Router();

router.get('/', authenticate, requirePermission('calendar'), async (req, res) => {
  try {
    const { startDate, endDate, categoryId, unitId } = req.query;

    const unitWhere = [];
    const unitParams = [];
    if (categoryId && categoryId !== 'ALL') {
      unitWhere.push('fu.category_id = ?');
      unitParams.push(Number(categoryId));
    }
    if (unitId && unitId !== 'ALL') {
      unitWhere.push('fu.id = ?');
      unitParams.push(Number(unitId));
    }

    const [units] = await pool.query(
      `SELECT fu.*, cc.name AS category_name, cc.sort_order AS category_sort_order
       FROM fleet_units fu
       JOIN catalog_categories cc ON cc.id = fu.category_id
       ${unitWhere.length ? 'WHERE ' + unitWhere.join(' AND ') : ''}
       ORDER BY cc.sort_order ASC, fu.unit_name ASC`,
      unitParams
    );

    const schedWhere = ["fs.status = 'ACTIVE'"];
    const schedParams = [];
    if (startDate && endDate) {
      schedWhere.push('fs.start_date <= ? AND fs.end_date >= ?');
      schedParams.push(endDate, startDate);
    }

    const [schedules] = await pool.query(
      `SELECT
        fs.*,
        b.booking_number, b.so_number, b.destination, b.pickup_point, b.route, b.total_days, b.passenger_count,
        b.payment_status, b.driver_name, b.crew_name,
        b.total_rental_price, b.total_paid, b.remaining_amount,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.payment_type = 'DP'), 0) AS total_dp,
        c.full_name AS customer_name, c.whatsapp_number,
        fu.unit_code, fu.unit_name, fu.plate_number,
        cc.name AS category_name
       FROM fleet_schedules fs
       JOIN bookings b ON b.id = fs.booking_id
       JOIN customers c ON c.id = b.customer_id
       JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
       JOIN catalog_categories cc ON cc.id = fu.category_id
       WHERE ${schedWhere.join(' AND ')}
       ORDER BY fs.start_date ASC`,
      schedParams
    );

    // Backup / temporary additional units (NOT in fleet_units)
    const backupWhere = ["b.validation_status = 'DISETUJUI'", 'b.backup_units IS NOT NULL', "b.backup_units <> ''"];
    const backupParams = [];
    if (startDate && endDate) {
      backupWhere.push('b.start_date <= ? AND b.end_date >= ?');
      backupParams.push(endDate, startDate);
    }
    if (categoryId && categoryId !== 'ALL') {
      backupWhere.push('b.category_id = ?');
      backupParams.push(Number(categoryId));
    }

    const [backupRows] = await pool.query(
      `SELECT
        b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.destination, b.pickup_point, b.route,
        b.total_days, b.passenger_count, b.payment_status, b.driver_name, b.crew_name,
        b.total_rental_price, b.total_paid, b.remaining_amount, b.backup_units,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.payment_type = 'DP'), 0) AS total_dp,
        c.full_name AS customer_name, c.whatsapp_number,
        cc.name AS category_name
       FROM bookings b
       JOIN customers c ON c.id = b.customer_id
       JOIN catalog_categories cc ON cc.id = b.category_id
       WHERE ${backupWhere.join(' AND ')}
       ORDER BY b.start_date ASC`,
      backupParams
    );

    const backupSchedules = [];
    for (const b of backupRows) {
      let arr = [];
      try {
        arr = typeof b.backup_units === 'string' ? JSON.parse(b.backup_units) : b.backup_units;
      } catch {
        arr = [];
      }
      if (!Array.isArray(arr)) continue;
      arr.forEach((u, idx) => {
        if (!u?.unit_name) return;
        backupSchedules.push({
          id: `backup-${b.id}-${idx}`,
          booking_id: b.id,
          backup_key: String(u.unit_name).trim().toUpperCase(),
          unit_name: String(u.unit_name).trim(),
          plate_number: String(u.plate_number || '').trim().toUpperCase(),
          seat_capacity: Number(u.seat_capacity || 48),
          is_backup: true,
          start_date: b.start_date,
          end_date: b.end_date,
          booking_number: b.booking_number,
          so_number: b.so_number,
          destination: b.destination,
          pickup_point: b.pickup_point,
          route: b.route,
          total_days: b.total_days,
          passenger_count: b.passenger_count,
          payment_status: b.payment_status,
          driver_name: b.driver_name,
          crew_name: b.crew_name,
          total_rental_price: b.total_rental_price,
          total_paid: b.total_paid,
          remaining_amount: b.remaining_amount,
          total_dp: b.total_dp,
          customer_name: b.customer_name,
          whatsapp_number: b.whatsapp_number,
          category_name: b.category_name,
        });
      });
    }

    // Pending confirmation bookings (Yellow indicator — not locking fleet yet)
    const pendingWhere = ["b.validation_status IN ('BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL')"];
    const pendingParams = [];
    if (startDate && endDate) {
      pendingWhere.push('b.start_date <= ? AND b.end_date >= ?');
      pendingParams.push(endDate, startDate);
    }

    const [pendingBookings] = await pool.query(
      `SELECT
        b.id, b.booking_number, b.start_date, b.end_date, b.total_days, b.destination,
        b.passenger_count, b.category_id, b.validation_status,
        c.full_name AS customer_name, c.whatsapp_number,
        cc.name AS category_name
       FROM bookings b
       JOIN customers c ON c.id = b.customer_id
       JOIN catalog_categories cc ON cc.id = b.category_id
       WHERE ${pendingWhere.join(' AND ')}
       ORDER BY b.start_date ASC`,
      pendingParams
    );

    res.json({ units, schedules, backupSchedules, pendingBookings });
  } catch (err) {
    console.error('[Calendar Error]', err);
    res.status(500).json({ message: 'Gagal memuat kalender armada.' });
  }
});

export default router;
