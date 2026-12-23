import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sign, verify } from 'hono/jwt';
import bcrypt from 'bcryptjs';
import {
  calculateTotalDays,
  generateBookingNumber,
  recalculateBookingPayment,
  logActivity,
  base64ToUint8Array,
  saveUploadedFile,
} from './helpers.js';

const app = new Hono();

const IMAGE_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const SO_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatYmLabel(ym) {
  if (!ym || !ym.includes('-')) return ym || '';
  const [y, m] = ym.split('-');
  const idx = parseInt(m, 10) - 1;
  return `${MONTH_SHORT[idx] || m} ${y}`;
}

function getJwtSecret(env) {
  return env.JWT_SECRET || 'po_tam_cloudflare_jwt_secret_2026_tunas_antarnusa_muda';
}

function isUniqueError(err) {
  const msg = String(err?.message || '');
  return msg.includes('UNIQUE constraint failed') || msg.includes('SQLITE_CONSTRAINT_UNIQUE');
}

function inferGalleryCategory(item) {
  if (item?.category === 'exterior' || item?.category === 'interior') return item.category;
  return /eksterior|exterior/i.test(item?.label || '') ? 'exterior' : 'interior';
}

function parseGallery(raw) {
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (typeof item === 'string') {
          return { url: item, label: 'Foto Interior', category: 'interior' };
        }
        if (!item?.url) return null;
        const category = inferGalleryCategory(item);
        return {
          url: item.url,
          label: item.label || (category === 'exterior' ? 'Eksterior Bus' : 'Interior Kabin'),
          category,
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function toFileArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

let galleryColChecked = false;
async function ensureGalleryColumn(db) {
  if (galleryColChecked) return;
  try {
    await db.prepare('ALTER TABLE catalog_categories ADD COLUMN gallery_photos TEXT').run();
  } catch {
    // Column already exists
  }
  galleryColChecked = true;
}

function normalizeBackupUnits(raw, fallbackSeats = 48) {
  if (!raw) return [];
  let arr = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .map((u, idx) => {
      const name = String(u?.unit_name || '').trim();
      if (!name) return null;
      const cap = Number(u?.seat_capacity || fallbackSeats || 48);
      return {
        id: String(u?.id || `backup-${Date.now()}-${idx}`),
        unit_name: name,
        plate_number: String(u?.plate_number || '').trim().toUpperCase(),
        seat_capacity: Number.isFinite(cap) && cap > 0 ? cap : Number(fallbackSeats || 48),
        notes: String(u?.notes || '').trim(),
        is_backup: true,
      };
    })
    .filter(Boolean);
}

let backupColChecked = false;
async function ensureBackupUnitsColumn(db) {
  if (backupColChecked) return;
  try {
    await db.prepare('ALTER TABLE bookings ADD COLUMN backup_units TEXT').run();
  } catch {
    // Column already exists
  }
  backupColChecked = true;
}

app.use('/api/*', cors());

// ============================================================
// SERVE UPLOADED FILES FROM D1
// ============================================================
app.get('/uploads/:id', async (c) => {
  try {
    const id = c.req.param('id');
    const row = await c.env.DB
      .prepare('SELECT file_name, mime_type, data_base64 FROM uploaded_files WHERE id = ?')
      .bind(id)
      .first();

    if (!row) {
      return c.text('File tidak ditemukan.', 404);
    }

    const bytes = base64ToUint8Array(row.data_base64);
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': row.mime_type || 'application/octet-stream',
        'Content-Disposition': `inline; filename="${encodeURIComponent(row.file_name)}"`,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (err) {
    console.error('[Uploads Error]', err);
    return c.text('Gagal memuat file.', 500);
  }
});

// ============================================================
// HEALTH CHECK
// ============================================================
app.get('/api/health', (c) => {
  return c.json({ status: 'ok', runtime: 'cloudflare-workers-d1', service: 'PO TAM Marketing & Booking API' });
});

// ============================================================
// AUTH MIDDLEWARE
// ============================================================
async function authenticate(c, next) {
  const authHeader = c.req.header('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return c.json({ message: 'Akses ditolak. Silakan login terlebih dahulu.' }, 401);
  }

  try {
    const payload = await verify(token, getJwtSecret(c.env), 'HS256');
    const user = await c.env.DB
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.is_active,
                r.id AS role_id, r.name AS role_name, r.label AS role_label, r.permissions
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = ?`
      )
      .bind(payload.id)
      .first();

    if (!user || !user.is_active) {
      return c.json({ message: 'Akun tidak aktif atau tidak ditemukan.' }, 401);
    }

    const permissions = typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions || {};
    const authUser = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      role_id: user.role_id,
      role_name: user.role_name,
      role_label: user.role_label,
      permissions,
    };
    c.set('user', authUser);

    // Global Read-Only enforcement for Petugas / read_only roles
    const isReadOnly = authUser.role_name === 'petugas' || authUser.permissions?.read_only === true;
    const method = c.req.method.toUpperCase();
    if (isReadOnly && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      return c.json(
        { message: 'Akses ditolak: Akun Petugas hanya memiliki izin melihat data (Lihat Saja).' },
        403
      );
    }

    await next();
  } catch {
    return c.json({ message: 'Sesi login tidak valid atau telah berakhir.' }, 401);
  }
}

function requirePermission(permKey) {
  return async (c, next) => {
    const user = c.get('user');
    if (!user) return c.json({ message: 'Tidak terautentikasi.' }, 401);
    if (user.role_name === 'admin') return await next();
    if (user.permissions && user.permissions[permKey]) return await next();
    return c.json({ message: 'Anda tidak memiliki hak akses untuk fitur ini.' }, 403);
  };
}

// ============================================================
// PUBLIC ROUTES
// ============================================================
app.get('/api/public/catalog', async (c) => {
  try {
    await ensureGalleryColumn(c.env.DB);
    const { results } = await c.env.DB
      .prepare(
        `SELECT cc.id, cc.name, cc.seat_capacity, cc.has_toilet, cc.toilet_label, cc.description, cc.photo_url, cc.gallery_photos,
                (SELECT COUNT(*) FROM fleet_units fu WHERE fu.category_id = cc.id) AS unit_count
         FROM catalog_categories cc
         WHERE cc.is_active = 1
         ORDER BY cc.sort_order ASC, cc.id ASC`
      )
      .all();
    return c.json(results.map((r) => ({ ...r, gallery_photos: parseGallery(r.gallery_photos) })));
  } catch (err) {
    console.error('[Public Catalog Error]', err);
    return c.json({ message: 'Gagal memuat katalog armada.' }, 500);
  }
});

app.get('/api/public/catalog/:id/units', async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const category = await c.env.DB
      .prepare(
        `SELECT id, name, seat_capacity, has_toilet, toilet_label, description, photo_url
         FROM catalog_categories
         WHERE id = ? AND is_active = 1`
      )
      .bind(id)
      .first();
    if (!category) {
      return c.json({ message: 'Kategori katalog tidak ditemukan.' }, 404);
    }

    const { results: units } = await c.env.DB
      .prepare(
        `SELECT id, unit_name, seat_capacity, photo_url, notes
         FROM fleet_units
         WHERE category_id = ?
         ORDER BY unit_name ASC`
      )
      .bind(id)
      .all();

    return c.json({ category, units });
  } catch (err) {
    console.error('[Public Catalog Units Error]', err);
    return c.json({ message: 'Gagal memuat daftar armada untuk kategori ini.' }, 500);
  }
});

app.get('/api/public/settings', async (c) => {
  try {
    const { results } = await c.env.DB.prepare('SELECT setting_key, setting_value FROM app_settings').all();
    return c.json(Object.fromEntries(results.map((r) => [r.setting_key, r.setting_value])));
  } catch (err) {
    console.error('[Public Settings Error]', err);
    return c.json({ message: 'Gagal memuat informasi kontak.' }, 500);
  }
});

app.get('/api/public/track', async (c) => {
  try {
    const code = (c.req.query('code') || '').trim();
    if (!code) {
      return c.json({ message: 'Masukkan Kode Booking atau Nomor SO.' }, 400);
    }

    const row = await c.env.DB
      .prepare(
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
        LIMIT 1`
      )
      .bind(code, code)
      .first();

    if (!row) {
      return c.json({ message: `Kode "${code}" tidak ditemukan. Periksa kembali nomor booking atau nomor SO Anda.` }, 404);
    }

    return c.json(row);
  } catch (err) {
    console.error('[Public Track Error]', err);
    return c.json({ message: 'Gagal memeriksa status pemesanan.' }, 500);
  }
});

app.post('/api/public/bookings', async (c) => {
  try {
    const body = await c.req.parseBody();
    const full_name = String(body.full_name || '');
    const whatsapp_number = String(body.whatsapp_number || '');
    const address_or_institution = String(body.address_or_institution || '');
    const start_date = String(body.start_date || '');
    const end_date = String(body.end_date || '');
    const pickup_point = String(body.pickup_point || '');
    const destination = String(body.destination || '');
    const route = String(body.route || '');
    const passenger_count = body.passenger_count;
    const bus_count = body.bus_count;
    const category_id = body.category_id;
    const trip_purpose = String(body.trip_purpose || '');
    const notes = String(body.notes || '');
    const transfer_amount = body.transfer_amount;
    const transfer_date = String(body.transfer_date || '');
    const payment_notes = String(body.payment_notes || '');
    const proofFile = body.payment_proof;

    if (!full_name.trim() || !whatsapp_number.trim() || !start_date || !end_date || !pickup_point.trim() || !destination.trim() || !category_id) {
      return c.json({ message: 'Mohon lengkapi seluruh data wajib pada formulir pemesanan.' }, 400);
    }

    const totalDays = calculateTotalDays(start_date, end_date);
    if (totalDays <= 0) {
      return c.json({ message: 'Tanggal selesai harus sama atau lebih besar dari tanggal mulai.' }, 400);
    }

    const pax = Number(passenger_count || 0);
    if (pax <= 0) {
      return c.json({ message: 'Jumlah penumpang harus lebih dari 0.' }, 400);
    }

    const db = c.env.DB;
    const cat = await db
      .prepare('SELECT id, name, seat_capacity FROM catalog_categories WHERE id = ? AND is_active = 1')
      .bind(Number(category_id))
      .first();
    if (!cat) {
      return c.json({ message: 'Kategori bus yang dipilih tidak tersedia.' }, 400);
    }

    const autoBusCount = Math.max(1, Math.ceil(pax / Number(cat.seat_capacity || 1)));
    const parsedBusCount = Number(bus_count || 0);
    const busCount = parsedBusCount >= 1 ? parsedBusCount : autoBusCount;

    const custRes = await db
      .prepare('INSERT INTO customers (full_name, whatsapp_number, address_or_institution) VALUES (?, ?, ?)')
      .bind(full_name.trim(), whatsapp_number.trim(), address_or_institution.trim() || null)
      .run();
    const customerId = custRes.meta.last_row_id;

    const bookingNumber = await generateBookingNumber(db);

    const bookRes = await db
      .prepare(
        `INSERT INTO bookings
         (booking_number, customer_id, category_id, start_date, end_date, total_days,
          pickup_point, destination, route, passenger_count, bus_count, trip_purpose, notes,
          validation_status, payment_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BARU', 'BELUM PANJAR')`
      )
      .bind(
        bookingNumber,
        customerId,
        cat.id,
        start_date,
        end_date,
        totalDays,
        pickup_point.trim(),
        destination.trim(),
        route.trim() || null,
        pax,
        busCount,
        trip_purpose.trim() || null,
        notes.trim() || null
      )
      .run();
    const bookingId = bookRes.meta.last_row_id;

    await db
      .prepare(
        `INSERT INTO payment_settings (booking_id, harga_sewa_bus, uang_panjar_dp, uang_tol)
         VALUES (?, 'INCLUDE', 'INCLUDE', 'TIDAK INCLUDE')`
      )
      .bind(bookingId)
      .run();

    let proofUploaded = false;
    if (proofFile && typeof proofFile !== 'string' && proofFile.size > 0) {
      const saved = await saveUploadedFile(db, proofFile, 'proof', IMAGE_MIMES);
      if (saved) {
        proofUploaded = true;
        const parsedAmount = transfer_amount ? Number(transfer_amount) : null;
        await db
          .prepare(
            `INSERT INTO payment_proofs
             (booking_id, source, payment_type, transfer_amount, transfer_date, sender_name, file_path, file_name, notes, verification_status)
             VALUES (?, 'CONSUMER', 'DP', ?, ?, ?, ?, ?, ?, 'MENUNGGU VERIFIKASI')`
          )
          .bind(
            bookingId,
            Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : null,
            transfer_date || null,
            full_name.trim(),
            saved.filePath,
            saved.fileName,
            payment_notes.trim() || null
          )
          .run();
      }
    }

    await logActivity(db, {
      userId: null,
      userName: full_name.trim(),
      action: 'CREATE_BOOKING',
      entityType: 'booking',
      entityId: bookingId,
      bookingNumber,
      description: `Permintaan booking baru dari konsumen ${full_name.trim()} (${cat.name}, ${totalDays} hari)${proofUploaded ? ' beserta unggahan bukti transfer (menunggu verifikasi)' : ''}.`,
    });

    return c.json(
      {
        booking_id: bookingId,
        booking_number: bookingNumber,
        total_days: totalDays,
        bus_count: busCount,
        category_name: cat.name,
        proof_uploaded: proofUploaded,
        message:
          'Permintaan pemesanan Anda telah diterima. Tim marketing PO TAM akan melakukan pengecekan jadwal dan menghubungi Anda untuk konfirmasi lebih lanjut. Pemesanan belum dianggap dikonfirmasi sebelum mendapatkan persetujuan dari pihak PO TAM.',
      },
      201
    );
  } catch (err) {
    console.error('[Public Booking Error]', err);
    return c.json({ message: err.message || 'Terjadi kesalahan saat menyimpan permintaan pemesanan.' }, 500);
  }
});

// ============================================================
// AUTH ROUTES
// ============================================================
app.post('/api/auth/login', async (c) => {
  try {
    const { username, password } = await c.req.json();
    if (!username || !password) {
      return c.json({ message: 'Username dan password wajib diisi.' }, 400);
    }

    const user = await c.env.DB
      .prepare(
        `SELECT u.*, r.name AS role_name, r.label AS role_label, r.permissions
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.username = ?`
      )
      .bind(String(username).trim())
      .first();

    if (!user || !user.is_active) {
      return c.json({ message: 'Username atau password salah, atau akun dinonaktifkan.' }, 401);
    }

    const valid = await bcrypt.compare(String(password), user.password_hash);
    if (!valid) {
      return c.json({ message: 'Username atau password salah.' }, 401);
    }

    const permissions = typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions || {};
    const token = await sign(
      {
        id: user.id,
        username: user.username,
        role: user.role_name,
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
      },
      getJwtSecret(c.env),
      'HS256'
    );

    await logActivity(c.env.DB, {
      userId: user.id,
      userName: user.full_name,
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      description: `${user.full_name} (${user.role_label}) login ke panel admin.`,
    });

    return c.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role_id: user.role_id,
        role_name: user.role_name,
        role_label: user.role_label,
        permissions,
      },
    });
  } catch (err) {
    console.error('[Login Error]', err);
    return c.json({ message: 'Terjadi kesalahan saat proses login.' }, 500);
  }
});

