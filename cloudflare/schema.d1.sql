-- =====================================================================
-- PO TAM — PT Tunas Antarnusa Muda
-- Cloudflare D1 (SQLite) Complete Schema + Initial Seed Data
-- Jalankan di Cloudflare D1:
--   npx wrangler d1 execute po-tam-marketing-db --remote --file=./cloudflare/schema.d1.sql
-- =====================================================================

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  permissions TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  role_id INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS catalog_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  seat_capacity INTEGER NOT NULL,
  has_toilet INTEGER NOT NULL DEFAULT 0,
  toilet_label TEXT NOT NULL DEFAULT 'Non Toilet',
  description TEXT,
  photo_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fleet_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL,
  unit_name TEXT NOT NULL,
  unit_code TEXT NOT NULL UNIQUE,
  plate_number TEXT NOT NULL UNIQUE,
  seat_capacity INTEGER NOT NULL,
  photo_url TEXT,
  facilities TEXT,
  vehicle_year INTEGER,
  notes TEXT,
  operational_status TEXT NOT NULL DEFAULT 'READY',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (category_id) REFERENCES catalog_categories(id)
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  whatsapp_number TEXT NOT NULL,
  address_or_institution TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_number TEXT NOT NULL UNIQUE,
  so_number TEXT,
  customer_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  fleet_unit_id INTEGER,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  total_days INTEGER NOT NULL,
  pickup_point TEXT NOT NULL,
  destination TEXT NOT NULL,
  route TEXT,
  passenger_count INTEGER NOT NULL,
  bus_count INTEGER NOT NULL DEFAULT 1,
  trip_purpose TEXT,
  notes TEXT,
  validation_status TEXT NOT NULL DEFAULT 'BARU',
  rejection_reason TEXT,
  driver_name TEXT,
  crew_name TEXT,
  total_rental_price REAL NOT NULL DEFAULT 0,
  total_paid REAL NOT NULL DEFAULT 0,
  remaining_amount REAL NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'BELUM PANJAR',
  approved_by INTEGER,
  approved_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (category_id) REFERENCES catalog_categories(id),
  FOREIGN KEY (fleet_unit_id) REFERENCES fleet_units(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS fleet_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fleet_unit_id INTEGER NOT NULL,
  booking_id INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  notes TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (fleet_unit_id) REFERENCES fleet_units(id) ON DELETE CASCADE,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS surat_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL,
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  is_current INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  uploaded_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payment_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL UNIQUE,
  harga_sewa_bus TEXT NOT NULL DEFAULT 'INCLUDE',
  uang_panjar_dp TEXT NOT NULL DEFAULT 'INCLUDE',
  uang_tol TEXT NOT NULL DEFAULT 'TIDAK INCLUDE',
  updated_by INTEGER,
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payment_proofs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'CONSUMER',
  payment_type TEXT NOT NULL DEFAULT 'DP',
  transfer_amount REAL,
  transfer_date TEXT,
  sender_name TEXT,
  destination_account TEXT,
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  notes TEXT,
  verification_status TEXT NOT NULL DEFAULT 'MENUNGGU VERIFIKASI',
  rejection_reason TEXT,
  verified_by INTEGER,
  verified_at TEXT,
  uploaded_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL,
  proof_id INTEGER,
  payment_type TEXT NOT NULL DEFAULT 'DP',
  amount REAL NOT NULL,
  payment_date TEXT NOT NULL,
  notes TEXT,
  recorded_by INTEGER,
  verified_by INTEGER,
  verified_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (proof_id) REFERENCES payment_proofs(id) ON DELETE SET NULL,
  FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  booking_number TEXT,
  description TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Storage table for uploaded images & PDFs on Cloudflare D1 (works out-of-the-box without R2)
CREATE TABLE IF NOT EXISTS uploaded_files (
  id TEXT PRIMARY KEY,
  folder TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_bookings_validation ON bookings(validation_status);
CREATE INDEX IF NOT EXISTS idx_bookings_payment ON bookings(payment_status);
CREATE INDEX IF NOT EXISTS idx_sched_overlap ON fleet_schedules(fleet_unit_id, status, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_proof_status ON payment_proofs(verification_status);
CREATE INDEX IF NOT EXISTS idx_pay_booking ON payments(booking_id);

-- =====================================================================
-- INITIAL SEED DATA (Idempotent)
-- =====================================================================

INSERT OR IGNORE INTO roles (id, name, label, permissions) VALUES
(1, 'admin', 'Super Admin', '{"dashboard":true,"bookings":true,"tenants":true,"catalog":true,"fleet":true,"calendar":true,"payments":true,"proofs":true,"reports":true,"settings":true,"can_approve_booking":true,"can_verify_payment":true,"can_upload_so":true,"can_manage_users":true,"read_only":false}'),
(2, 'marketing', 'Marketing', '{"dashboard":true,"bookings":true,"tenants":true,"catalog":true,"fleet":true,"calendar":true,"payments":true,"proofs":true,"reports":true,"settings":false,"can_approve_booking":true,"can_verify_payment":true,"can_upload_so":true,"can_manage_users":false,"read_only":false}'),
(3, 'petugas', 'Petugas (Lihat Saja)', '{"dashboard":true,"bookings":true,"tenants":true,"catalog":true,"fleet":true,"calendar":true,"payments":true,"proofs":true,"reports":true,"settings":false,"can_approve_booking":false,"can_verify_payment":false,"can_upload_so":false,"can_manage_users":false,"read_only":true}');

-- Default users (passwords will be verified/hashed via bcrypt; seeded with plain-fallback markers upgraded automatically on first login or pre-hashed below):
-- admin / admin123 | marketing / marketing123 | petugas / petugas123
INSERT OR IGNORE INTO users (id, username, password_hash, full_name, email, phone, role_id) VALUES
(1, 'admin', '$2a$10$p6mpi43JBf4LlphoKBHhTuIiGkc9pAN7cI/BIHGc9TOC.BZwGy1la', 'Super Admin PO TAM', 'admin@potam.co.id', '081234567890', 1),
(2, 'marketing', '$2a$10$JFGq3k/1JgDxi6qUdh8PQevtMl28Yhq4VZ6Nwq4QxbKXVRtM7PQs6', 'Marketing PO TAM', 'marketing@potam.co.id', '081298765432', 2),
(3, 'petugas', '$2a$10$95IFtx8YA/C5kLCH5hhgH.o1m7b80osOeH6UunJLKNWmET1mUKcOS', 'Petugas Operasional', 'petugas@potam.co.id', '081200000001', 3);

INSERT OR IGNORE INTO catalog_categories (id, name, seat_capacity, has_toilet, toilet_label, description, photo_url, is_active, sort_order) VALUES
(1, 'BIG BUS 48 SEAT (NON TOILET)', 48, 0, 'Non Toilet', 'Armada Big Bus berkapasitas maksimal 48 penumpang dengan kabin luas, reclining seat ergonomis, AC dingin merata, audio karaoke, dan bagasi lapang.', '/images/big-bus.jpg', 1, 1),
(2, 'BIG BUS 46 SEAT (NON TOILET)', 46, 0, 'Non Toilet', 'Big Bus Pariwisata konfigurasi 46 kursi dengan legroom lebih lega, hiburan LED TV ganda, port charger di setiap baris, dan suspensi udara nyaman.', '/images/big-bus.jpg', 1, 2),
(3, 'BIG BUS 40 SEAT (TOILET)', 40, 1, 'Toilet', 'Armada Big Bus Executive 40 kursi dilengkapi fasilitas toilet bersih di dalam kabin, legroom ekstra luas, dan kenyamanan premium untuk perjalanan lintas kota.', '/images/big-bus.jpg', 1, 3),
(4, 'MEDIUM BUS 33 SEAT (NON TOILET)', 33, 0, 'Non Toilet', 'Medium Bus modern berkapasitas 33 penumpang yang lincah menjangkau destinasi wisata perbukitan dan jalan menengah dengan fasilitas multimedia lengkap.', '/images/medium-bus.jpg', 1, 4),
(5, 'MEDIUM BUS 31 SEAT (NON TOILET)', 31, 0, 'Non Toilet', 'Medium Bus 31 kursi dengan konfigurasi kabin lega, ideal untuk rombongan keluarga besar, gathering kantor, dan perjalanan dinas.', '/images/medium-bus.jpg', 1, 5);

INSERT OR IGNORE INTO fleet_units (id, category_id, unit_name, unit_code, plate_number, seat_capacity, photo_url, notes, operational_status) VALUES
(1, 1, 'TAM Executive 48-A', 'TAM 001', 'B 7001 TAM', 48, '/images/big-bus.jpg', 'Unit Jetbus 5 HD', 'READY'),
(2, 1, 'TAM Executive 48-B', 'TAM 002', 'B 7002 TAM', 48, '/images/big-bus.jpg', 'Unit Jetbus 5 HD', 'READY'),
(3, 1, 'TAM Executive 48-C', 'TAM 003', 'B 7003 TAM', 48, '/images/big-bus.jpg', 'Unit Jetbus 3+ MHD', 'READY'),
(4, 2, 'TAM Premier 46-A', 'TAM 004', 'B 7004 TAM', 46, '/images/big-bus.jpg', 'Unit SHD', 'READY'),
(5, 2, 'TAM Premier 46-B', 'TAM 005', 'B 7005 TAM', 46, '/images/big-bus.jpg', 'Perawatan berkala rutin', 'MAINTENANCE'),
(6, 3, 'TAM Royal Toilet 40-A', 'TAM 006', 'B 7006 TAM', 40, '/images/big-bus.jpg', 'Unit Flagship Toilet', 'READY'),
(7, 3, 'TAM Royal Toilet 40-B', 'TAM 007', 'B 7007 TAM', 40, '/images/big-bus.jpg', 'Unit Flagship Toilet', 'READY'),
(8, 4, 'TAM Medium 33-A', 'TAM 008', 'B 7008 TAM', 33, '/images/medium-bus.jpg', 'Medium Long Chassis', 'READY'),
(9, 4, 'TAM Medium 33-B', 'TAM 009', 'B 7009 TAM', 33, '/images/medium-bus.jpg', 'Medium Long Chassis', 'READY'),
(10, 5, 'TAM Medium 31-A', 'TAM 010', 'B 7010 TAM', 31, '/images/medium-bus.jpg', 'Medium Executive', 'READY');

INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES
('company_name', 'PT Tunas Antarnusa Muda (PO TAM)'),
('company_whatsapp', '6281234567890'),
('company_phone', '(021) 8890-1234'),
('company_email', 'marketing@potam.co.id'),
('company_address', 'Jl. Raya Pariwisata No. 88, Jakarta Timur, DKI Jakarta'),
('bank_accounts', 'BCA 1234567890 a.n. PT Tunas Antarnusa Muda | Mandiri 0987654321 a.n. PT Tunas Antarnusa Muda');
