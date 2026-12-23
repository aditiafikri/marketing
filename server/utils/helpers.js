export function calculateTotalDays(startDateStr, endDateStr) {
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 0;
  }
  const diffMs = end.getTime() - start.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
  return diffDays;
}

export async function generateBookingNumber(conn) {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const prefix = `TAM-${yyyy}${mm}-`;

  const [rows] = await conn.query(
    `SELECT booking_number FROM bookings
     WHERE booking_number LIKE ?
     ORDER BY id DESC LIMIT 1 FOR UPDATE`,
    [`${prefix}%`]
  );

  let nextSeq = 1;
  if (rows.length > 0) {
    const lastPart = rows[0].booking_number.split('-').pop();
    const parsed = parseInt(lastPart, 10);
    if (!Number.isNaN(parsed)) {
      nextSeq = parsed + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export async function recalculateBookingPayment(conn, bookingId) {
  const [[booking]] = await conn.query(
    'SELECT id, total_rental_price FROM bookings WHERE id = ? FOR UPDATE',
    [bookingId]
  );
  if (!booking) return null;

  const [[sumRow]] = await conn.query(
    'SELECT COALESCE(SUM(amount), 0) AS total_paid FROM payments WHERE booking_id = ?',
    [bookingId]
  );

  const totalPrice = Number(booking.total_rental_price || 0);
  const totalPaid = Number(sumRow.total_paid || 0);
  const remaining = Math.max(0, totalPrice - totalPaid);

  let paymentStatus = 'BELUM PANJAR';
  if (totalPaid > 0) {
    if (totalPrice > 0 && totalPaid >= totalPrice) {
      paymentStatus = 'LUNAS';
    } else {
      paymentStatus = 'SUDAH PANJAR';
    }
  }

  await conn.query(
    `UPDATE bookings
     SET total_paid = ?, remaining_amount = ?, payment_status = ?
     WHERE id = ?`,
    [totalPaid, remaining, paymentStatus, bookingId]
  );

  return { totalPrice, totalPaid, remaining, paymentStatus };
}

export async function logActivity(connOrPool, {
  userId = null,
  userName = 'Sistem',
  action,
  entityType,
  entityId = null,
  bookingNumber = null,
  description,
}) {
  await connOrPool.query(
    `INSERT INTO activity_logs
     (user_id, user_name, action, entity_type, entity_id, booking_number, description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, userName, action, entityType, entityId, bookingNumber, description]
  );
}
