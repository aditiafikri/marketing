CREATE TABLE IF NOT EXISTS `roles` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(50) NOT NULL UNIQUE,
  `label` VARCHAR(100) NOT NULL,
  `permissions` JSON NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `username` VARCHAR(60) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(120) NULL,
  `phone` VARCHAR(30) NULL,
  `role_id` INT NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_users_role` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `catalog_categories` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(150) NOT NULL,
  `seat_capacity` INT NOT NULL,
  `has_toilet` TINYINT(1) NOT NULL DEFAULT 0,
  `toilet_label` VARCHAR(50) NOT NULL DEFAULT 'Non Toilet',
  `description` TEXT NULL,
  `photo_url` VARCHAR(255) NULL,
  `gallery_photos` TEXT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `fleet_units` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `category_id` INT NOT NULL,
  `unit_name` VARCHAR(120) NOT NULL,
  `unit_code` VARCHAR(50) NOT NULL UNIQUE,
  `plate_number` VARCHAR(40) NOT NULL UNIQUE,
  `seat_capacity` INT NOT NULL,
  `photo_url` VARCHAR(255) NULL,
  `facilities` TEXT NULL,
  `vehicle_year` INT NULL,
  `notes` TEXT NULL,
  `operational_status` ENUM('READY', 'BEROPERASIONAL', 'MAINTENANCE') NOT NULL DEFAULT 'READY',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_fleet_category` FOREIGN KEY (`category_id`) REFERENCES `catalog_categories`(`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `customers` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `full_name` VARCHAR(150) NOT NULL,
  `whatsapp_number` VARCHAR(35) NOT NULL,
  `address_or_institution` VARCHAR(255) NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_customer_wa` (`whatsapp_number`),
  INDEX `idx_customer_name` (`full_name`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `bookings` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `booking_number` VARCHAR(40) NOT NULL UNIQUE,
  `so_number` VARCHAR(60) NULL,
  `customer_id` INT NOT NULL,
  `category_id` INT NOT NULL,
  `fleet_unit_id` INT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `total_days` INT NOT NULL,
  `pickup_point` VARCHAR(255) NOT NULL,
  `destination` VARCHAR(255) NOT NULL,
  `route` TEXT NULL,
  `passenger_count` INT NOT NULL,
  `bus_count` INT NOT NULL DEFAULT 1,
  `backup_units` TEXT NULL,
  `trip_purpose` VARCHAR(150) NULL,
  `notes` TEXT NULL,
  `validation_status` ENUM('BARU', 'MENUNGGU_PEMERIKSAAN', 'DISETUJUI', 'DITOLAK', 'MINTA_PERUBAHAN_JADWAL', 'DIBATALKAN') NOT NULL DEFAULT 'BARU',
  `rejection_reason` TEXT NULL,
  `driver_name` VARCHAR(120) NULL,
  `crew_name` VARCHAR(120) NULL,
  `total_rental_price` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  `total_paid` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  `remaining_amount` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  `payment_status` ENUM('BELUM PANJAR', 'SUDAH PANJAR', 'LUNAS') NOT NULL DEFAULT 'BELUM PANJAR',
  `approved_by` INT NULL,
  `approved_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_bookings_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`),
  CONSTRAINT `fk_bookings_category` FOREIGN KEY (`category_id`) REFERENCES `catalog_categories`(`id`),
  CONSTRAINT `fk_bookings_fleet` FOREIGN KEY (`fleet_unit_id`) REFERENCES `fleet_units`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bookings_approver` FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  INDEX `idx_bookings_dates` (`start_date`, `end_date`),
  INDEX `idx_bookings_validation` (`validation_status`),
  INDEX `idx_bookings_payment` (`payment_status`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `fleet_schedules` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `fleet_unit_id` INT NOT NULL,
  `booking_id` INT NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `status` ENUM('ACTIVE', 'RELEASED', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
  `notes` TEXT NULL,
  `created_by` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_sched_fleet` FOREIGN KEY (`fleet_unit_id`) REFERENCES `fleet_units`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sched_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sched_user` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  INDEX `idx_sched_overlap` (`fleet_unit_id`, `status`, `start_date`, `end_date`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `surat_orders` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `booking_id` INT NOT NULL,
  `file_path` VARCHAR(255) NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `file_type` VARCHAR(80) NOT NULL,
  `version` INT NOT NULL DEFAULT 1,
  `is_current` TINYINT(1) NOT NULL DEFAULT 1,
  `notes` TEXT NULL,
  `uploaded_by` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_so_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_so_user` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  INDEX `idx_so_booking` (`booking_id`, `is_current`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payment_settings` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `booking_id` INT NOT NULL UNIQUE,
  `harga_sewa_bus` ENUM('INCLUDE', 'TIDAK INCLUDE') NOT NULL DEFAULT 'INCLUDE',
  `uang_panjar_dp` ENUM('INCLUDE', 'TIDAK INCLUDE') NOT NULL DEFAULT 'INCLUDE',
  `uang_tol` ENUM('INCLUDE', 'TIDAK INCLUDE') NOT NULL DEFAULT 'TIDAK INCLUDE',
  `updated_by` INT NULL,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_ps_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ps_user` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payment_proofs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `booking_id` INT NOT NULL,
  `source` ENUM('CONSUMER', 'MARKETING') NOT NULL DEFAULT 'CONSUMER',
  `payment_type` ENUM('DP', 'PEMBAYARAN_BERIKUTNYA', 'PELUNASAN') NOT NULL DEFAULT 'DP',
  `transfer_amount` DECIMAL(15,2) NULL,
  `transfer_date` DATE NULL,
  `sender_name` VARCHAR(150) NULL,
  `destination_account` VARCHAR(150) NULL,
  `file_path` VARCHAR(255) NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `notes` TEXT NULL,
  `verification_status` ENUM('MENUNGGU VERIFIKASI', 'DIVERIFIKASI', 'DITOLAK') NOT NULL DEFAULT 'MENUNGGU VERIFIKASI',
  `rejection_reason` TEXT NULL,
  `verified_by` INT NULL,
  `verified_at` DATETIME NULL,
  `uploaded_by` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_proof_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_proof_verifier` FOREIGN KEY (`verified_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_proof_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  INDEX `idx_proof_status` (`verification_status`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payments` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `booking_id` INT NOT NULL,
  `proof_id` INT NULL,
  `payment_type` ENUM('DP', 'PEMBAYARAN_BERIKUTNYA', 'PELUNASAN') NOT NULL DEFAULT 'DP',
  `amount` DECIMAL(15,2) NOT NULL,
  `payment_date` DATE NOT NULL,
  `notes` TEXT NULL,
  `recorded_by` INT NULL,
  `verified_by` INT NULL,
  `verified_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_pay_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pay_proof` FOREIGN KEY (`proof_id`) REFERENCES `payment_proofs`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_pay_recorder` FOREIGN KEY (`recorded_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_pay_verifier` FOREIGN KEY (`verified_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  INDEX `idx_pay_booking` (`booking_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `activity_logs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NULL,
  `user_name` VARCHAR(120) NOT NULL,
  `action` VARCHAR(100) NOT NULL,
  `entity_type` VARCHAR(60) NOT NULL,
  `entity_id` INT NULL,
  `booking_number` VARCHAR(40) NULL,
  `description` TEXT NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_log_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  INDEX `idx_log_created` (`created_at`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `app_settings` (
  `setting_key` VARCHAR(100) PRIMARY KEY,
  `setting_value` TEXT NULL,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
