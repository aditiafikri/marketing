import express from 'express';
import bcrypt from 'bcryptjs';
import pool from '../db/pool.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { logActivity } from '../utils/helpers.js';

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ message: 'Username dan password wajib diisi.' });
    }

    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.password_hash, u.full_name, u.email, u.phone, u.is_active,
              r.id AS role_id, r.name AS role_name, r.label AS role_label, r.permissions
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.username = ?`,
      [username.trim()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: 'Username atau password salah.' });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res.status(403).json({ message: 'Akun Anda sedang dinonaktifkan.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ message: 'Username atau password salah.' });
    }

    const permissions = typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions;
    const token = signToken({ id: user.id, username: user.username, role: user.role_name });

    await logActivity(pool, {
      userId: user.id,
      userName: user.full_name,
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      description: `${user.full_name} (${user.role_label}) login ke panel internal.`,
    });

    res.json({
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
    res.status(500).json({ message: 'Gagal memproses login.' });
  }
});

router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

export default router;