app.get('/api/auth/me', authenticate, (c) => {
  return c.json({ user: c.get('user') });
});

// ============================================================
// DASHBOARD & NOTIFICATIONS
// ============================================================
app.get('/api/dashboard', authenticate, async (c) => {
  try {
    const db = c.env.DB;
    const bookingStats = await db
      .prepare(
        `SELECT
          COUNT(*) AS total_booking,
          SUM(CASE WHEN validation_status = 'BARU' THEN 1 ELSE 0 END) AS booking_baru,
          SUM(CASE WHEN validation_status IN ('BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL') THEN 1 ELSE 0 END) AS menunggu_validasi,
          SUM(CASE WHEN validation_status = 'DISETUJUI' THEN 1 ELSE 0 END) AS booking_disetujui,
          SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_rental_price ELSE 0 END) AS total_pendapatan,
          SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_paid ELSE 0 END) AS total_pembayaran,
          SUM(CASE WHEN validation_status = 'DISETUJUI' THEN remaining_amount ELSE 0 END) AS total_sisa_tagihan
        FROM bookings`
      )
      .first();

    const dpRow = await db
      .prepare(
        `SELECT COALESCE(SUM(p.amount), 0) AS total_dp
         FROM payments p
         JOIN bookings b ON b.id = p.booking_id
         WHERE p.payment_type = 'DP' AND b.validation_status = 'DISETUJUI'`
      )
      .first();

    const fleetStats = await db
      .prepare(
        `SELECT
          COUNT(*) AS total_armada,
          SUM(CASE WHEN operational_status = 'READY' THEN 1 ELSE 0 END) AS armada_ready,
          SUM(CASE WHEN operational_status = 'BEROPERASIONAL' THEN 1 ELSE 0 END) AS armada_beroperasional,
          SUM(CASE WHEN operational_status = 'MAINTENANCE' THEN 1 ELSE 0 END) AS armada_maintenance
        FROM fleet_units`
      )
      .first();

    const { results: latestBookings } = await db
      .prepare(
        `SELECT
          b.id, b.booking_number, b.so_number, b.created_at, b.start_date, b.end_date, b.total_days,
          b.destination, b.payment_status, b.validation_status,
          c.full_name AS customer_name, c.whatsapp_number,
          cc.name AS category_name
        FROM bookings b
        JOIN customers c ON c.id = b.customer_id
        JOIN catalog_categories cc ON cc.id = b.category_id
        ORDER BY b.created_at DESC
        LIMIT 10`
      )
      .all();

    const { results: monthlyRows } = await db
      .prepare(
        `SELECT
          strftime('%Y-%m', start_date) AS ym,
          COUNT(*) AS total_booking,
          SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_rental_price ELSE 0 END) AS pendapatan,
          SUM(CASE WHEN validation_status = 'DISETUJUI' THEN total_days ELSE 0 END) AS hari_operasional
        FROM bookings
        GROUP BY ym
        ORDER BY ym ASC
        LIMIT 12`
      )
      .all();

    const { results: categoryRows } = await db
      .prepare(
        `SELECT
          cc.name AS category_name,
          COUNT(b.id) AS total_sewa,
          COALESCE(SUM(CASE WHEN b.validation_status = 'DISETUJUI' THEN b.total_days ELSE 0 END), 0) AS total_hari
        FROM catalog_categories cc
        LEFT JOIN bookings b ON b.category_id = cc.id
        GROUP BY cc.id, cc.name
        ORDER BY total_sewa DESC, cc.sort_order ASC`
      )
      .all();

    const { results: paymentDist } = await db
      .prepare(
        `SELECT payment_status AS status, COUNT(*) AS count
         FROM bookings
         WHERE validation_status = 'DISETUJUI'
         GROUP BY payment_status`
      )
      .all();

    return c.json({
      stats: {
        total_booking: Number(bookingStats?.total_booking || 0),
        booking_baru: Number(bookingStats?.booking_baru || 0),
        menunggu_validasi: Number(bookingStats?.menunggu_validasi || 0),
        booking_disetujui: Number(bookingStats?.booking_disetujui || 0),
        total_penyewa: Number(bookingStats?.booking_disetujui || 0),
        total_armada: Number(fleetStats?.total_armada || 0),
        armada_ready: Number(fleetStats?.armada_ready || 0),
        armada_beroperasional: Number(fleetStats?.armada_beroperasional || 0),
        armada_maintenance: Number(fleetStats?.armada_maintenance || 0),
        total_pendapatan: Number(bookingStats?.total_pendapatan || 0),
        total_dp_diterima: Number(dpRow?.total_dp || 0),
        total_pembayaran: Number(bookingStats?.total_pembayaran || 0),
        total_sisa_tagihan: Number(bookingStats?.total_sisa_tagihan || 0),
      },
      latestBookings,
      charts: {
        monthly: monthlyRows.map((r) => ({
          ym: r.ym,
          label: formatYmLabel(r.ym),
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
    return c.json({ message: 'Gagal memuat data dashboard.' }, 500);
  }
});

app.get('/api/notifications', authenticate, async (c) => {
  try {
    const db = c.env.DB;
    const notifications = [];

    const { results: newBookings } = await db
      .prepare(
        `SELECT b.id, b.booking_number, b.created_at, c.full_name
         FROM bookings b JOIN customers c ON c.id = b.customer_id
         WHERE b.validation_status = 'BARU'
         ORDER BY b.created_at DESC LIMIT 8`
      )
      .all();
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

    const { results: pendingProofs } = await db
      .prepare(
        `SELECT pp.id, pp.transfer_amount, pp.created_at, b.booking_number, c.full_name
         FROM payment_proofs pp
         JOIN bookings b ON b.id = pp.booking_id
         JOIN customers c ON c.id = b.customer_id
         WHERE pp.verification_status = 'MENUNGGU VERIFIKASI'
         ORDER BY pp.created_at DESC LIMIT 8`
      )
      .all();
    for (const p of pendingProofs) {
      notifications.push({
        id: `proof-${p.id}`,
        type: 'BUKTI_TRANSFER',
        title: 'Bukti Transfer Menunggu Verifikasi',
        message: `${p.booking_number} (${p.full_name}) mengunggah bukti transfer.`,
        link: '/admin/proofs',
        created_at: p.created_at,
      });
    }

    const { results: tightSchedules } = await db
      .prepare(
        `SELECT s1.id, fu.unit_code, s1.end_date AS prev_end, s2.start_date AS next_start
         FROM fleet_schedules s1
         JOIN fleet_schedules s2
           ON s1.fleet_unit_id = s2.fleet_unit_id
          AND s1.id <> s2.id
          AND s1.status = 'ACTIVE' AND s2.status = 'ACTIVE'
          AND CAST(julianday(s2.start_date) - julianday(s1.end_date) AS INTEGER) BETWEEN 0 AND 1
         JOIN fleet_units fu ON fu.id = s1.fleet_unit_id
         WHERE s2.start_date >= date('now')
         LIMIT 5`
      )
      .all();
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

    const { results: unpaid } = await db
      .prepare(
        `SELECT b.id, b.booking_number, b.remaining_amount, b.start_date, c.full_name
         FROM bookings b JOIN customers c ON c.id = b.customer_id
         WHERE b.validation_status = 'DISETUJUI' AND b.payment_status <> 'LUNAS'
         ORDER BY b.start_date ASC LIMIT 6`
      )
      .all();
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

    const badgeRow = await db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM bookings WHERE validation_status IN ('BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL')) AS pending_bookings,
          (SELECT COUNT(*) FROM payment_proofs WHERE verification_status = 'MENUNGGU VERIFIKASI') AS pending_proofs`
      )
      .first();

    return c.json({
      count: notifications.length,
      items: notifications,
      sidebarCounts: {
        pending_bookings: Number(badgeRow?.pending_bookings || 0),
        pending_proofs: Number(badgeRow?.pending_proofs || 0),
      },
    });
  } catch (err) {
    console.error('[Notifications Error]', err);
    return c.json({ message: 'Gagal memuat notifikasi.' }, 500);
  }
});

// ============================================================
// BOOKINGS ROUTES
// ============================================================
app.get('/api/bookings', authenticate, requirePermission('bookings'), async (c) => {
  try {
    const search = c.req.query('search');
    const soNumber = c.req.query('soNumber');
    const startDate = c.req.query('startDate');
    const endDate = c.req.query('endDate');
    const paymentStatus = c.req.query('paymentStatus');
    const validationStatus = c.req.query('validationStatus');
    const includeApproved = c.req.query('includeApproved');

    const where = includeApproved === '1' ? [] : ["b.validation_status NOT IN ('DISETUJUI', 'DIBATALKAN')"];
    const params = [];

    if (soNumber?.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }
    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(b.so_number LIKE ? OR b.booking_number LIKE ? OR c.full_name LIKE ? OR c.whatsapp_number LIKE ?)');
      params.push(q, q, q, q);
    }
    if (startDate) {
      where.push('b.start_date >= ?');
      params.push(startDate);
    }
    if (endDate) {
      where.push('b.end_date <= ?');
      params.push(endDate);
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
      where.push('b.payment_status = ?');
      params.push(paymentStatus);
    }
    if (validationStatus && validationStatus !== 'ALL') {
      where.push('b.validation_status = ?');
      params.push(validationStatus);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { results } = await c.env.DB
      .prepare(
        `SELECT
          b.*,
          c.full_name AS customer_name,
          c.whatsapp_number,
          c.address_or_institution,
          cc.name AS category_name,
          cc.seat_capacity AS category_capacity,
          fu.unit_code,
          fu.unit_name,
          fu.plate_number,
          (SELECT pp.file_path FROM payment_proofs pp WHERE pp.booking_id = b.id ORDER BY pp.created_at DESC LIMIT 1) AS latest_proof_path,
          (SELECT pp.transfer_amount FROM payment_proofs pp WHERE pp.booking_id = b.id ORDER BY pp.created_at DESC LIMIT 1) AS latest_proof_amount,
          (SELECT pp.verification_status FROM payment_proofs pp WHERE pp.booking_id = b.id ORDER BY pp.created_at DESC LIMIT 1) AS latest_proof_status,
          (SELECT COUNT(*) FROM payment_proofs pp WHERE pp.booking_id = b.id) AS proof_count
        FROM bookings b
        JOIN customers c ON c.id = b.customer_id
        JOIN catalog_categories cc ON cc.id = b.category_id
        LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
        ${whereSql}
        ORDER BY b.created_at DESC`
      )
      .bind(...params)
      .all();

    return c.json(results);
  } catch (err) {
    console.error('[Bookings List Error]', err);
    return c.json({ message: 'Gagal memuat data booking masuk.' }, 500);
  }
});

app.get('/api/bookings/:id', authenticate, requirePermission('bookings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = c.env.DB;
    const booking = await db
      .prepare(
        `SELECT
          b.*,
          c.full_name AS customer_name,
          c.whatsapp_number,
          c.address_or_institution,
          cc.name AS category_name,
          cc.seat_capacity AS category_capacity,
          cc.toilet_label,
          fu.unit_code,
          fu.unit_name,
          fu.plate_number,
          fu.seat_capacity AS unit_capacity,
          u.full_name AS approved_by_name
        FROM bookings b
        JOIN customers c ON c.id = b.customer_id
        JOIN catalog_categories cc ON cc.id = b.category_id
        LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
        LEFT JOIN users u ON u.id = b.approved_by
        WHERE b.id = ?`
      )
      .bind(id)
      .first();

    if (!booking) return c.json({ message: 'Data booking tidak ditemukan.' }, 404);

    const paymentSettings = await db.prepare('SELECT * FROM payment_settings WHERE booking_id = ?').bind(id).first();
    const { results: proofs } = await db
      .prepare(
        `SELECT pp.*, uv.full_name AS verified_by_name, uu.full_name AS uploaded_by_name
         FROM payment_proofs pp
         LEFT JOIN users uv ON uv.id = pp.verified_by
         LEFT JOIN users uu ON uu.id = pp.uploaded_by
         WHERE pp.booking_id = ?
         ORDER BY pp.created_at DESC`
      )
      .bind(id)
      .all();
    const { results: payments } = await db
      .prepare(
        `SELECT p.*, ur.full_name AS recorded_by_name, uv.full_name AS verified_by_name
         FROM payments p
         LEFT JOIN users ur ON ur.id = p.recorded_by
         LEFT JOIN users uv ON uv.id = p.verified_by
         WHERE p.booking_id = ?
         ORDER BY p.payment_date DESC, p.created_at DESC`
      )
      .bind(id)
      .all();
    const { results: suratOrders } = await db
      .prepare(
        `SELECT so.*, u.full_name AS uploaded_by_name
         FROM surat_orders so
         LEFT JOIN users u ON u.id = so.uploaded_by
         WHERE so.booking_id = ?
         ORDER BY so.version DESC`
      )
      .bind(id)
      .all();

    return c.json({
      ...booking,
      payment_settings: paymentSettings || {
        harga_sewa_bus: 'INCLUDE',
        uang_panjar_dp: 'INCLUDE',
        uang_tol: 'TIDAK INCLUDE',
      },
      proofs,
      payments,
      surat_orders: suratOrders,
    });
  } catch (err) {
    console.error('[Booking Detail Error]', err);
    return c.json({ message: 'Gagal memuat detail booking.' }, 500);
  }
});

app.put('/api/bookings/:id', authenticate, requirePermission('bookings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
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
      category_id,
      trip_purpose,
      notes,
    } = body;

    const totalDays = calculateTotalDays(start_date, end_date);
    if (totalDays <= 0) {
      return c.json({ message: 'Tanggal selesai harus sama atau lebih besar dari tanggal mulai.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const existing = await db.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first();
    if (!existing) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    if (existing.validation_status === 'DISETUJUI' && existing.fleet_unit_id) {
      const conflict = await db
        .prepare(
          `SELECT id FROM fleet_schedules
           WHERE fleet_unit_id = ? AND status = 'ACTIVE' AND booking_id <> ?
             AND start_date <= ? AND end_date >= ? LIMIT 1`
        )
        .bind(existing.fleet_unit_id, id, end_date, start_date)
        .first();
      if (conflict) {
        return c.json({ message: 'Perubahan tanggal bentrok dengan jadwal armada yang sudah ada.' }, 409);
      }
    }

    await db
      .prepare('UPDATE customers SET full_name = ?, whatsapp_number = ?, address_or_institution = ? WHERE id = ?')
      .bind(full_name, whatsapp_number, address_or_institution || null, existing.customer_id)
      .run();

    await db
      .prepare(
        `UPDATE bookings
         SET start_date = ?, end_date = ?, total_days = ?, pickup_point = ?, destination = ?,
             route = ?, passenger_count = ?, category_id = ?, trip_purpose = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        start_date,
        end_date,
        totalDays,
        pickup_point,
        destination,
        route || null,
        Number(passenger_count),
        Number(category_id),
        trip_purpose || null,
        notes || null,
        id
      )
      .run();

    if (existing.validation_status === 'DISETUJUI') {
      await db
        .prepare("UPDATE fleet_schedules SET start_date = ?, end_date = ? WHERE booking_id = ? AND status = 'ACTIVE'")
        .bind(start_date, end_date, id)
        .run();
    }

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: existing.booking_number,
      description: `Memperbarui data booking ${existing.booking_number} (${start_date} s.d. ${end_date}, ${totalDays} hari).`,
    });

    return c.json({ message: 'Data booking berhasil diperbarui.' });
  } catch (err) {
    console.error('[Booking Update Error]', err);
    return c.json({ message: 'Gagal memperbarui data booking.' }, 500);
  }
});

app.get('/api/bookings/:id/available-units', authenticate, requirePermission('bookings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const overrideCatId = c.req.query('categoryId') ? Number(c.req.query('categoryId')) : null;
    const db = c.env.DB;

    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    const targetCategoryId = overrideCatId || booking.category_id;
    const { results: units } = await db
      .prepare(
        `SELECT fu.*, cc.name AS category_name
         FROM fleet_units fu
         JOIN catalog_categories cc ON cc.id = fu.category_id
         WHERE fu.category_id = ?
         ORDER BY fu.unit_code ASC`
      )
      .bind(targetCategoryId)
      .all();

    const { results: activeSchedules } = await db
      .prepare(
        `SELECT fs.*, b.booking_number, c.full_name AS customer_name
         FROM fleet_schedules fs
         JOIN bookings b ON b.id = fs.booking_id
         JOIN customers c ON c.id = b.customer_id
         WHERE fs.status = 'ACTIVE' AND fs.booking_id <> ?`
      )
      .bind(id)
      .all();

    const result = units.map((u) => {
      const unitScheds = activeSchedules.filter((s) => s.fleet_unit_id === u.id);
      const overlapping = unitScheds.filter(
        (s) => s.start_date <= booking.end_date && s.end_date >= booking.start_date
      );
      const adjacent = unitScheds.filter((s) => {
        if (overlapping.includes(s)) return false;
        const d1 = Math.abs((new Date(s.start_date) - new Date(booking.end_date)) / 86400000);
        const d2 = Math.abs((new Date(booking.start_date) - new Date(s.end_date)) / 86400000);
        return d1 <= 1 || d2 <= 1;
      });

      let available = true;
      let reason = 'Tersedia pada tanggal ini';
      if (u.operational_status === 'MAINTENANCE') {
        available = false;
        reason = 'Armada sedang MAINTENANCE (tidak dapat dipilih)';
      } else if (overlapping.length > 0) {
        available = false;
        const cf = overlapping[0];
        reason = `Bentrok jadwal dengan ${cf.booking_number} (${cf.start_date} s.d. ${cf.end_date})`;
      } else if (adjacent.length > 0) {
        reason = `Tersedia — catatan: jadwal berdekatan dengan ${adjacent[0].booking_number} (perhatikan waktu persiapan)`;
      }

      return { ...u, available, reason, has_turnaround_warning: adjacent.length > 0 };
    });

    return c.json(result);
  } catch (err) {
    console.error('[Available Units Error]', err);
    return c.json({ message: 'Gagal memeriksa ketersediaan armada.' }, 500);
  }
});

app.patch('/api/bookings/:id/so-number', authenticate, requirePermission('bookings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const soNumber = String(body.so_number || '').trim();
    if (!soNumber) return c.json({ message: 'Nomor SO wajib diisi.' }, 400);

    const db = c.env.DB;
    const user = c.get('user');
    const booking = await db.prepare('SELECT id, booking_number, so_number FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    const dup = await db.prepare('SELECT id FROM bookings WHERE so_number = ? AND id <> ?').bind(soNumber, id).first();
    if (dup) return c.json({ message: `Nomor SO "${soNumber}" sudah digunakan pada booking lain.` }, 409);

    await db.prepare("UPDATE bookings SET so_number = ?, updated_at = datetime('now') WHERE id = ?").bind(soNumber, id).run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_SO_NUMBER',
      entityType: 'booking',
      entityId: id,
      bookingNumber: soNumber,
      description: `Mengisi/memperbarui Nomor SO manual menjadi "${soNumber}" (Ref: ${booking.booking_number}).`,
    });

    return c.json({ so_number: soNumber, message: `Nomor SO berhasil disimpan: ${soNumber}` });
  } catch (err) {
    console.error('[Update SO Number Error]', err);
    return c.json({ message: 'Gagal menyimpan Nomor SO.' }, 500);
  }
});

