export function calculateTotalDays(startDateStr, endDateStr) {
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
}

export async function generateBookingNumber(db) {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const prefix = `TAM-${yyyy}${mm}-`;

  const row = await db
    .prepare('SELECT booking_number FROM bookings WHERE booking_number LIKE ? ORDER BY id DESC LIMIT 1')
    .bind(`${prefix}%`)
    .first();

  let nextSeq = 1;
  if (row?.booking_number) {
    const parsed = parseInt(row.booking_number.split('-').pop(), 10);
    if (!Number.isNaN(parsed)) nextSeq = parsed + 1;
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export async function recalculateBookingPayment(db, bookingId) {
  const booking = await db
    .prepare('SELECT id, total_rental_price FROM bookings WHERE id = ?')
    .bind(bookingId)
    .first();
  if (!booking) return null;

  const sumRow = await db
    .prepare('SELECT COALESCE(SUM(amount), 0) AS total_paid FROM payments WHERE booking_id = ?')
    .bind(bookingId)
    .first();

  const totalPrice = Number(booking.total_rental_price || 0);
  const totalPaid = Number(sumRow?.total_paid || 0);
  const remaining = Math.max(0, totalPrice - totalPaid);

  let paymentStatus = 'BELUM PANJAR';
  if (totalPaid > 0) {
    paymentStatus = totalPrice > 0 && totalPaid >= totalPrice ? 'LUNAS' : 'SUDAH PANJAR';
  }

  await db
    .prepare('UPDATE bookings SET total_paid = ?, remaining_amount = ?, payment_status = ?, updated_at = datetime("now") WHERE id = ?')
    .bind(totalPaid, remaining, paymentStatus, bookingId)
    .run();

  return { totalPrice, totalPaid, remaining, paymentStatus };
}

export async function logActivity(db, {
  userId = null,
  userName = 'Sistem',
  action,
  entityType,
  entityId = null,
  bookingNumber = null,
  description,
}) {
  await db
    .prepare(
      `INSERT INTO activity_logs (user_id, user_name, action, entity_type, entity_id, booking_number, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(userId, userName, action, entityType, entityId, bookingNumber, description)
    .run();
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function saveUploadedFile(db, file, folder, allowedMimes) {
  if (!file || typeof file === 'string' || !file.size) return null;
  if (allowedMimes && !allowedMimes.includes(file.type)) {
    throw new Error('Format file tidak didukung.');
  }
  if (file.size > 4.5 * 1024 * 1024) {
    throw new Error('Ukuran file terlalu besar untuk penyimpanan D1 (maksimal 4.5 MB).');
  }

  const id = `${folder}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const buf = await file.arrayBuffer();
  const b64 = arrayBufferToBase64(buf);

  await db
    .prepare(
      `INSERT INTO uploaded_files (id, folder, file_name, mime_type, data_base64)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(id, folder, file.name || `${id}.bin`, file.type || 'application/octet-stream', b64)
    .run();

  return {
    id,
    filePath: `/uploads/${id}`,
    fileName: file.name || `${id}.bin`,
    mimeType: file.type || 'application/octet-stream',
  };
}
