import express from 'express';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';

const router = express.Router();

router.get('/', authenticate, requirePermission('reports'), async (req, res) => {
  try {
    const {
      period = 'all',
      startDate,
      endDate,
      soNumber,
      customerName,
      fleetUnitId,
      categoryId,
      paymentStatus,
    } = req.query;

    const where = ["b.validation_status = 'DISETUJUI'"];
    const params = [];

    if (soNumber?.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }

    // Period filters
    if (period === 'daily') {
      where.push('b.start_date = CURDATE()');
    } else if (period === 'weekly') {
      where.push('YEARWEEK(b.start_date, 1) = YEARWEEK(CURDATE(), 1)');
    } else if (period === 'monthly') {
      where.push('YEAR(b.start_date) = YEAR(CURDATE()) AND MONTH(b.start_date) = MONTH(CURDATE())');
    } else if (period === 'yearly') {
      where.push('YEAR(b.start_date) = YEAR(CURDATE())');
    } else {
      if (startDate) {
        where.push('b.start_date >= ?');
        params.push(startDate);
      }
      if (endDate) {
        where.push('b.end_date <= ?');
        params.push(endDate);
      }
    }

    if (customerName?.trim()) {
      where.push('(c.full_name LIKE ? OR b.so_number LIKE ? OR b.booking_number LIKE ?)');
      const q = `%${customerName.trim()}%`;
      params.push(q, q, q);
    }
    if (fleetUnitId && fleetUnitId !== 'ALL') {
      where.push('b.fleet_unit_id = ?');
      params.push(Number(fleetUnitId));
    }
    if (categoryId && categoryId !== 'ALL') {
      where.push('b.category_id = ?');
      params.push(Number(categoryId));
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
      where.push('b.payment_status = ?');
      params.push(paymentStatus);
    }

    const whereSql = `WHERE ${where.join(' AND ')}`;

    const [rows] = await pool.query(
      `SELECT
        b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days,
        b.destination, b.pickup_point,
        b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
        c.full_name AS customer_name, c.whatsapp_number,
        cc.id AS category_id, cc.name AS category_name,
        fu.id AS fleet_unit_id, fu.unit_code, fu.unit_name, fu.plate_number,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.payment_type = 'DP'), 0) AS total_dp
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
      ${whereSql}
      ORDER BY b.start_date DESC, b.id DESC`,
      params
    );

    // Aggregate statistics
    let totalOperationalDays = 0;
    let totalRevenue = 0;
    let totalDp = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    const unitUsage = {};
    const categoryUsage = {};

    for (const r of rows) {
      totalOperationalDays += Number(r.total_days || 0);
      totalRevenue += Number(r.total_rental_price || 0);
      totalDp += Number(r.total_dp || 0);
      totalPaid += Number(r.total_paid || 0);
      totalRemaining += Number(r.remaining_amount || 0);

      if (r.unit_code) {
        const key = `${r.unit_code} (${r.plate_number})`;
        unitUsage[key] = (unitUsage[key] || 0) + Number(r.total_days || 0);
      }
      if (r.category_name) {
        categoryUsage[r.category_name] = (categoryUsage[r.category_name] || 0) + 1;
      }
    }

    const topUnitEntry = Object.entries(unitUsage).sort((a, b) => b[1] - a[1])[0];
    const topCategoryEntry = Object.entries(categoryUsage).sort((a, b) => b[1] - a[1])[0];

    res.json({
      rows,
      summary: {
        total_rentals: rows.length,
        total_operational_days: totalOperationalDays,
        total_revenue: totalRevenue,
        total_dp: totalDp,
        total_paid: totalPaid,
        total_remaining: totalRemaining,
        most_used_unit: topUnitEntry ? `${topUnitEntry[0]} (${topUnitEntry[1]} hari)` : '-',
        most_rented_category: topCategoryEntry ? `${topCategoryEntry[0]} (${topCategoryEntry[1]}x)` : '-',
      },
    });
  } catch (err) {
    console.error('[Reports Error]', err);
    res.status(500).json({ message: 'Gagal memuat data laporan.' });
  }
});

export default router;