app.post('/api/bookings/:id/status', authenticate, requirePermission('bookings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { validation_status } = await c.req.json();
    if (!['BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL'].includes(validation_status)) {
      return c.json({ message: 'Status validasi tidak valid.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const booking = await db.prepare('SELECT booking_number FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    await db
      .prepare("UPDATE bookings SET validation_status = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(validation_status, id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_VALIDATION_STATUS',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Mengubah status validasi internal ${booking.booking_number} menjadi ${validation_status}.`,
    });

    return c.json({ message: 'Status validasi berhasil diperbarui.' });
  } catch (err) {
    console.error('[Booking Status Error]', err);
    return c.json({ message: 'Gagal memperbarui status validasi.' }, 500);
  }
});

app.post('/api/bookings/:id/approve', authenticate, requirePermission('can_approve_booking'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const body = await c.req.parseBody();
    const so_number = String(body.so_number || '');
    const category_id = body.category_id;
    const fleet_unit_id = body.fleet_unit_id;
    const fleet_unit_ids = body.fleet_unit_ids;
    const driver_name = String(body.driver_name || '');
    const crew_name = String(body.crew_name || '');
    const total_rental_price = body.total_rental_price;
    const harga_sewa_bus = String(body.harga_sewa_bus || 'INCLUDE');
    const uang_panjar_dp = String(body.uang_panjar_dp || 'INCLUDE');
    const uang_tol = String(body.uang_tol || 'TIDAK INCLUDE');
    const so_notes = String(body.so_notes || '');
    const soFile = body.so_file;
    const backupUnits = normalizeBackupUnits(body.backup_units, 48);

    let selectedIds = [];
    if (fleet_unit_ids) {
      try {
        const parsed = typeof fleet_unit_ids === 'string' ? JSON.parse(fleet_unit_ids) : fleet_unit_ids;
        if (Array.isArray(parsed)) selectedIds = parsed.map(Number).filter((n) => n > 0);
      } catch {
        selectedIds = String(fleet_unit_ids)
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => n > 0);
      }
    } else if (fleet_unit_id) {
      selectedIds = [Number(fleet_unit_id)];
    }
    selectedIds = [...new Set(selectedIds)];

    if (selectedIds.length === 0 && backupUnits.length === 0) {
      return c.json({ message: 'Minimal 1 unit armada (unit PO TAM atau unit backup) wajib dipilih saat menyetujui booking.' }, 400);
    }

    const validToggle = (v) => (v === 'INCLUDE' || v === 'TIDAK INCLUDE' ? v : 'TIDAK INCLUDE');
    const rentalPrice = Number(total_rental_price || 0);
    if (rentalPrice < 0) {
      return c.json({ message: 'Harga sewa bus tidak boleh negatif.' }, 400);
    }

    const db = c.env.DB;
    await ensureBackupUnitsColumn(db);
    const user = c.get('user');
    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Data booking tidak ditemukan.' }, 404);
    if (booking.validation_status === 'DISETUJUI') {
      return c.json({ message: 'Booking ini sudah disetujui sebelumnya.' }, 400);
    }

    const effectiveCategoryId = category_id ? Number(category_id) : booking.category_id;
    let units = [];

    if (selectedIds.length > 0) {
      const placeholders = selectedIds.map(() => '?').join(',');
      const { results: unitRows } = await db
        .prepare(`SELECT * FROM fleet_units WHERE id IN (${placeholders}) ORDER BY id ASC`)
        .bind(...selectedIds)
        .all();
      units = unitRows;

      if (units.length !== selectedIds.length) {
        return c.json({ message: 'Sebagian unit armada tidak ditemukan.' }, 404);
      }

      for (const unit of units) {
        if (unit.category_id !== effectiveCategoryId) {
          return c.json({ message: `Unit ${unit.unit_name} tidak sesuai dengan kategori katalog yang dipilih.` }, 400);
        }
        if (unit.operational_status === 'MAINTENANCE') {
          return c.json({ message: `Unit ${unit.unit_name} sedang MAINTENANCE dan tidak dapat dipilih.` }, 409);
        }
      }

      const conflict = await db
        .prepare(
          `SELECT fs.id, fu.unit_name, b.booking_number, b.so_number, fs.start_date, fs.end_date
           FROM fleet_schedules fs
           JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
           JOIN bookings b ON b.id = fs.booking_id
           WHERE fs.fleet_unit_id IN (${placeholders})
             AND fs.status = 'ACTIVE'
             AND fs.start_date <= ?
             AND fs.end_date >= ?
           LIMIT 1`
        )
        .bind(...selectedIds, booking.end_date, booking.start_date)
        .first();

      if (conflict) {
        return c.json(
          {
            message: `Gagal ACC: Unit ${conflict.unit_name} bentrok jadwal dengan ${conflict.so_number || conflict.booking_number} (${conflict.start_date} s.d. ${conflict.end_date}).`,
          },
          409
        );
      }
    }

    const finalSoNumber = so_number.trim() || booking.so_number || null;
    if (finalSoNumber) {
      const dupSo = await db
        .prepare('SELECT id FROM bookings WHERE so_number = ? AND id <> ?')
        .bind(finalSoNumber, id)
        .first();
      if (dupSo) {
        return c.json({ message: `Nomor SO "${finalSoNumber}" sudah digunakan pada booking lain.` }, 409);
      }
    }

    const totalBusCount = units.length + backupUnits.length;

    await db
      .prepare(
        `UPDATE bookings
         SET validation_status = 'DISETUJUI',
             so_number = ?,
             category_id = ?,
             fleet_unit_id = ?,
             bus_count = ?,
             backup_units = ?,
             driver_name = ?,
             crew_name = ?,
             total_rental_price = ?,
             approved_by = ?,
             approved_at = datetime('now'),
             rejection_reason = NULL,
             updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        finalSoNumber,
        effectiveCategoryId,
        units[0]?.id || null,
        totalBusCount,
        backupUnits.length ? JSON.stringify(backupUnits) : null,
        driver_name.trim() || null,
        crew_name.trim() || null,
        rentalPrice,
        user.id,
        id
      )
      .run();

    for (const unit of units) {
      await db
        .prepare(
          `INSERT INTO fleet_schedules (fleet_unit_id, booking_id, start_date, end_date, status, created_by)
           VALUES (?, ?, ?, ?, 'ACTIVE', ?)`
        )
        .bind(unit.id, id, booking.start_date, booking.end_date, user.id)
        .run();
    }

    await db
      .prepare(
        `INSERT INTO payment_settings (booking_id, harga_sewa_bus, uang_panjar_dp, uang_tol, updated_by)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(booking_id) DO UPDATE SET
           harga_sewa_bus = excluded.harga_sewa_bus,
           uang_panjar_dp = excluded.uang_panjar_dp,
           uang_tol = excluded.uang_tol,
           updated_by = excluded.updated_by,
           updated_at = datetime('now')`
      )
      .bind(id, validToggle(harga_sewa_bus), validToggle(uang_panjar_dp), validToggle(uang_tol), user.id)
      .run();

    let soSaved = null;
    if (soFile && typeof soFile !== 'string' && soFile.size > 0) {
      soSaved = await saveUploadedFile(db, soFile, 'so', SO_MIMES);
      if (soSaved) {
        await db.prepare('UPDATE surat_orders SET is_current = 0 WHERE booking_id = ?').bind(id).run();
        await db
          .prepare(
            `INSERT INTO surat_orders (booking_id, file_path, file_name, file_type, version, is_current, notes, uploaded_by)
             VALUES (?, ?, ?, ?, 1, 1, ?, ?)`
          )
          .bind(id, soSaved.filePath, soSaved.fileName, soSaved.mimeType, so_notes.trim() || 'SO awal saat ACC booking', user.id)
          .run();
      }
    }

    await recalculateBookingPayment(db, id);

    const unitNamesSummary = [
      ...units.map((u) => `${u.unit_name} (${u.plate_number})`),
      ...backupUnits.map((u) => `${u.unit_name} [Backup${u.plate_number ? ` - ${u.plate_number}` : ''}]`),
    ].join(', ');
    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'APPROVE_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: finalSoNumber || booking.booking_number,
      description: `Menyetujui (ACC) booking ${finalSoNumber || booking.booking_number}, menetapkan ${totalBusCount} armada: ${unitNamesSummary}, harga sewa Rp${rentalPrice.toLocaleString('id-ID')}${soSaved ? ', dan mengunggah dokumen SO' : ''}.`,
    });

    return c.json({ message: `Booking ${finalSoNumber || booking.booking_number} berhasil di-ACC (${totalBusCount} armada ditetapkan).` });
  } catch (err) {
    console.error('[Approve Booking Error]', err);
    return c.json({ message: err.message || 'Gagal menyetujui booking.' }, 500);
  }
});

app.post('/api/bookings/:id/reject', authenticate, requirePermission('can_approve_booking'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { rejection_reason } = await c.req.json();
    if (!rejection_reason?.trim()) {
      return c.json({ message: 'Alasan penolakan wajib diisi.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const booking = await db.prepare('SELECT booking_number FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    await db
      .prepare("UPDATE bookings SET validation_status = 'DITOLAK', rejection_reason = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(rejection_reason.trim(), id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'REJECT_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Menolak booking ${booking.booking_number}. Alasan: ${rejection_reason.trim()}`,
    });

    return c.json({ message: 'Booking telah ditolak.' });
  } catch (err) {
    console.error('[Reject Booking Error]', err);
    return c.json({ message: 'Gagal menolak booking.' }, 500);
  }
});

