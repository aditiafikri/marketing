import express from 'express';
import cors from 'cors';
import path from 'path';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import pool from './db/pool.js';

import publicRoutes from './routes/public.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import bookingsRoutes from './routes/bookings.js';
import tenantsRoutes from './routes/tenants.js';
import catalogRoutes from './routes/catalog.js';
import fleetRoutes from './routes/fleet.js';
import calendarRoutes from './routes/calendar.js';
import paymentsRoutes from './routes/payments.js';
import proofsRoutes from './routes/proofs.js';
import reportsRoutes from './routes/reports.js';
import settingsRoutes from './routes/settings.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Static file serving for uploaded media (catalog, fleet, SO, payment proofs)
app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads')));

// API Routes
app.use('/api/public', publicRoutes);
app.use('/api/auth', authRoutes);
app.use('/api', dashboardRoutes);
app.use('/api/bookings', bookingsRoutes);
app.use('/api/tenants', tenantsRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/fleet', fleetRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/proofs', proofsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/settings', settingsRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'PO TAM Marketing & Booking API' });
});

// Serve built frontend in production if dist/ exists
const distPath = path.resolve(process.cwd(), 'dist');
app.use(express.static(distPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
    return next();
  }
  res.sendFile(path.join(distPath, 'index.html'), (err) => {
    if (err) res.status(404).json({ message: 'Frontend belum di-build. Jalankan npm run dev atau npm run build.' });
  });
});

// Error handler (including multer file filter/size errors)
app.use((err, _req, res, _next) => {
  console.error('[Server Error]', err.message);
  res.status(400).json({ message: err.message || 'Terjadi kesalahan pada server.' });
});

async function ensureMigrations() {
  try {
    const dbName = process.env.DB_NAME || 'po_tam_marketing';
    const [soCol] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bookings' AND COLUMN_NAME = 'so_number'`,
      [dbName]
    );
    if (soCol.length === 0) {
      await pool.query(`ALTER TABLE bookings ADD COLUMN so_number VARCHAR(60) NULL AFTER booking_number`);
      console.log('[PO TAM API] Auto-migrated: added so_number column to bookings.');
    }

    const [busCountCol] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bookings' AND COLUMN_NAME = 'bus_count'`,
      [dbName]
    );
    if (busCountCol.length === 0) {
      await pool.query(`ALTER TABLE bookings ADD COLUMN bus_count INT NOT NULL DEFAULT 1 AFTER passenger_count`);
      console.log('[PO TAM API] Auto-migrated: added bus_count column to bookings.');
    }

    const [galleryCol] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'catalog_categories' AND COLUMN_NAME = 'gallery_photos'`,
      [dbName]
    );
    if (galleryCol.length === 0) {
      await pool.query(`ALTER TABLE catalog_categories ADD COLUMN gallery_photos TEXT NULL AFTER photo_url`);
      console.log('[PO TAM API] Auto-migrated: added gallery_photos column to catalog_categories.');
    }

    const [backupCol] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bookings' AND COLUMN_NAME = 'backup_units'`,
      [dbName]
    );
    if (backupCol.length === 0) {
      await pool.query(`ALTER TABLE bookings ADD COLUMN backup_units TEXT NULL AFTER bus_count`);
      console.log('[PO TAM API] Auto-migrated: added backup_units column to bookings.');
    }

    const [valStatusCol] = await pool.query(
      `SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bookings' AND COLUMN_NAME = 'validation_status'`,
      [dbName]
    );
    if (valStatusCol.length > 0 && !String(valStatusCol[0].COLUMN_TYPE || '').includes('DIBATALKAN')) {
      await pool.query(
        `ALTER TABLE bookings MODIFY COLUMN validation_status ENUM('BARU', 'MENUNGGU_PEMERIKSAAN', 'DISETUJUI', 'DITOLAK', 'MINTA_PERUBAHAN_JADWAL', 'DIBATALKAN') NOT NULL DEFAULT 'BARU'`
      );
      console.log('[PO TAM API] Auto-migrated: added DIBATALKAN to bookings.validation_status.');
    }

    // Ensure 3-tier roles: Super Admin, Marketing (can edit), Petugas (read-only)
    const marketingPerms = {
      dashboard: true,
      bookings: true,
      tenants: true,
      catalog: true,
      fleet: true,
      calendar: true,
      payments: true,
      proofs: true,
      reports: true,
      settings: false,
      can_approve_booking: true,
      can_verify_payment: true,
      can_upload_so: true,
      can_manage_users: false,
      read_only: false,
    };
    const petugasPerms = {
      dashboard: true,
      bookings: true,
      tenants: true,
      catalog: true,
      fleet: true,
      calendar: true,
      payments: true,
      proofs: true,
      reports: true,
      settings: false,
      can_approve_booking: false,
      can_verify_payment: false,
      can_upload_so: false,
      can_manage_users: false,
      read_only: true,
    };

    await pool.query(`UPDATE roles SET label = 'Super Admin' WHERE name = 'admin'`);
    const [[mktRole]] = await pool.query(`SELECT id, permissions FROM roles WHERE name = 'marketing'`);
    if (mktRole) {
      const parsed = typeof mktRole.permissions === 'string' ? JSON.parse(mktRole.permissions) : mktRole.permissions;
      if (parsed?.read_only === undefined) {
        await pool.query(`UPDATE roles SET label = 'Marketing', permissions = ? WHERE id = ?`, [
          JSON.stringify(marketingPerms),
          mktRole.id,
        ]);
      }
    }
    await pool.query(
      `INSERT IGNORE INTO roles (name, label, permissions) VALUES ('petugas', 'Petugas (Lihat Saja)', ?)`,
      [JSON.stringify(petugasPerms)]
    );

    const [[petugasRole]] = await pool.query(`SELECT id FROM roles WHERE name = 'petugas'`);
    if (petugasRole) {
      const petugasHash = await bcrypt.hash('petugas123', 10);
      await pool.query(
        `INSERT IGNORE INTO users (username, password_hash, full_name, email, phone, role_id)
         VALUES ('petugas', ?, 'Petugas Operasional', 'petugas@potam.co.id', '081200000001', ?)`,
        [petugasHash, petugasRole.id]
      );
    }
  } catch (err) {
    console.error('[PO TAM API] Migration check warning:', err.message);
  }
}

ensureMigrations().finally(() => {
  app.listen(PORT, () => {
    console.log(`[PO TAM API] Running on http://localhost:${PORT}`);
  });
});
