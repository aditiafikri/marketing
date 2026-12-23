import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function initDatabase() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  const dbName = process.env.DB_NAME || 'po_tam_marketing';

  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    await conn.query(`USE \`${dbName}\``);

    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await conn.query(schemaSql);

    // Safe migration: ensure so_number column exists on existing installations
    const [soCol] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bookings' AND COLUMN_NAME = 'so_number'`,
      [dbName]
    );
    if (soCol.length === 0) {
      await conn.query(`ALTER TABLE bookings ADD COLUMN so_number VARCHAR(60) NULL AFTER booking_number`);
      console.log('[DB] Migrated: added so_number column to bookings.');
    }

    console.log(`[DB] Schema applied successfully to database "${dbName}".`);

    // 1. Seed Roles
    const adminPerms = {
      dashboard: true,
      bookings: true,
      tenants: true,
      catalog: true,
      fleet: true,
      calendar: true,
      payments: true,
      proofs: true,
      reports: true,
      settings: true,
      can_approve_booking: true,
      can_verify_payment: true,
      can_upload_so: true,
      can_manage_users: true,
    };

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

    await conn.query(
      `INSERT IGNORE INTO roles (name, label, permissions) VALUES
       ('admin', 'Super Admin', ?),
       ('marketing', 'Marketing', ?),
       ('petugas', 'Petugas (Lihat Saja)', ?)`,
      [JSON.stringify(adminPerms), JSON.stringify(marketingPerms), JSON.stringify(petugasPerms)]
    );

    const [roles] = await conn.query('SELECT id, name FROM roles');
    const roleMap = Object.fromEntries(roles.map((r) => [r.name, r.id]));

    // 2. Seed Users
    const adminHash = await bcrypt.hash('admin123', 10);
    const marketingHash = await bcrypt.hash('marketing123', 10);
    const petugasHash = await bcrypt.hash('petugas123', 10);

    await conn.query(
      `INSERT IGNORE INTO users (username, password_hash, full_name, email, phone, role_id) VALUES
       ('admin', ?, 'Super Admin PO TAM', 'admin@potam.co.id', '081234567890', ?),
       ('marketing', ?, 'Marketing PO TAM', 'marketing@potam.co.id', '081298765432', ?),
       ('petugas', ?, 'Petugas Operasional', 'petugas@potam.co.id', '081200000001', ?)`,
      [adminHash, roleMap.admin, marketingHash, roleMap.marketing, petugasHash, roleMap.petugas]
    );

    // 3. Seed 5 Catalog Categories (only if empty)
    const [[{ catCount }]] = await conn.query('SELECT COUNT(*) AS catCount FROM catalog_categories');
    if (catCount === 0) {
      const categories = [
        [
          'BIG BUS 48 SEAT (NON TOILET)',
          48,
          0,
          'Non Toilet',
          'Armada Big Bus berkapasitas maksimal 48 penumpang dengan kabin luas, reclining seat ergonomis, AC dingin merata, audio karaoke, dan bagasi lapang untuk rombongan wisata, study tour, maupun ziarah.',
          '/images/big-bus.jpg',
          1,
          1,
        ],
        [
          'BIG BUS 46 SEAT (NON TOILET)',
          46,
          0,
          'Non Toilet',
          'Big Bus Pariwisata konfigurasi 46 kursi dengan legroom lebih lega, hiburan LED TV ganda, port charger di setiap baris, dan suspensi udara nyaman untuk perjalanan jarak jauh.',
          '/images/big-bus.jpg',
          1,
          2,
        ],
        [
          'BIG BUS 40 SEAT (TOILET)',
          40,
          1,
          'Toilet',
          'Armada Big Bus Executive 40 kursi dilengkapi fasilitas toilet bersih di dalam kabin, legroom ekstra luas, dispenser air minum, dan kenyamanan premium untuk perjalanan lintas kota.',
          '/images/big-bus.jpg',
          1,
          3,
        ],
        [
          'MEDIUM BUS 33 SEAT (NON TOILET)',
          33,
          0,
          'Non Toilet',
          'Medium Bus modern berkapasitas 33 penumpang yang lincah menjangkau destinasi wisata perbukitan dan jalan menengah, tetap nyaman dengan AC ducting dan fasilitas multimedia lengkap.',
          '/images/medium-bus.jpg',
          1,
          4,
        ],
        [
          'MEDIUM BUS 31 SEAT (NON TOILET)',
          31,
          0,
          'Non Toilet',
          'Medium Bus 31 kursi dengan konfigurasi kabin lega, ideal untuk rombongan keluarga besar, gathering kantor, dan perjalanan dinas yang mengutamakan fleksibilitas rute.',
          '/images/medium-bus.jpg',
          1,
          5,
        ],
      ];

      await conn.query(
        `INSERT INTO catalog_categories
         (name, seat_capacity, has_toilet, toilet_label, description, photo_url, is_active, sort_order)
         VALUES ?`,
        [categories]
      );
      console.log('[DB] Seeded 5 catalog categories.');
    }

    // 4. Seed Fleet Units (only if empty)
    const [[{ fleetCount }]] = await conn.query('SELECT COUNT(*) AS fleetCount FROM fleet_units');
    if (fleetCount === 0) {
      const [cats] = await conn.query('SELECT id, name, seat_capacity FROM catalog_categories ORDER BY sort_order ASC');
      const byName = (keyword) => cats.find((c) => c.name.includes(keyword))?.id || cats[0].id;

      const units = [
        [byName('48 SEAT'), 'TAM Executive 48-A', 'TAM 001', 'B 7001 TAM', 48, '/images/big-bus.jpg', 'AC, Reclining Seat 2-2, LED TV, Audio Karaoke, USB Charger, Bagasi Luas', 2024, 'Unit Jetbus 5 HD', 'READY'],
        [byName('48 SEAT'), 'TAM Executive 48-B', 'TAM 002', 'B 7002 TAM', 48, '/images/big-bus.jpg', 'AC, Reclining Seat 2-2, LED TV, Audio Karaoke, USB Charger, Bagasi Luas', 2024, 'Unit Jetbus 5 HD', 'READY'],
        [byName('48 SEAT'), 'TAM Executive 48-C', 'TAM 003', 'B 7003 TAM', 48, '/images/big-bus.jpg', 'AC, Reclining Seat 2-2, LED TV, Audio Karaoke, USB Charger', 2023, 'Unit Jetbus 3+ MHD', 'READY'],
        [byName('46 SEAT'), 'TAM Premier 46-A', 'TAM 004', 'B 7004 TAM', 46, '/images/big-bus.jpg', 'AC, Reclining Seat Lega, Dual LED TV, Karaoke, USB Charger, Coolbox', 2024, 'Unit SHD', 'READY'],
        [byName('46 SEAT'), 'TAM Premier 46-B', 'TAM 005', 'B 7005 TAM', 46, '/images/big-bus.jpg', 'AC, Reclining Seat Lega, Dual LED TV, Karaoke, USB Charger', 2023, 'Perawatan berkala rutin', 'MAINTENANCE'],
        [byName('40 SEAT'), 'TAM Royal Toilet 40-A', 'TAM 006', 'B 7006 TAM', 40, '/images/big-bus.jpg', 'Toilet Kabin, AC, Reclining Seat Eksekutif, Dispenser, LED TV, Karaoke', 2025, 'Unit Flagship Toilet', 'READY'],
        [byName('40 SEAT'), 'TAM Royal Toilet 40-B', 'TAM 007', 'B 7007 TAM', 40, '/images/big-bus.jpg', 'Toilet Kabin, AC, Reclining Seat Eksekutif, Dispenser, LED TV, Karaoke', 2024, 'Unit Flagship Toilet', 'READY'],
        [byName('33 SEAT'), 'TAM Medium 33-A', 'TAM 008', 'B 7008 TAM', 33, '/images/medium-bus.jpg', 'AC Ducting, Reclining Seat 2-2, LED TV, Audio Karaoke, Bagasi Samping', 2024, 'Medium Long Chassis', 'READY'],
        [byName('33 SEAT'), 'TAM Medium 33-B', 'TAM 009', 'B 7009 TAM', 33, '/images/medium-bus.jpg', 'AC Ducting, Reclining Seat 2-2, LED TV, Audio Karaoke', 2023, 'Medium Long Chassis', 'READY'],
        [byName('31 SEAT'), 'TAM Medium 31-A', 'TAM 010', 'B 7010 TAM', 31, '/images/medium-bus.jpg', 'AC Ducting, Reclining Seat 2-2 Lega, LED TV, Audio Karaoke, Charger', 2024, 'Medium Executive', 'READY'],
      ];

      await conn.query(
        `INSERT INTO fleet_units
         (category_id, unit_name, unit_code, plate_number, seat_capacity, photo_url, facilities, vehicle_year, notes, operational_status)
         VALUES ?`,
        [units]
      );
      console.log('[DB] Seeded 10 fleet units.');
    }

    // 5. Seed App Settings
    const defaultSettings = [
      ['company_name', 'PT Tunas Antarnusa Muda (PO TAM)'],
      ['company_whatsapp', '6281234567890'],
      ['company_phone', '(021) 8890-1234'],
      ['company_email', 'marketing@potam.co.id'],
      ['company_address', 'Jl. Raya Pariwisata No. 88, Jakarta Timur, DKI Jakarta'],
      ['bank_accounts', 'BCA 1234567890 a.n. PT Tunas Antarnusa Muda | Mandiri 0987654321 a.n. PT Tunas Antarnusa Muda'],
    ];

    for (const [k, v] of defaultSettings) {
      await conn.query(
        'INSERT IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)',
        [k, v]
      );
    }

    console.log('[DB] Initialization complete.');
  } finally {
    await conn.end();
  }
}

initDatabase().catch((err) => {
  console.error('[DB] Init failed:', err);
  process.exit(1);
});