app.post('/api/bookings/:id/cancel-approval', authenticate, requirePermission('can_approve_booking'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { reason } = await c.req.json();
    const db = c.env.DB;
    const user = c.get('user');

    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    await db
      .prepare("UPDATE fleet_schedules SET status = 'RELEASED', notes = ? WHERE booking_id = ? AND status = 'ACTIVE'")
      .bind(reason?.trim() || 'Dibatalkan oleh admin', id)
      .run();

    await db
      .prepare("UPDATE bookings SET validation_status = 'DIBATALKAN', rejection_reason = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(reason?.trim() || 'Pembatalan penyewaan dikonfirmasi admin', id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'CANCEL_APPROVED_BOOKING',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Membatalkan penyewaan ${booking.so_number || booking.booking_number} (status di Laporan: PEMBATALAN) dan melepaskan jadwal armada. Alasan: ${reason?.trim() || '-'}`,
    });

    return c.json({ message: 'Penyewaan dibatalkan, jadwal armada dilepaskan, dan data tetap tercatat di Laporan dengan status PEMBATALAN.' });
  } catch (err) {
    console.error('[Cancel Approval Error]', err);
    return c.json({ message: 'Gagal membatalkan penyewaan.' }, 500);
  }
});

// ============================================================
// TENANTS ROUTES
// ============================================================
app.get('/api/tenants', authenticate, requirePermission('tenants'), async (c) => {
  try {
    const search = c.req.query('search');
    const soNumber = c.req.query('soNumber');
    const paymentStatus = c.req.query('paymentStatus');
    const categoryId = c.req.query('categoryId');

    const where = ["b.validation_status = 'DISETUJUI'"];
    const params = [];

    if (soNumber && soNumber !== 'ALL' && soNumber.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }
    if (categoryId && categoryId !== 'ALL') {
      where.push('b.category_id = ?');
      params.push(Number(categoryId));
    }
    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(b.so_number LIKE ? OR b.booking_number LIKE ? OR c.full_name LIKE ? OR c.whatsapp_number LIKE ? OR b.destination LIKE ?)');
      params.push(q, q, q, q, q);
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
      where.push('b.payment_status = ?');
      params.push(paymentStatus);
    }

    await ensureBackupUnitsColumn(c.env.DB);
    const { results } = await c.env.DB
      .prepare(
        `SELECT
          b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days,
          b.pickup_point, b.destination, b.route, b.passenger_count, b.bus_count, b.backup_units, b.trip_purpose,
          b.driver_name, b.crew_name,
          b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
          b.approved_at, b.created_at,
          c.full_name AS customer_name, c.whatsapp_number, c.address_or_institution,
          cc.name AS category_name, cc.seat_capacity AS category_capacity,
          fu.id AS fleet_unit_id, fu.unit_code, fu.unit_name, fu.plate_number, fu.seat_capacity AS unit_capacity,
          (SELECT GROUP_CONCAT(fu2.unit_name, ', ')
           FROM fleet_schedules fs2 JOIN fleet_units fu2 ON fu2.id = fs2.fleet_unit_id
           WHERE fs2.booking_id = b.id AND fs2.status = 'ACTIVE') AS assigned_unit_names,
          (SELECT COUNT(*) FROM fleet_schedules fs3 WHERE fs3.booking_id = b.id AND fs3.status = 'ACTIVE') AS assigned_unit_count,
          (SELECT so.file_path FROM surat_orders so WHERE so.booking_id = b.id AND so.is_current = 1 LIMIT 1) AS current_so_path
        FROM bookings b
        JOIN customers c ON c.id = b.customer_id
        JOIN catalog_categories cc ON cc.id = b.category_id
        LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
        WHERE ${where.join(' AND ')}
        ORDER BY b.start_date DESC, b.id DESC`
      )
      .bind(...params)
      .all();

    const enriched = results.map((r) => {
      const backupUnits = normalizeBackupUnits(r.backup_units, r.category_capacity || 48);
      const regularNames = r.assigned_unit_names ? [r.assigned_unit_names] : [];
      const backupNames = backupUnits.map((u) => `${u.unit_name} (Backup)`);
      const combinedNames = [...regularNames, ...backupNames].join(', ');
      return {
        ...r,
        backup_units: backupUnits,
        assigned_unit_names: combinedNames || r.unit_name || r.unit_code || null,
        assigned_unit_count: Number(r.assigned_unit_count || 0) + backupUnits.length,
      };
    });

    return c.json(enriched);
  } catch (err) {
    console.error('[Tenants List Error]', err);
    return c.json({ message: 'Gagal memuat data penyewa.' }, 500);
  }
});

app.get('/api/tenants/:id', authenticate, requirePermission('tenants'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = c.env.DB;
    await ensureBackupUnitsColumn(db);
    const tenant = await db
      .prepare(
        `SELECT
          b.*,
          c.full_name AS customer_name, c.whatsapp_number, c.address_or_institution,
          cc.name AS category_name, cc.seat_capacity AS category_capacity, cc.has_toilet, cc.toilet_label,
          fu.unit_code, fu.unit_name, fu.plate_number, fu.seat_capacity AS unit_capacity, fu.operational_status AS unit_status,
          u.full_name AS approved_by_name
        FROM bookings b
        JOIN customers c ON c.id = b.customer_id
        JOIN catalog_categories cc ON cc.id = b.category_id
        LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
        LEFT JOIN users u ON u.id = b.approved_by
        WHERE b.id = ? AND b.validation_status = 'DISETUJUI'`
      )
      .bind(id)
      .first();

    if (!tenant) return c.json({ message: 'Data penyewa tidak ditemukan.' }, 404);

    const paymentSettings = await db.prepare('SELECT * FROM payment_settings WHERE booking_id = ?').bind(id).first();
    const { results: suratOrders } = await db
      .prepare(
        `SELECT so.*, u.full_name AS uploaded_by_name
         FROM surat_orders so
         LEFT JOIN users u ON u.id = so.uploaded_by
         WHERE so.booking_id = ?
         ORDER BY so.version DESC`
      )
      .bind(id)
      .all();
    const { results: payments } = await db
      .prepare(
        `SELECT p.*, ur.full_name AS recorded_by_name, uv.full_name AS verified_by_name,
                pp.file_path AS proof_file_path, pp.file_name AS proof_file_name
         FROM payments p
         LEFT JOIN users ur ON ur.id = p.recorded_by
         LEFT JOIN users uv ON uv.id = p.verified_by
         LEFT JOIN payment_proofs pp ON pp.id = p.proof_id
         WHERE p.booking_id = ?
         ORDER BY p.payment_date DESC, p.created_at DESC`
      )
      .bind(id)
      .all();
    const { results: proofs } = await db
      .prepare(
        `SELECT pp.*, uv.full_name AS verified_by_name
         FROM payment_proofs pp
         LEFT JOIN users uv ON uv.id = pp.verified_by
         WHERE pp.booking_id = ?
         ORDER BY pp.created_at DESC`
      )
      .bind(id)
      .all();
    const { results: assignedUnits } = await db
      .prepare(
        `SELECT fu.id, fu.unit_code, fu.unit_name, fu.plate_number, fu.seat_capacity, fu.operational_status
         FROM fleet_schedules fs
         JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
         WHERE fs.booking_id = ? AND fs.status = 'ACTIVE'
         ORDER BY fu.unit_name ASC`
      )
      .bind(id)
      .all();

    const backupUnits = normalizeBackupUnits(tenant.backup_units, tenant.category_capacity || 48);

    return c.json({
      ...tenant,
      assigned_units: assignedUnits,
      backup_units: backupUnits,
      payment_settings: paymentSettings || {
        harga_sewa_bus: 'INCLUDE',
        uang_panjar_dp: 'INCLUDE',
        uang_tol: 'TIDAK INCLUDE',
      },
      surat_orders: suratOrders,
      payments,
      proofs,
    });
  } catch (err) {
    console.error('[Tenant Detail Error]', err);
    return c.json({ message: 'Gagal memuat detail penyewa.' }, 500);
  }
});

app.put('/api/tenants/:id/crew', authenticate, requirePermission('tenants'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { driver_name, crew_name } = await c.req.json();
    const db = c.env.DB;
    const user = c.get('user');

    const booking = await db.prepare('SELECT booking_number FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Data penyewa tidak ditemukan.' }, 404);

    await db
      .prepare("UPDATE bookings SET driver_name = ?, crew_name = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(driver_name?.trim() || null, crew_name?.trim() || null, id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_CREW',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Memperbarui driver (${driver_name || '-'}) dan kru (${crew_name || '-'}) pada ${booking.booking_number}.`,
    });

    return c.json({ message: 'Data driver dan kru berhasil disimpan.' });
  } catch (err) {
    console.error('[Update Crew Error]', err);
    return c.json({ message: 'Gagal menyimpan data driver dan kru.' }, 500);
  }
});

app.put('/api/tenants/:id/schedule', authenticate, requirePermission('tenants'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { start_date, end_date, reason } = await c.req.json();
    const totalDays = calculateTotalDays(start_date, end_date);
    if (!start_date || !end_date || totalDays <= 0) {
      return c.json({ message: 'Tanggal selesai harus sama atau lebih besar dari tanggal mulai.' }, 400);
    }

    const db = c.env.DB;
    await ensureBackupUnitsColumn(db);
    const user = c.get('user');
    const booking = await db
      .prepare("SELECT * FROM bookings WHERE id = ? AND validation_status = 'DISETUJUI'")
      .bind(id)
      .first();
    if (!booking) return c.json({ message: 'Data penyewa tidak ditemukan.' }, 404);

    const { results: activeScheds } = await db
      .prepare("SELECT fleet_unit_id FROM fleet_schedules WHERE booking_id = ? AND status = 'ACTIVE'")
      .bind(id)
      .all();
    const unitIds = [...new Set(activeScheds.map((s) => s.fleet_unit_id).filter(Boolean))];

    if (unitIds.length > 0) {
      const placeholders = unitIds.map(() => '?').join(',');
      const conflict = await db
        .prepare(
          `SELECT fs.id, fu.unit_name, b.booking_number, b.so_number, fs.start_date, fs.end_date
           FROM fleet_schedules fs
           JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
           JOIN bookings b ON b.id = fs.booking_id
           WHERE fs.fleet_unit_id IN (${placeholders})
             AND fs.status = 'ACTIVE'
             AND fs.booking_id <> ?
             AND fs.start_date <= ?
             AND fs.end_date >= ?
           LIMIT 1`
        )
        .bind(...unitIds, id, end_date, start_date)
        .first();
      if (conflict) {
        return c.json(
          {
            message: `Jadwal bentrok: Unit ${conflict.unit_name} sudah terpakai oleh ${conflict.so_number || conflict.booking_number} (${conflict.start_date} s.d. ${conflict.end_date}).`,
          },
          409
        );
      }
    }

    await db
      .prepare("UPDATE bookings SET start_date = ?, end_date = ?, total_days = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(start_date, end_date, totalDays, id)
      .run();

    if (unitIds.length > 0) {
      await db
        .prepare("UPDATE fleet_schedules SET start_date = ?, end_date = ? WHERE booking_id = ? AND status = 'ACTIVE'")
        .bind(start_date, end_date, id)
        .run();
    }

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_SCHEDULE',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Mengubah jadwal ${booking.so_number || booking.booking_number} dari ${booking.start_date} s.d. ${booking.end_date} menjadi ${start_date} s.d. ${end_date} (${totalDays} hari). Alasan: ${reason?.trim() || '-'}`,
    });

    return c.json({
      message: `Jadwal berhasil diperbarui menjadi ${start_date} s.d. ${end_date} (${totalDays} hari).`,
      start_date,
      end_date,
      total_days: totalDays,
    });
  } catch (err) {
    console.error('[Update Schedule Error]', err);
    return c.json({ message: 'Gagal memperbarui jadwal penyewaan.' }, 500);
  }
});

