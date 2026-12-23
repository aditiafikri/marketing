import express from 'express';
import bcrypt from 'bcryptjs';
import pool from '../db/pool.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { logActivity } from '../utils/helpers.js';

const router = express.Router();

// Users management
router.get('/users', authenticate, requirePermission('settings'), async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.is_active, u.created_at,
              r.id AS role_id, r.name AS role_name, r.label AS role_label
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY u.id ASC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat daftar pengguna.' });
  }
});

router.post('/users', authenticate, requirePermission('settings'), async (req, res) => {
  try {
    const { username, password, full_name, email, phone, role_id } = req.body;
    if (!username?.trim() || !password || !full_name?.trim() || !role_id) {
      return res.status(400).json({ message: 'Username, password, nama lengkap, dan role wajib diisi.' });
    }
    const hash = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      `INSERT INTO users (username, password_hash, full_name, email, phone, role_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [username.trim(), hash, full_name.trim(), email?.trim() || null, phone?.trim() || null, Number(role_id)]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'CREATE_USER',
      entityType: 'user',
      entityId: result.insertId,
      description: `Menambahkan akun pengguna baru: ${username.trim()} (${full_name.trim()}).`,
    });

    res.status(201).json({ id: result.insertId, message: 'Pengguna berhasil ditambahkan.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Username sudah digunakan.' });
    }
    res.status(500).json({ message: 'Gagal menambahkan pengguna.' });
  }
});

router.put('/users/:id', authenticate, requirePermission('settings'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { full_name, email, phone, role_id, is_active, password } = req.body;
    const [[existing]] = await pool.query('SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ message: 'Pengguna tidak ditemukan.' });

    if (password?.trim()) {
      const hash = await bcrypt.hash(password.trim(), 10);
      await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, id]);
    }

    await pool.query(
      `UPDATE users SET full_name = ?, email = ?, phone = ?, role_id = ?, is_active = ? WHERE id = ?`,
      [
        full_name?.trim() || existing.full_name,
        email !== undefined ? email.trim() : existing.email,
        phone !== undefined ? phone.trim() : existing.phone,
        role_id ? Number(role_id) : existing.role_id,
        is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
        id,
      ]
    );

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_USER',
      entityType: 'user',
      entityId: id,
      description: `Memperbarui akun pengguna ${existing.username}.`,
    });

    res.json({ message: 'Data pengguna berhasil diperbarui.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal memperbarui data pengguna.' });
  }
});

router.delete('/users/:id', authenticate, requirePermission('settings'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (id === req.user.id) {
      return res.status(400).json({ message: 'Anda tidak dapat menghapus akun yang sedang digunakan.' });
    }
    await pool.query('DELETE FROM users WHERE id = ?', [id]);
    res.json({ message: 'Pengguna berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal menghapus pengguna.' });
  }
});

// Roles & granular marketing permissions
router.get('/roles', authenticate, requirePermission('settings'), async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM roles ORDER BY id ASC');
    res.json(
      rows.map((r) => ({
        ...r,
        permissions: typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions,
      }))
    );
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat data hak akses.' });
  }
});

router.put('/roles/:id', authenticate, requirePermission('settings'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { permissions } = req.body;
    const [[role]] = await pool.query('SELECT * FROM roles WHERE id = ?', [id]);
    if (!role) return res.status(404).json({ message: 'Role tidak ditemukan.' });
    if (role.name === 'admin') {
      return res.status(400).json({ message: 'Hak akses Administrator Utama tidak dapat dikurangi.' });
    }

    await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [JSON.stringify(permissions), id]);

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_PERMISSIONS',
      entityType: 'role',
      entityId: id,
      description: `Memperbarui pengaturan hak akses untuk role ${role.label}.`,
    });

    res.json({ message: 'Hak akses berhasil disimpan.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal menyimpan hak akses.' });
  }
});

// Activity audit logs
router.get('/logs', authenticate, requirePermission('settings'), async (req, res) => {
  try {
    const limit = Math.min(200, Number(req.query.limit || 100));
    const [rows] = await pool.query(
      'SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?',
      [limit]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat log aktivitas.' });
  }
});

// App settings
router.get('/app', authenticate, async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT setting_key, setting_value FROM app_settings');
    res.json(Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value])));
  } catch (err) {
    res.status(500).json({ message: 'Gagal memuat pengaturan aplikasi.' });
  }
});

router.put('/app', authenticate, requirePermission('settings'), async (req, res) => {
  try {
    const entries = Object.entries(req.body || {});
    for (const [k, v] of entries) {
      await pool.query(
        'INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
        [k, String(v ?? '')]
      );
    }
    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'UPDATE_APP_SETTINGS',
      entityType: 'app_settings',
      description: 'Memperbarui informasi profil perusahaan dan rekening pembayaran.',
    });
    res.json({ message: 'Pengaturan perusahaan berhasil disimpan.' });
  } catch (err) {
    res.status(500).json({ message: 'Gagal menyimpan pengaturan perusahaan.' });
  }
});

// Database backup export (JSON snapshot of all operational tables)
router.get('/backup', authenticate, requirePermission('settings'), async (req, res) => {
  try {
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
      exported_by: req.user.full_name,
      database: process.env.DB_NAME || 'po_tam_marketing',
      tables: {},
    };

    for (const t of tables) {
      const [rows] = await pool.query(`SELECT * FROM \`${t}\``);
      snapshot.tables[t] = rows;
    }

    await logActivity(pool, {
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'BACKUP_DATABASE',
      entityType: 'database',
      description: `Mengunduh backup database (${tables.length} tabel).`,
    });

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="po-tam-backup-${stamp}.json"`);
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(snapshot, null, 2));
  } catch (err) {
    console.error('[Backup Error]', err);
    res.status(500).json({ message: 'Gagal membuat backup database.' });
  }
});

export default router;
