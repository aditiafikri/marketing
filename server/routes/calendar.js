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
      `SELECT fu.*, cc.name AS category_name
       FROM fleet_units fu
       JOIN catalog_categories cc ON cc.id = fu.category_id
       ${unitWhere.length ? 'WHERE ' + unitWhere.join(' AND ') : ''}
       ORDER BY fu.unit_code ASC`,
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
        b.booking_number, b.so_number, b.destination, b.pickup_point, b.total_days, b.passenger_count,
        b.payment_status, b.driver_name, b.crew_name,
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

    res.json({ units, schedules, pendingBookings });
  } catch (err) {
    console.error('[Calendar Error]', err);
    res.status(500).json({ message: 'Gagal memuat kalender armada.' });
  }
});

export default router;