app.put('/api/tenants/:id/fleet-unit', authenticate, requirePermission('tenants'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { category_id, fleet_unit_id, fleet_unit_ids, backup_units, reason } = await c.req.json();

    let selectedIds = [];
    if (Array.isArray(fleet_unit_ids)) {
      selectedIds = fleet_unit_ids.map(Number).filter((n) => n > 0);
    } else if (fleet_unit_id) {
      selectedIds = [Number(fleet_unit_id)];
    }
    selectedIds = [...new Set(selectedIds)];

    const backupUnits = normalizeBackupUnits(backup_units, 48);

    if (selectedIds.length === 0 && backupUnits.length === 0) {
      return c.json({ message: 'Minimal 1 unit armada (unit PO TAM atau unit backup) wajib dipilih.' }, 400);
    }

    const db = c.env.DB;
    await ensureBackupUnitsColumn(db);
    const user = c.get('user');
    const booking = await db
      .prepare("SELECT * FROM bookings WHERE id = ? AND validation_status = 'DISETUJUI'")
      .bind(id)
      .first();
    if (!booking) return c.json({ message: 'Data penyewa tidak ditemukan.' }, 404);

    const effectiveCategoryId = category_id ? Number(category_id) : booking.category_id;
    let newUnits = [];

    if (selectedIds.length > 0) {
      const placeholders = selectedIds.map(() => '?').join(',');
      const { results: unitRows } = await db
        .prepare(`SELECT * FROM fleet_units WHERE id IN (${placeholders}) ORDER BY id ASC`)
        .bind(...selectedIds)
        .all();
      newUnits = unitRows;

      if (newUnits.length !== selectedIds.length) {
        return c.json({ message: 'Sebagian unit armada pengganti tidak ditemukan.' }, 404);
      }

      for (const u of newUnits) {
        if (u.category_id !== effectiveCategoryId) {
          return c.json({ message: `Unit ${u.unit_name} tidak sesuai dengan kategori katalog yang dipilih.` }, 400);
        }
        if (u.operational_status === 'MAINTENANCE') {
          return c.json({ message: `Unit ${u.unit_name} (${u.plate_number}) sedang MAINTENANCE dan tidak dapat dipilih.` }, 409);
        }
      }

      const conflict = await db
        .prepare(
          `SELECT fs.id, fu.unit_name, b.booking_number, b.so_number, fs.start_date, fs.end_date
           FROM fleet_schedules fs
           JOIN fleet_units fu ON fu.id = fs.fleet_unit_id
           JOIN bookings b ON b.id = fs.booking_id
           WHERE fs.fleet_unit_id IN (${placeholders})
             AND fs.status = 'ACTIVE'
             AND fs.booking_id <> ?
             AND fs.start_date <= ?
             AND fs.end_date >= ?
           LIMIT 1`
        )
        .bind(...selectedIds, id, booking.end_date, booking.start_date)
        .first();

      if (conflict) {
        return c.json(
          {
            message: `Unit ${conflict.unit_name} bentrok jadwal dengan ${conflict.so_number || conflict.booking_number} (${conflict.start_date} s.d. ${conflict.end_date}).`,
          },
          409
        );
      }
    }

    await db
      .prepare("UPDATE fleet_schedules SET status = 'RELEASED', notes = ? WHERE booking_id = ? AND status = 'ACTIVE'")
      .bind(reason?.trim() || 'Penggantian unit armada oleh admin/marketing', id)
      .run();

    for (const u of newUnits) {
      await db
        .prepare(
          `INSERT INTO fleet_schedules (fleet_unit_id, booking_id, start_date, end_date, status, notes, created_by)
           VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`
        )
        .bind(u.id, id, booking.start_date, booking.end_date, reason?.trim() || 'Penetapan unit armada', user.id)
        .run();
    }

    const totalBusCount = newUnits.length + backupUnits.length;
    await db
      .prepare("UPDATE bookings SET category_id = ?, fleet_unit_id = ?, bus_count = ?, backup_units = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(
        effectiveCategoryId,
        newUnits[0]?.id || null,
        totalBusCount,
        backupUnits.length ? JSON.stringify(backupUnits) : null,
        id
      )
      .run();

    const regularSummary = newUnits.map((u) => `${u.unit_name} (${u.plate_number})`);
    const backupSummary = backupUnits.map((u) => `${u.unit_name} [Backup${u.plate_number ? ` - ${u.plate_number}` : ''}]`);
    const summary = [...regularSummary, ...backupSummary].join(', ');
    const shortNames = [...newUnits.map((u) => u.unit_name), ...backupUnits.map((u) => `${u.unit_name} (Backup)`)].join(', ');

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'SWAP_FLEET_UNIT',
      entityType: 'booking',
      entityId: id,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Memperbarui unit armada ${booking.so_number || booking.booking_number} menjadi ${totalBusCount} unit: ${summary}. Alasan: ${reason?.trim() || '-'}`,
    });

    return c.json({
      message: `Unit armada berhasil diperbarui (${totalBusCount} unit: ${shortNames}).`,
    });
  } catch (err) {
    console.error('[Swap Fleet Unit Error]', err);
    return c.json({ message: 'Gagal mengganti unit armada.' }, 500);
  }
});

app.post('/api/tenants/:id/so', authenticate, requirePermission('can_upload_so'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const body = await c.req.parseBody();
    const soFile = body.so_file;
    const notes = String(body.notes || '');

    if (!soFile || typeof soFile === 'string' || !soFile.size) {
      return c.json({ message: 'File dokumen SO (JPG/PNG/PDF) wajib diunggah.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const booking = await db.prepare('SELECT booking_number FROM bookings WHERE id = ?').bind(id).first();
    if (!booking) return c.json({ message: 'Data penyewa tidak ditemukan.' }, 404);

    const saved = await saveUploadedFile(db, soFile, 'so', SO_MIMES);
    const verRow = await db
      .prepare('SELECT COALESCE(MAX(version), 0) AS max_ver FROM surat_orders WHERE booking_id = ?')
      .bind(id)
      .first();
    const nextVersion = Number(verRow?.max_ver || 0) + 1;

    await db.prepare('UPDATE surat_orders SET is_current = 0 WHERE booking_id = ?').bind(id).run();
    await db
      .prepare(
        `INSERT INTO surat_orders (booking_id, file_path, file_name, file_type, version, is_current, notes, uploaded_by)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .bind(id, saved.filePath, saved.fileName, saved.mimeType, nextVersion, notes.trim() || null, user.id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPLOAD_SO',
      entityType: 'surat_order',
      entityId: id,
      bookingNumber: booking.booking_number,
      description: `Mengunggah dokumen SO versi ${nextVersion} (${saved.fileName}) untuk ${booking.booking_number}.`,
    });

    return c.json({ message: `Dokumen SO versi ${nextVersion} berhasil diunggah.` }, 201);
  } catch (err) {
    console.error('[SO Upload Error]', err);
    return c.json({ message: err.message || 'Gagal mengunggah dokumen SO.' }, 500);
  }
});

// ============================================================
// CATALOG ROUTES
// ============================================================
app.get('/api/catalog', authenticate, async (c) => {
  try {
    await ensureGalleryColumn(c.env.DB);
    const { results } = await c.env.DB
      .prepare(
        `SELECT cc.*,
                (SELECT COUNT(*) FROM fleet_units fu WHERE fu.category_id = cc.id) AS unit_count
         FROM catalog_categories cc
         ORDER BY cc.sort_order ASC, cc.id ASC`
      )
      .all();
    return c.json(results.map((r) => ({ ...r, gallery_photos: parseGallery(r.gallery_photos) })));
  } catch (err) {
    console.error('[Catalog List Error]', err);
    return c.json({ message: 'Gagal memuat data katalog.' }, 500);
  }
});

app.post('/api/catalog', authenticate, requirePermission('catalog'), async (c) => {
  try {
    await ensureGalleryColumn(c.env.DB);
    const body = await c.req.parseBody({ all: true });
    const name = String(body.name || '');
    const seat_capacity = body.seat_capacity;
    const has_toilet = body.has_toilet;
    const description = String(body.description || '');
    const is_active = body.is_active ?? '1';
    const sort_order = body.sort_order ?? '0';
    const photo = Array.isArray(body.photo) ? body.photo[0] : body.photo;
    const rawExteriorFiles = toFileArray(body.exterior_files);
    const rawInteriorFiles = toFileArray(body.interior_files);
    const rawGalleryFiles = toFileArray(body.gallery_files);

    if (!name.trim() || !seat_capacity) {
      return c.json({ message: 'Nama kategori dan kapasitas kursi wajib diisi.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const toiletFlag = has_toilet === '1' || has_toilet === true || has_toilet === 'true' ? 1 : 0;
    const toiletLabel = toiletFlag ? 'Toilet' : 'Non Toilet';
    let photoUrl = '';
    if (photo && typeof photo !== 'string' && photo.size > 0) {
      const saved = await saveUploadedFile(db, photo, 'catalog', IMAGE_MIMES);
      if (saved) photoUrl = saved.filePath;
    }

    const uploadedExterior = [];
    for (const ef of rawExteriorFiles) {
      if (ef && typeof ef !== 'string' && ef.size > 0) {
        const saved = await saveUploadedFile(db, ef, 'catalog', IMAGE_MIMES);
        if (saved) {
          uploadedExterior.push({ url: saved.filePath, label: 'Eksterior Bus', category: 'exterior' });
        }
      }
    }

    const uploadedInterior = [];
    for (const inf of rawInteriorFiles) {
      if (inf && typeof inf !== 'string' && inf.size > 0) {
        const saved = await saveUploadedFile(db, inf, 'catalog', IMAGE_MIMES);
        if (saved) {
          uploadedInterior.push({ url: saved.filePath, label: 'Interior Kabin', category: 'interior' });
        }
      }
    }

    const uploadedLegacy = [];
    for (const gf of rawGalleryFiles) {
      if (gf && typeof gf !== 'string' && gf.size > 0) {
        const saved = await saveUploadedFile(db, gf, 'catalog', IMAGE_MIMES);
        if (saved) {
          uploadedLegacy.push({ url: saved.filePath, label: saved.fileName.replace(/\.[^.]+$/, ''), category: 'interior' });
        }
      }
    }

    const dedupeByUrl = (items) => {
      const seen = new Set();
      return items.filter((item) => {
        if (!item?.url || seen.has(item.url)) return false;
        seen.add(item.url);
        return true;
      });
    };

    const gallery = dedupeByUrl([
      ...parseGallery(body.existing_gallery),
      ...uploadedExterior,
      ...uploadedInterior,
      ...uploadedLegacy,
    ]);

    if (!photoUrl) {
      photoUrl = gallery.find((g) => g.category === 'exterior')?.url || '/images/big-bus.jpg';
    }

    const res = await db
      .prepare(
        `INSERT INTO catalog_categories
         (name, seat_capacity, has_toilet, toilet_label, description, photo_url, gallery_photos, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        name.trim(),
        Number(seat_capacity),
        toiletFlag,
        toiletLabel,
        description.trim() || null,
        photoUrl,
        gallery.length ? JSON.stringify(gallery) : null,
        is_active === '0' || is_active === false ? 0 : 1,
        Number(sort_order || 0)
      )
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'CREATE_CATALOG',
      entityType: 'catalog_category',
      entityId: res.meta.last_row_id,
      description: `Menambahkan kategori katalog baru: ${name.trim()} (${seat_capacity} seat, ${toiletLabel}).`,
    });

    return c.json({ id: res.meta.last_row_id, message: 'Kategori katalog berhasil ditambahkan.' }, 201);
  } catch (err) {
    console.error('[Catalog Create Error]', err);
    return c.json({ message: err.message || 'Gagal menambahkan kategori katalog.' }, 500);
  }
});

app.put('/api/catalog/:id', authenticate, requirePermission('catalog'), async (c) => {
  try {
    await ensureGalleryColumn(c.env.DB);
    const id = Number(c.req.param('id'));
    const body = await c.req.parseBody({ all: true });
    const db = c.env.DB;
    const user = c.get('user');

    const existing = await db.prepare('SELECT * FROM catalog_categories WHERE id = ?').bind(id).first();
    if (!existing) return c.json({ message: 'Kategori tidak ditemukan.' }, 404);

    const name = body.name !== undefined ? String(body.name) : existing.name;
    const seat_capacity = body.seat_capacity || existing.seat_capacity;
    const has_toilet = body.has_toilet;
    const toiletFlag = has_toilet === '1' || has_toilet === true || has_toilet === 'true' ? 1 : 0;
    const toiletLabel = toiletFlag ? 'Toilet' : 'Non Toilet';
    const description = body.description !== undefined ? String(body.description).trim() : existing.description;
    const activeFlag =
      body.is_active === undefined ? existing.is_active : body.is_active === '0' || body.is_active === false ? 0 : 1;
    const sort_order = body.sort_order !== undefined ? Number(body.sort_order) : existing.sort_order;

    const photo = Array.isArray(body.photo) ? body.photo[0] : body.photo;
    let photoUrl = existing.photo_url;
    if (photo && typeof photo !== 'string' && photo.size > 0) {
      const saved = await saveUploadedFile(db, photo, 'catalog', IMAGE_MIMES);
      if (saved) photoUrl = saved.filePath;
    }

    const rawExteriorFiles = toFileArray(body.exterior_files);
    const rawInteriorFiles = toFileArray(body.interior_files);
    const rawGalleryFiles = toFileArray(body.gallery_files);
    const nextGallery =
      body.existing_gallery !== undefined
        ? [...parseGallery(body.existing_gallery)]
        : [...parseGallery(existing.gallery_photos)];

    for (const ef of rawExteriorFiles) {
      if (ef && typeof ef !== 'string' && ef.size > 0) {
        const saved = await saveUploadedFile(db, ef, 'catalog', IMAGE_MIMES);
        if (saved) {
          nextGallery.push({ url: saved.filePath, label: 'Eksterior Bus', category: 'exterior' });
        }
      }
    }
    for (const inf of rawInteriorFiles) {
      if (inf && typeof inf !== 'string' && inf.size > 0) {
        const saved = await saveUploadedFile(db, inf, 'catalog', IMAGE_MIMES);
        if (saved) {
          nextGallery.push({ url: saved.filePath, label: 'Interior Kabin', category: 'interior' });
        }
      }
    }
    for (const gf of rawGalleryFiles) {
      if (gf && typeof gf !== 'string' && gf.size > 0) {
        const saved = await saveUploadedFile(db, gf, 'catalog', IMAGE_MIMES);
        if (saved) {
          nextGallery.push({ url: saved.filePath, label: saved.fileName.replace(/\.[^.]+$/, ''), category: 'interior' });
        }
      }
    }

    const seenUrls = new Set();
    const dedupedNextGallery = nextGallery.filter((item) => {
      if (!item?.url || seenUrls.has(item.url)) return false;
      seenUrls.add(item.url);
      return true;
    });

    if (!photo || typeof photo === 'string' || photo.size <= 0) {
      const firstExt = dedupedNextGallery.find((g) => g.category === 'exterior')?.url;
      if (firstExt) photoUrl = firstExt;
    }

    await db
      .prepare(
        `UPDATE catalog_categories
         SET name = ?, seat_capacity = ?, has_toilet = ?, toilet_label = ?, description = ?,
             photo_url = ?, gallery_photos = ?, is_active = ?, sort_order = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        name.trim() || existing.name,
        Number(seat_capacity),
        toiletFlag,
        toiletLabel,
        description,
        photoUrl,
        dedupedNextGallery.length ? JSON.stringify(dedupedNextGallery) : null,
        activeFlag,
        sort_order,
        id
      )
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_CATALOG',
      entityType: 'catalog_category',
      entityId: id,
      description: `Memperbarui kategori katalog: ${name.trim() || existing.name}.`,
    });

    return c.json({ message: 'Kategori katalog berhasil diperbarui.' });
  } catch (err) {
    console.error('[Catalog Update Error]', err);
    return c.json({ message: err.message || 'Gagal memperbarui kategori katalog.' }, 500);
  }
});

app.patch('/api/catalog/:id/toggle', authenticate, requirePermission('catalog'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = c.env.DB;
    const user = c.get('user');
    const existing = await db.prepare('SELECT id, name, is_active FROM catalog_categories WHERE id = ?').bind(id).first();
    if (!existing) return c.json({ message: 'Kategori tidak ditemukan.' }, 404);

    const nextActive = existing.is_active ? 0 : 1;
    await db
      .prepare("UPDATE catalog_categories SET is_active = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(nextActive, id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'TOGGLE_CATALOG',
      entityType: 'catalog_category',
      entityId: id,
      description: `${nextActive ? 'Mengaktifkan' : 'Menonaktifkan'} kategori katalog ${existing.name}.`,
    });

    return c.json({ is_active: nextActive, message: `Kategori berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.` });
  } catch (err) {
    console.error('[Catalog Toggle Error]', err);
    return c.json({ message: 'Gagal mengubah status kategori.' }, 500);
  }
});

