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

    const where = ["b.validation_status IN ('DISETUJUI', 'DIBATALKAN')"];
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
      where.push(
        "(b.fleet_unit_id = ? OR EXISTS (SELECT 1 FROM fleet_schedules fsf WHERE fsf.booking_id = b.id AND fsf.fleet_unit_id = ? AND (fsf.status = 'ACTIVE' OR (b.validation_status = 'DIBATALKAN' AND fsf.status = 'RELEASED'))))"
      );
      params.push(Number(fleetUnitId), Number(fleetUnitId));
    }
    if (categoryId && categoryId !== 'ALL') {
      where.push('b.category_id = ?');
      params.push(Number(categoryId));
    }
    if (paymentStatus === 'PEMBATALAN') {
      where.push("b.validation_status = 'DIBATALKAN'");
    } else if (paymentStatus && paymentStatus !== 'ALL') {
      where.push("b.validation_status = 'DISETUJUI' AND b.payment_status = ?");
      params.push(paymentStatus);
    }

    const whereSql = `WHERE ${where.join(' AND ')}`;

    const [rows] = await pool.query(
      `SELECT
        b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days,
        b.destination, b.pickup_point, b.backup_units,
        b.validation_status, b.rejection_reason,
        b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
        c.full_name AS customer_name, c.whatsapp_number,
        cc.id AS category_id, cc.name AS category_name,
        fu.id AS fleet_unit_id, fu.unit_code, fu.unit_name, fu.plate_number,
        (SELECT GROUP_CONCAT(fu2.unit_name ORDER BY fu2.unit_name SEPARATOR ', ')
         FROM fleet_schedules fs2 JOIN fleet_units fu2 ON fu2.id = fs2.fleet_unit_id
         WHERE fs2.booking_id = b.id AND fs2.status = 'ACTIVE') AS assigned_unit_names,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.payment_type = 'DP'), 0) AS total_dp
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      JOIN catalog_categories cc ON cc.id = b.category_id
      LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
      ${whereSql}
      ORDER BY b.start_date DESC, b.id DESC`,
      params
    );

    const enrichedRows = rows.map((r) => {
      let backupUnits = [];
      if (r.backup_units) {
        try {
          const parsed = typeof r.backup_units === 'string' ? JSON.parse(r.backup_units) : r.backup_units;
          if (Array.isArray(parsed)) backupUnits = parsed.filter((u) => u?.unit_name);
        } catch {
          backupUnits = [];
        }
      }
      const regularNames = r.assigned_unit_names
        ? r.assigned_unit_names.split(', ').map((s) => s.trim()).filter(Boolean)
        : r.unit_name
        ? [r.unit_name]
        : [];
      const backupLabels = backupUnits.map((u) => `${u.unit_name} (Backup)`);
      const combinedName = [...regularNames, ...backupLabels].join(', ');
      const isCancelled = r.validation_status === 'DIBATALKAN';
      return {
        ...r,
        backup_units: backupUnits,
        regular_unit_names: regularNames,
        unit_name: combinedName || '-',
        assigned_unit_count: regularNames.length + backupUnits.length,
        unit_code: r.unit_code || (backupUnits.length ? `${backupUnits[0].unit_name} (Backup)` : null),
        is_cancelled: isCancelled,
        cancellation_reason: isCancelled ? r.rejection_reason : null,
        payment_status: isCancelled ? 'PEMBATALAN' : r.payment_status,
      };
    });

    // Aggregate statistics (exclude cancelled rows from active totals)
    let totalRentals = 0;
    let totalCancelled = 0;
    let totalOperationalDays = 0;
    let totalRevenue = 0;
    let totalDp = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    const unitUsage = {};
    const categoryUsage = {};

    for (const r of enrichedRows) {
      if (r.is_cancelled) {
        totalCancelled += 1;
        continue;
      }
      totalRentals += 1;
      totalOperationalDays += Number(r.total_days || 0);
      totalRevenue += Number(r.total_rental_price || 0);
      totalDp += Number(r.total_dp || 0);
      totalPaid += Number(r.total_paid || 0);
      totalRemaining += Number(r.remaining_amount || 0);

      if (r.regular_unit_names?.length) {
        for (const name of r.regular_unit_names) {
          unitUsage[name] = (unitUsage[name] || 0) + Number(r.total_days || 0);
        }
      } else if (r.unit_name && r.unit_name !== '-') {
        unitUsage[r.unit_name] = (unitUsage[r.unit_name] || 0) + Number(r.total_days || 0);
      }
      if (r.category_name) {
        categoryUsage[r.category_name] = (categoryUsage[r.category_name] || 0) + 1;
      }
    }

    const topUnitEntry = Object.entries(unitUsage).sort((a, b) => b[1] - a[1])[0];
    const topCategoryEntry = Object.entries(categoryUsage).sort((a, b) => b[1] - a[1])[0];

    res.json({
      rows: enrichedRows,
      summary: {
        total_rentals: totalRentals,
        total_cancelled: totalCancelled,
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