app.delete('/api/catalog/:id', authenticate, requirePermission('catalog'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = c.env.DB;
    const usedByFleet = await db.prepare('SELECT COUNT(*) AS cnt FROM fleet_units WHERE category_id = ?').bind(id).first();
    const usedByBooking = await db.prepare('SELECT COUNT(*) AS cnt FROM bookings WHERE category_id = ?').bind(id).first();
    if ((usedByFleet?.cnt || 0) > 0 || (usedByBooking?.cnt || 0) > 0) {
      return c.json(
        {
          message: 'Kategori tidak dapat dihapus karena masih terhubung dengan unit armada atau data booking. Nonaktifkan saja kategori ini.',
        },
        409
      );
    }
    await db.prepare('DELETE FROM catalog_categories WHERE id = ?').bind(id).run();
    return c.json({ message: 'Kategori berhasil dihapus.' });
  } catch (err) {
    console.error('[Catalog Delete Error]', err);
    return c.json({ message: 'Gagal menghapus kategori.' }, 500);
  }
});

// ============================================================
// FLEET ROUTES
// ============================================================
app.get('/api/fleet', authenticate, async (c) => {
  try {
    const categoryId = c.req.query('categoryId');
    const status = c.req.query('status');
    const search = c.req.query('search');
    const where = [];
    const params = [];

    if (categoryId && categoryId !== 'ALL') {
      where.push('fu.category_id = ?');
      params.push(Number(categoryId));
    }
    if (status && status !== 'ALL') {
      where.push('fu.operational_status = ?');
      params.push(status);
    }
    if (search?.trim()) {
      const q = `%${search.trim()}%`;
      where.push('(fu.unit_name LIKE ? OR fu.unit_code LIKE ? OR fu.plate_number LIKE ?)');
      params.push(q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { results } = await c.env.DB
      .prepare(
        `SELECT fu.*, cc.name AS category_name,
                (SELECT COUNT(*) FROM fleet_schedules fs WHERE fs.fleet_unit_id = fu.id AND fs.status = 'ACTIVE' AND fs.end_date >= date('now')) AS upcoming_schedules
         FROM fleet_units fu
         JOIN catalog_categories cc ON cc.id = fu.category_id
         ${whereSql}
         ORDER BY fu.unit_code ASC`
      )
      .bind(...params)
      .all();

    return c.json(results);
  } catch (err) {
    console.error('[Fleet List Error]', err);
    return c.json({ message: 'Gagal memuat data armada.' }, 500);
  }
});

app.post('/api/fleet', authenticate, requirePermission('fleet'), async (c) => {
  try {
    const body = await c.req.parseBody();
    const unit_name = String(body.unit_name || '');
    const unit_code = String(body.unit_code || '');
    const plate_number = String(body.plate_number || '');
    const category_id = body.category_id;
    const seat_capacity = body.seat_capacity;
    const facilities = String(body.facilities || '');
    const vehicle_year = body.vehicle_year;
    const notes = String(body.notes || '');
    const operational_status = String(body.operational_status || 'READY');
    const photo = body.photo;

    if (!unit_name.trim() || !plate_number.trim() || !category_id || !seat_capacity) {
      return c.json({ message: 'Nama unit, nomor polisi, kategori, dan kapasitas kursi wajib diisi.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const generatedCode =
      unit_code.trim().toUpperCase() ||
      `TAM-${plate_number.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}-${String(Date.now()).slice(-4)}`;

    let photoUrl = '/images/big-bus.jpg';
    if (photo && typeof photo !== 'string' && photo.size > 0) {
      const saved = await saveUploadedFile(db, photo, 'fleet', IMAGE_MIMES);
      if (saved) photoUrl = saved.filePath;
    }

    const res = await db
      .prepare(
        `INSERT INTO fleet_units
         (category_id, unit_name, unit_code, plate_number, seat_capacity, photo_url, facilities, vehicle_year, notes, operational_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        Number(category_id),
        unit_name.trim(),
        generatedCode,
        plate_number.trim().toUpperCase(),
        Number(seat_capacity),
        photoUrl,
        facilities.trim() || null,
        vehicle_year ? Number(vehicle_year) : null,
        notes.trim() || null,
        operational_status
      )
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'CREATE_FLEET',
      entityType: 'fleet_unit',
      entityId: res.meta.last_row_id,
      description: `Menambahkan unit armada baru: ${unit_name.trim()} (${plate_number.trim().toUpperCase()}, ${seat_capacity} seat).`,
    });

    return c.json({ id: res.meta.last_row_id, message: 'Unit armada berhasil ditambahkan.' }, 201);
  } catch (err) {
    if (isUniqueError(err)) {
      return c.json({ message: 'Kode unit atau nomor polisi sudah terdaftar.' }, 409);
    }
    console.error('[Fleet Create Error]', err);
    return c.json({ message: err.message || 'Gagal menambahkan unit armada.' }, 500);
  }
});

app.put('/api/fleet/:id', authenticate, requirePermission('fleet'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const body = await c.req.parseBody();
    const db = c.env.DB;
    const user = c.get('user');

    const existing = await db.prepare('SELECT * FROM fleet_units WHERE id = ?').bind(id).first();
    if (!existing) return c.json({ message: 'Unit armada tidak ditemukan.' }, 404);

    let photoUrl = existing.photo_url;
    if (body.photo && typeof body.photo !== 'string' && body.photo.size > 0) {
      const saved = await saveUploadedFile(db, body.photo, 'fleet', IMAGE_MIMES);
      if (saved) photoUrl = saved.filePath;
    }

    const nextCode = (body.unit_code ? String(body.unit_code).trim() : existing.unit_code).toUpperCase();
    const nextPlate = (body.plate_number ? String(body.plate_number).trim() : existing.plate_number).toUpperCase();
    const nextStatus = body.operational_status ? String(body.operational_status) : existing.operational_status;

    await db
      .prepare(
        `UPDATE fleet_units
         SET category_id = ?, unit_name = ?, unit_code = ?, plate_number = ?, seat_capacity = ?,
             photo_url = ?, facilities = ?, vehicle_year = ?, notes = ?, operational_status = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        Number(body.category_id || existing.category_id),
        body.unit_name ? String(body.unit_name).trim() : existing.unit_name,
        nextCode,
        nextPlate,
        Number(body.seat_capacity || existing.seat_capacity),
        photoUrl,
        body.facilities !== undefined ? String(body.facilities).trim() : existing.facilities,
        body.vehicle_year ? Number(body.vehicle_year) : existing.vehicle_year,
        body.notes !== undefined ? String(body.notes).trim() : existing.notes,
        nextStatus,
        id
      )
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_FLEET',
      entityType: 'fleet_unit',
      entityId: id,
      description: `Memperbarui unit armada ${nextCode} (Status: ${nextStatus}).`,
    });

    return c.json({ message: 'Data armada berhasil diperbarui.' });
  } catch (err) {
    if (isUniqueError(err)) {
      return c.json({ message: 'Kode unit atau nomor polisi sudah digunakan unit lain.' }, 409);
    }
    console.error('[Fleet Update Error]', err);
    return c.json({ message: err.message || 'Gagal memperbarui data armada.' }, 500);
  }
});

app.patch('/api/fleet/:id/status', authenticate, requirePermission('fleet'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { operational_status } = await c.req.json();
    if (!['READY', 'BEROPERASIONAL', 'MAINTENANCE'].includes(operational_status)) {
      return c.json({ message: 'Status operasional tidak valid.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const existing = await db.prepare('SELECT unit_code FROM fleet_units WHERE id = ?').bind(id).first();
    if (!existing) return c.json({ message: 'Unit armada tidak ditemukan.' }, 404);

    await db
      .prepare("UPDATE fleet_units SET operational_status = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(operational_status, id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_FLEET_STATUS',
      entityType: 'fleet_unit',
      entityId: id,
      description: `Mengubah status operasional armada ${existing.unit_code} menjadi ${operational_status}.`,
    });

    return c.json({ message: `Status armada ${existing.unit_code} diubah menjadi ${operational_status}.` });
  } catch (err) {
    console.error('[Fleet Status Error]', err);
    return c.json({ message: 'Gagal mengubah status armada.' }, 500);
  }
});

app.delete('/api/fleet/:id', authenticate, requirePermission('fleet'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = c.env.DB;
    const user = c.get('user');
    const used = await db
      .prepare("SELECT COUNT(*) AS cnt FROM fleet_schedules WHERE fleet_unit_id = ? AND status = 'ACTIVE'")
      .bind(id)
      .first();
    if ((used?.cnt || 0) > 0) {
      return c.json({ message: 'Unit armada masih memiliki jadwal aktif dan tidak dapat dihapus.' }, 409);
    }
    const existing = await db.prepare('SELECT unit_code FROM fleet_units WHERE id = ?').bind(id).first();
    await db.prepare('DELETE FROM fleet_units WHERE id = ?').bind(id).run();

    if (existing) {
      await logActivity(db, {
        userId: user.id,
        userName: user.full_name,
        action: 'DELETE_FLEET',
        entityType: 'fleet_unit',
        entityId: id,
        description: `Menghapus unit armada ${existing.unit_code}.`,
      });
    }

    return c.json({ message: 'Unit armada berhasil dihapus.' });
  } catch (err) {
    console.error('[Fleet Delete Error]', err);
    return c.json({ message: 'Gagal menghapus unit armada.' }, 500);
  }
});

// ============================================================
// CALENDAR ROUTES
// ============================================================
app.get('/api/calendar', authenticate, requirePermission('calendar'), async (c) => {
  try {
    const startDate = c.req.query('startDate');
    const endDate = c.req.query('endDate');
    const categoryId = c.req.query('categoryId');
    const unitId = c.req.query('unitId');
    const db = c.env.DB;
    await ensureBackupUnitsColumn(db);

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

    const { results: units } = await db
      .prepare(
        `SELECT fu.*, cc.name AS category_name, cc.sort_order AS category_sort_order
         FROM fleet_units fu
         JOIN catalog_categories cc ON cc.id = fu.category_id
         ${unitWhere.length ? 'WHERE ' + unitWhere.join(' AND ') : ''}
         ORDER BY cc.sort_order ASC, fu.unit_name ASC`
      )
      .bind(...unitParams)
      .all();

    const schedWhere = ["fs.status = 'ACTIVE'"];
    const schedParams = [];
    if (startDate && endDate) {
      schedWhere.push('fs.start_date <= ? AND fs.end_date >= ?');
      schedParams.push(endDate, startDate);
    }

    const { results: schedules } = await db
      .prepare(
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
         ORDER BY fs.start_date ASC`
      )
      .bind(...schedParams)
      .all();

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

    const { results: backupRows } = await db
      .prepare(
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
         ORDER BY b.start_date ASC`
      )
      .bind(...backupParams)
      .all();

    const backupSchedules = [];
    for (const b of backupRows) {
      const arr = normalizeBackupUnits(b.backup_units, 48);
      arr.forEach((u, idx) => {
        backupSchedules.push({
          id: `backup-${b.id}-${idx}`,
          booking_id: b.id,
          backup_key: u.unit_name.toUpperCase(),
          unit_name: u.unit_name,
          plate_number: u.plate_number || '',
          seat_capacity: u.seat_capacity || 48,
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

    const pendingWhere = ["b.validation_status IN ('BARU', 'MENUNGGU_PEMERIKSAAN', 'MINTA_PERUBAHAN_JADWAL')"];
    const pendingParams = [];
    if (startDate && endDate) {
      pendingWhere.push('b.start_date <= ? AND b.end_date >= ?');
      pendingParams.push(endDate, startDate);
    }

    const { results: pendingBookings } = await db
      .prepare(
        `SELECT
          b.id, b.booking_number, b.start_date, b.end_date, b.total_days, b.destination,
          b.passenger_count, b.category_id, b.validation_status,
          c.full_name AS customer_name, c.whatsapp_number,
          cc.name AS category_name
         FROM bookings b
         JOIN customers c ON c.id = b.customer_id
         JOIN catalog_categories cc ON cc.id = b.category_id
         WHERE ${pendingWhere.join(' AND ')}
         ORDER BY b.start_date ASC`
      )
      .bind(...pendingParams)
      .all();

    return c.json({ units, schedules, backupSchedules, pendingBookings });
  } catch (err) {
    console.error('[Calendar Error]', err);
    return c.json({ message: 'Gagal memuat kalender armada.' }, 500);
  }
});

// ============================================================
// PAYMENTS ROUTES
// ============================================================
app.get('/api/payments', authenticate, requirePermission('payments'), async (c) => {
  try {
    const search = c.req.query('search');
    const soNumber = c.req.query('soNumber');
    const paymentStatus = c.req.query('paymentStatus');
    const uangTol = c.req.query('uangTol');
    const db = c.env.DB;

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

    await ensureBackupUnitsColumn(db);
    const { results: rows } = await db
      .prepare(
        `SELECT
          b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days, b.destination,
          b.backup_units,
          b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
          c.full_name AS customer_name, c.whatsapp_number,
          cc.name AS category_name,
          fu.unit_code, fu.unit_name, fu.plate_number,
          (SELECT GROUP_CONCAT(fu2.unit_name, ', ')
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
        ORDER BY b.start_date DESC, b.id DESC`
      )
      .bind(...params)
      .all();

    const { results: allPayments } = await db
      .prepare(
        `SELECT p.*, ur.full_name AS recorded_by_name, uv.full_name AS verified_by_name,
                pp.file_path AS proof_file_path, pp.file_name AS proof_file_name
         FROM payments p
         LEFT JOIN users ur ON ur.id = p.recorded_by
         LEFT JOIN users uv ON uv.id = p.verified_by
         LEFT JOIN payment_proofs pp ON pp.id = p.proof_id
         ORDER BY p.payment_date DESC, p.created_at DESC`
      )
      .all();

    return c.json(
      rows.map((r) => {
        const backupUnits = normalizeBackupUnits(r.backup_units, 48);
        const backupLabel = backupUnits.map((u) => `${u.unit_name} (Backup)`).join(', ');
        const combinedName = [r.assigned_unit_names || r.unit_name, backupLabel].filter(Boolean).join(', ');
        return {
          ...r,
          unit_name: combinedName || r.unit_name || '-',
          payments: allPayments.filter((p) => p.booking_id === r.id),
        };
      })
    );
  } catch (err) {
    console.error('[Payments List Error]', err);
    return c.json({ message: 'Gagal memuat data pembayaran.' }, 500);
  }
});

app.put('/api/payments/:bookingId/settings', authenticate, requirePermission('payments'), async (c) => {
  try {
    const bookingId = Number(c.req.param('bookingId'));
    const { total_rental_price, harga_sewa_bus = 'INCLUDE', uang_panjar_dp = 'INCLUDE', uang_tol } = await c.req.json();
    const validToggle = (v) => (v === 'INCLUDE' || v === 'TIDAK INCLUDE' ? v : null);
    const hSewa = validToggle(harga_sewa_bus) || 'INCLUDE';
    const uDp = validToggle(uang_panjar_dp) || 'INCLUDE';
    const uTol = validToggle(uang_tol);

    if (!uTol) return c.json({ message: 'Pilihan Uang Tol hanya boleh INCLUDE atau TIDAK INCLUDE.' }, 400);
    const price = Number(total_rental_price || 0);
    if (price < 0) return c.json({ message: 'Total harga sewa tidak boleh negatif.' }, 400);

    const db = c.env.DB;
    const user = c.get('user');
    const booking = await db
      .prepare('SELECT booking_number, so_number, total_days FROM bookings WHERE id = ?')
      .bind(bookingId)
      .first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    await db
      .prepare("UPDATE bookings SET total_rental_price = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(price, bookingId)
      .run();

    await db
      .prepare(
        `INSERT INTO payment_settings (booking_id, harga_sewa_bus, uang_panjar_dp, uang_tol, updated_by)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(booking_id) DO UPDATE SET
           harga_sewa_bus = excluded.harga_sewa_bus,
           uang_panjar_dp = excluded.uang_panjar_dp,
           uang_tol = excluded.uang_tol,
           updated_by = excluded.updated_by,
           updated_at = datetime('now')`
      )
      .bind(bookingId, hSewa, uDp, uTol, user.id)
      .run();

    const calc = await recalculateBookingPayment(db, bookingId);
    const perDay = booking.total_days > 0 ? Math.round(price / booking.total_days) : price;

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_PAYMENT_SETTINGS',
      entityType: 'payment_settings',
      entityId: bookingId,
      bookingNumber: booking.so_number || booking.booking_number,
      description: `Mengatur biaya ${booking.so_number || booking.booking_number}: Total Rp${price.toLocaleString('id-ID')} (${booking.total_days} hari @ Rp${perDay.toLocaleString('id-ID')}/hari), Uang Tol: ${uTol}. Status: ${calc.paymentStatus}.`,
    });

    return c.json({ message: 'Pengaturan biaya sewa dan Uang Tol berhasil disimpan.', summary: calc });
  } catch (err) {
    console.error('[Payment Settings Error]', err);
    return c.json({ message: 'Gagal menyimpan pengaturan biaya.' }, 500);
  }
});

app.post('/api/payments/:bookingId/record', authenticate, requirePermission('payments'), async (c) => {
  try {
    const bookingId = Number(c.req.param('bookingId'));
    const { payment_type = 'DP', amount, payment_date, notes } = await c.req.json();
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0 || !payment_date) {
      return c.json({ message: 'Nominal pembayaran (> 0) dan tanggal pembayaran wajib diisi.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const booking = await db.prepare('SELECT booking_number FROM bookings WHERE id = ?').bind(bookingId).first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    await db
      .prepare(
        `INSERT INTO payments (booking_id, payment_type, amount, payment_date, notes, recorded_by, verified_by, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .bind(bookingId, payment_type, numAmount, payment_date, notes?.trim() || null, user.id, user.id)
      .run();

    const calc = await recalculateBookingPayment(db, bookingId);

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'RECORD_PAYMENT',
      entityType: 'payment',
      entityId: bookingId,
      bookingNumber: booking.booking_number,
      description: `Mencatat pembayaran ${payment_type} sebesar Rp${numAmount.toLocaleString('id-ID')} untuk ${booking.booking_number}. Status pembayaran: ${calc.paymentStatus}.`,
    });

    return c.json({ message: 'Pembayaran berhasil dicatat.', summary: calc }, 201);
  } catch (err) {
    console.error('[Record Payment Error]', err);
    return c.json({ message: 'Gagal mencatat pembayaran.' }, 500);
  }
});

app.delete('/api/payments/entry/:paymentId', authenticate, requirePermission('can_verify_payment'), async (c) => {
  try {
    const paymentId = Number(c.req.param('paymentId'));
    const db = c.env.DB;
    const user = c.get('user');

    const pay = await db.prepare('SELECT * FROM payments WHERE id = ?').bind(paymentId).first();
    if (!pay) return c.json({ message: 'Transaksi pembayaran tidak ditemukan.' }, 404);
    const booking = await db.prepare('SELECT booking_number FROM bookings WHERE id = ?').bind(pay.booking_id).first();

    await db.prepare('DELETE FROM payments WHERE id = ?').bind(paymentId).run();
    if (pay.proof_id) {
      await db
        .prepare("UPDATE payment_proofs SET verification_status = 'MENUNGGU VERIFIKASI', verified_by = NULL, verified_at = NULL WHERE id = ?")
        .bind(pay.proof_id)
        .run();
    }

    const calc = await recalculateBookingPayment(db, pay.booking_id);

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'DELETE_PAYMENT',
      entityType: 'payment',
      entityId: paymentId,
      bookingNumber: booking?.booking_number || null,
      description: `Menghapus catatan pembayaran Rp${Number(pay.amount).toLocaleString('id-ID')} pada ${booking?.booking_number}. Status kini: ${calc?.paymentStatus}.`,
    });

    return c.json({ message: 'Catatan pembayaran dihapus dan status diperbarui.' });
  } catch (err) {
    console.error('[Delete Payment Error]', err);
    return c.json({ message: 'Gagal menghapus catatan pembayaran.' }, 500);
  }
});

// ============================================================
// PAYMENT PROOFS ROUTES
// ============================================================
app.get('/api/proofs', authenticate, requirePermission('proofs'), async (c) => {
  try {
    const status = c.req.query('status');
    const source = c.req.query('source');
    const search = c.req.query('search');
    const soNumber = c.req.query('soNumber');
    const bookingId = c.req.query('bookingId');
    const paymentType = c.req.query('paymentType');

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
    const { results } = await c.env.DB
      .prepare(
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
         ORDER BY pp.created_at DESC`
      )
      .bind(...params)
      .all();

    return c.json(results);
  } catch (err) {
    console.error('[Proofs List Error]', err);
    return c.json({ message: 'Gagal memuat data bukti transfer.' }, 500);
  }
});

app.post('/api/proofs', authenticate, requirePermission('proofs'), async (c) => {
  try {
    const body = await c.req.parseBody();
    const booking_id = body.booking_id;
    const payment_type = String(body.payment_type || 'DP');
    const transfer_amount = body.transfer_amount;
    const transfer_date = String(body.transfer_date || '');
    const sender_name = String(body.sender_name || '');
    const destination_account = String(body.destination_account || '');
    const notes = String(body.notes || '');
    const proofFile = body.proof_file;

    if (!booking_id || !proofFile || typeof proofFile === 'string' || !proofFile.size) {
      return c.json({ message: 'Nomor booking dan gambar bukti transfer (JPG/PNG) wajib diisi.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const booking = await db.prepare('SELECT id, booking_number FROM bookings WHERE id = ?').bind(Number(booking_id)).first();
    if (!booking) return c.json({ message: 'Booking tidak ditemukan.' }, 404);

    const saved = await saveUploadedFile(db, proofFile, 'proof', IMAGE_MIMES);
    const parsedAmt = transfer_amount ? Number(transfer_amount) : null;

    const res = await db
      .prepare(
        `INSERT INTO payment_proofs
         (booking_id, source, payment_type, transfer_amount, transfer_date, sender_name, destination_account,
          file_path, file_name, notes, verification_status, uploaded_by)
         VALUES (?, 'MARKETING', ?, ?, ?, ?, ?, ?, ?, ?, 'MENUNGGU VERIFIKASI', ?)`
      )
      .bind(
        booking.id,
        payment_type,
        Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : null,
        transfer_date || null,
        sender_name.trim() || null,
        destination_account.trim() || null,
        saved.filePath,
        saved.fileName,
        notes.trim() || null,
        user.id
      )
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPLOAD_PROOF',
      entityType: 'payment_proof',
      entityId: res.meta.last_row_id,
      bookingNumber: booking.booking_number,
      description: `Mengunggah bukti transfer manual (${payment_type}) untuk ${booking.booking_number}${parsedAmt ? ` senilai Rp${parsedAmt.toLocaleString('id-ID')}` : ''}.`,
    });

    return c.json({ id: res.meta.last_row_id, message: 'Bukti transfer berhasil diunggah dan menunggu verifikasi.' }, 201);
  } catch (err) {
    console.error('[Proof Upload Error]', err);
    return c.json({ message: err.message || 'Gagal mengunggah bukti transfer.' }, 500);
  }
});

app.put('/api/proofs/:id/replace', authenticate, requirePermission('proofs'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const body = await c.req.parseBody();
    const proofFile = body.proof_file;
    if (!proofFile || typeof proofFile === 'string' || !proofFile.size) {
      return c.json({ message: 'File gambar bukti transfer baru wajib diunggah.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const existing = await db
      .prepare('SELECT pp.*, b.booking_number FROM payment_proofs pp JOIN bookings b ON b.id = pp.booking_id WHERE pp.id = ?')
      .bind(id)
      .first();
    if (!existing) return c.json({ message: 'Bukti transfer tidak ditemukan.' }, 404);

    const saved = await saveUploadedFile(db, proofFile, 'proof', IMAGE_MIMES);
    await db
      .prepare('UPDATE payment_proofs SET file_path = ?, file_name = ? WHERE id = ?')
      .bind(saved.filePath, saved.fileName, id)
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'REPLACE_PROOF',
      entityType: 'payment_proof',
      entityId: id,
      bookingNumber: existing.booking_number,
      description: `Mengganti gambar bukti transfer #${id} untuk ${existing.booking_number}.`,
    });

    return c.json({ file_path: saved.filePath, message: 'Gambar bukti transfer berhasil diganti.' });
  } catch (err) {
    console.error('[Replace Proof Error]', err);
    return c.json({ message: err.message || 'Gagal mengganti gambar bukti transfer.' }, 500);
  }
});

app.post('/api/proofs/:id/verify', authenticate, requirePermission('can_verify_payment'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { status, verified_amount, payment_type, payment_date, rejection_reason } = await c.req.json();
    if (!['DIVERIFIKASI', 'DITOLAK'].includes(status)) {
      return c.json({ message: 'Status verifikasi harus DIVERIFIKASI atau DITOLAK.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const proof = await db
      .prepare(
        `SELECT pp.*, b.booking_number
         FROM payment_proofs pp
         JOIN bookings b ON b.id = pp.booking_id
         WHERE pp.id = ?`
      )
      .bind(id)
      .first();
    if (!proof) return c.json({ message: 'Bukti transfer tidak ditemukan.' }, 404);
    if (proof.verification_status === 'DIVERIFIKASI') {
      return c.json({ message: 'Bukti transfer ini sudah diverifikasi sebelumnya.' }, 400);
    }

    if (status === 'DITOLAK') {
      if (!rejection_reason?.trim()) {
        return c.json({ message: 'Alasan penolakan bukti transfer wajib diisi.' }, 400);
      }
      await db
        .prepare(
          `UPDATE payment_proofs
           SET verification_status = 'DITOLAK', rejection_reason = ?, verified_by = ?, verified_at = datetime('now')
           WHERE id = ?`
        )
        .bind(rejection_reason.trim(), user.id, id)
        .run();

      await logActivity(db, {
        userId: user.id,
        userName: user.full_name,
        action: 'REJECT_PROOF',
        entityType: 'payment_proof',
        entityId: id,
        bookingNumber: proof.booking_number,
        description: `Menolak bukti transfer #${id} untuk ${proof.booking_number}. Alasan: ${rejection_reason.trim()}`,
      });

      return c.json({ message: 'Bukti transfer telah ditolak dan tidak dimasukkan ke perhitungan pembayaran.' });
    }

    const finalAmount = Number(verified_amount ?? proof.transfer_amount ?? 0);
    if (!finalAmount || finalAmount <= 0) {
      return c.json({ message: 'Nominal transfer terverifikasi wajib diisi (> 0) sebelum menyetujui bukti.' }, 400);
    }

    const finalType = payment_type || proof.payment_type || 'DP';
    const finalDate = payment_date || proof.transfer_date || new Date().toISOString().slice(0, 10);

    await db
      .prepare(
        `UPDATE payment_proofs
         SET verification_status = 'DIVERIFIKASI',
             transfer_amount = ?,
             payment_type = ?,
             transfer_date = ?,
             rejection_reason = NULL,
             verified_by = ?,
             verified_at = datetime('now')
         WHERE id = ?`
      )
      .bind(finalAmount, finalType, finalDate, user.id, id)
      .run();

    await db
      .prepare(
        `INSERT INTO payments (booking_id, proof_id, payment_type, amount, payment_date, notes, recorded_by, verified_by, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .bind(
        proof.booking_id,
        id,
        finalType,
        finalAmount,
        finalDate,
        proof.notes || `Verifikasi bukti transfer #${id}`,
        proof.uploaded_by || user.id,
        user.id
      )
      .run();

    const calc = await recalculateBookingPayment(db, proof.booking_id);

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'VERIFY_PROOF',
      entityType: 'payment_proof',
      entityId: id,
      bookingNumber: proof.booking_number,
      description: `Memverifikasi bukti transfer #${id} (${finalType}) sebesar Rp${finalAmount.toLocaleString('id-ID')} untuk ${proof.booking_number}. Status pembayaran otomatis: ${calc.paymentStatus}.`,
    });

    return c.json({
      message: `Bukti transfer berhasil diverifikasi. Status pembayaran kini ${calc.paymentStatus}.`,
      summary: calc,
    });
  } catch (err) {
    console.error('[Verify Proof Error]', err);
    return c.json({ message: 'Gagal memverifikasi bukti transfer.' }, 500);
  }
});

// ============================================================
// REPORTS ROUTE
// ============================================================
app.get('/api/reports', authenticate, requirePermission('reports'), async (c) => {
  try {
    const period = c.req.query('period') || 'all';
    const startDate = c.req.query('startDate');
    const endDate = c.req.query('endDate');
    const soNumber = c.req.query('soNumber');
    const customerName = c.req.query('customerName');
    const fleetUnitId = c.req.query('fleetUnitId');
    const categoryId = c.req.query('categoryId');
    const paymentStatus = c.req.query('paymentStatus');

    const where = ["b.validation_status IN ('DISETUJUI', 'DIBATALKAN')"];
    const params = [];

    if (soNumber?.trim()) {
      where.push('b.so_number LIKE ?');
      params.push(`%${soNumber.trim()}%`);
    }

    if (period === 'daily') {
      where.push("b.start_date = date('now')");
    } else if (period === 'weekly') {
      where.push("strftime('%Y-%W', b.start_date) = strftime('%Y-%W', 'now')");
    } else if (period === 'monthly') {
      where.push("strftime('%Y-%m', b.start_date) = strftime('%Y-%m', 'now')");
    } else if (period === 'yearly') {
      where.push("strftime('%Y', b.start_date) = strftime('%Y', 'now')");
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

    await ensureBackupUnitsColumn(c.env.DB);
    const { results: rows } = await c.env.DB
      .prepare(
        `SELECT
          b.id, b.booking_number, b.so_number, b.start_date, b.end_date, b.total_days,
          b.destination, b.pickup_point, b.backup_units,
          b.validation_status, b.rejection_reason,
          b.total_rental_price, b.total_paid, b.remaining_amount, b.payment_status,
          c.full_name AS customer_name, c.whatsapp_number,
          cc.id AS category_id, cc.name AS category_name,
          fu.id AS fleet_unit_id, fu.unit_code, fu.unit_name, fu.plate_number,
          (SELECT GROUP_CONCAT(fu2.unit_name, ', ')
           FROM fleet_schedules fs2 JOIN fleet_units fu2 ON fu2.id = fs2.fleet_unit_id
           WHERE fs2.booking_id = b.id AND fs2.status = 'ACTIVE') AS assigned_unit_names,
          COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.payment_type = 'DP'), 0) AS total_dp
        FROM bookings b
        JOIN customers c ON c.id = b.customer_id
        JOIN catalog_categories cc ON cc.id = b.category_id
        LEFT JOIN fleet_units fu ON fu.id = b.fleet_unit_id
        WHERE ${where.join(' AND ')}
        ORDER BY b.start_date DESC, b.id DESC`
      )
      .bind(...params)
      .all();

    const enrichedRows = rows.map((r) => {
      const backupUnits = normalizeBackupUnits(r.backup_units, 48);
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

    return c.json({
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
    return c.json({ message: 'Gagal memuat data laporan.' }, 500);
  }
});

// ============================================================
// SETTINGS ROUTES
// ============================================================
app.get('/api/settings/users', authenticate, requirePermission('settings'), async (c) => {
  try {
    const { results } = await c.env.DB
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.is_active, u.created_at,
                r.id AS role_id, r.name AS role_name, r.label AS role_label
         FROM users u
         JOIN roles r ON r.id = u.role_id
         ORDER BY u.id ASC`
      )
      .all();
    return c.json(results);
  } catch {
    return c.json({ message: 'Gagal memuat daftar pengguna.' }, 500);
  }
});

app.post('/api/settings/users', authenticate, requirePermission('settings'), async (c) => {
  try {
    const { username, password, full_name, email, phone, role_id } = await c.req.json();
    if (!username?.trim() || !password || !full_name?.trim() || !role_id) {
      return c.json({ message: 'Username, password, nama lengkap, dan role wajib diisi.' }, 400);
    }

    const db = c.env.DB;
    const user = c.get('user');
    const hash = await bcrypt.hash(String(password), 10);
    const res = await db
      .prepare(
        `INSERT INTO users (username, password_hash, full_name, email, phone, role_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(username.trim(), hash, full_name.trim(), email?.trim() || null, phone?.trim() || null, Number(role_id))
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'CREATE_USER',
      entityType: 'user',
      entityId: res.meta.last_row_id,
      description: `Menambahkan akun pengguna baru: ${username.trim()} (${full_name.trim()}).`,
    });

    return c.json({ id: res.meta.last_row_id, message: 'Pengguna berhasil ditambahkan.' }, 201);
  } catch (err) {
    if (isUniqueError(err)) return c.json({ message: 'Username sudah digunakan.' }, 409);
    return c.json({ message: 'Gagal menambahkan pengguna.' }, 500);
  }
});

app.put('/api/settings/users/:id', authenticate, requirePermission('settings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { full_name, email, phone, role_id, is_active, password } = await c.req.json();
    const db = c.env.DB;
    const user = c.get('user');

    const existing = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    if (!existing) return c.json({ message: 'Pengguna tidak ditemukan.' }, 404);

    if (password?.trim()) {
      const hash = await bcrypt.hash(password.trim(), 10);
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, id).run();
    }

    await db
      .prepare("UPDATE users SET full_name = ?, email = ?, phone = ?, role_id = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(
        full_name?.trim() || existing.full_name,
        email !== undefined ? email.trim() : existing.email,
        phone !== undefined ? phone.trim() : existing.phone,
        role_id ? Number(role_id) : existing.role_id,
        is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
        id
      )
      .run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_USER',
      entityType: 'user',
      entityId: id,
      description: `Memperbarui akun pengguna ${existing.username}.`,
    });

    return c.json({ message: 'Data pengguna berhasil diperbarui.' });
  } catch {
    return c.json({ message: 'Gagal memperbarui data pengguna.' }, 500);
  }
});

app.delete('/api/settings/users/:id', authenticate, requirePermission('settings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const user = c.get('user');
    if (id === user.id) {
      return c.json({ message: 'Anda tidak dapat menghapus akun yang sedang digunakan.' }, 400);
    }
    await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
    return c.json({ message: 'Pengguna berhasil dihapus.' });
  } catch {
    return c.json({ message: 'Gagal menghapus pengguna.' }, 500);
  }
});

app.get('/api/settings/roles', authenticate, requirePermission('settings'), async (c) => {
  try {
    const { results } = await c.env.DB.prepare('SELECT * FROM roles ORDER BY id ASC').all();
    return c.json(
      results.map((r) => ({
        ...r,
        permissions: typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions,
      }))
    );
  } catch {
    return c.json({ message: 'Gagal memuat data hak akses.' }, 500);
  }
});

app.put('/api/settings/roles/:id', authenticate, requirePermission('settings'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const { permissions } = await c.req.json();
    const db = c.env.DB;
    const user = c.get('user');

    const role = await db.prepare('SELECT * FROM roles WHERE id = ?').bind(id).first();
    if (!role) return c.json({ message: 'Role tidak ditemukan.' }, 404);
    if (role.name === 'admin') {
      return c.json({ message: 'Hak akses Administrator Utama tidak dapat dikurangi.' }, 400);
    }

    await db.prepare('UPDATE roles SET permissions = ? WHERE id = ?').bind(JSON.stringify(permissions), id).run();

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_PERMISSIONS',
      entityType: 'role',
      entityId: id,
      description: `Memperbarui pengaturan hak akses untuk role ${role.label}.`,
    });

    return c.json({ message: 'Hak akses berhasil disimpan.' });
  } catch {
    return c.json({ message: 'Gagal menyimpan hak akses.' }, 500);
  }
});

app.get('/api/settings/logs', authenticate, requirePermission('settings'), async (c) => {
  try {
    const limit = Math.min(200, Number(c.req.query('limit') || 100));
    const { results } = await c.env.DB
      .prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?')
      .bind(limit)
      .all();
    return c.json(results);
  } catch {
    return c.json({ message: 'Gagal memuat log aktivitas.' }, 500);
  }
});

app.get('/api/settings/app', authenticate, async (c) => {
  try {
    const { results } = await c.env.DB.prepare('SELECT setting_key, setting_value FROM app_settings').all();
    return c.json(Object.fromEntries(results.map((r) => [r.setting_key, r.setting_value])));
  } catch {
    return c.json({ message: 'Gagal memuat pengaturan aplikasi.' }, 500);
  }
});

app.put('/api/settings/app', authenticate, requirePermission('settings'), async (c) => {
  try {
    const body = await c.req.json();
    const db = c.env.DB;
    const user = c.get('user');
    for (const [k, v] of Object.entries(body || {})) {
      await db
        .prepare(
          `INSERT INTO app_settings (setting_key, setting_value)
           VALUES (?, ?)
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
        )
        .bind(k, String(v ?? ''))
        .run();
    }

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'UPDATE_APP_SETTINGS',
      entityType: 'app_settings',
      description: 'Memperbarui informasi profil perusahaan dan rekening pembayaran.',
    });

    return c.json({ message: 'Pengaturan perusahaan berhasil disimpan.' });
  } catch {
    return c.json({ message: 'Gagal menyimpan pengaturan perusahaan.' }, 500);
  }
});

app.get('/api/settings/backup', authenticate, requirePermission('settings'), async (c) => {
  try {
    const db = c.env.DB;
    const user = c.get('user');
    const tables = [
      'roles',
      'catalog_categories',
      'fleet_units',
      'customers',
      'bookings',
      'fleet_schedules',
      'surat_orders',
      'payment_settings',
      'payment_proofs',
      'payments',
      'activity_logs',
      'app_settings',
    ];
    const snapshot = {
      exported_at: new Date().toISOString(),
      exported_by: user.full_name,
      database: 'po-tam-marketing-db (Cloudflare D1)',
      tables: {},
    };

    for (const t of tables) {
      const { results } = await db.prepare(`SELECT * FROM ${t}`).all();
      snapshot.tables[t] = results;
    }

    await logActivity(db, {
      userId: user.id,
      userName: user.full_name,
      action: 'BACKUP_DATABASE',
      entityType: 'database',
      description: `Mengunduh backup database D1 (${tables.length} tabel).`,
    });

    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(snapshot, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="po-tam-backup-${stamp}.json"`,
      },
    });
  } catch (err) {
    console.error('[Backup Error]', err);
    return c.json({ message: 'Gagal membuat backup database.' }, 500);
  }
});

// ============================================================
// STATIC ASSETS FALLBACK (SPA)
// ============================================================
app.all('*', (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
