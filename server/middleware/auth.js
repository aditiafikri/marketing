import jwt from 'jsonwebtoken';
import pool from '../db/pool.js';

const JWT_SECRET = process.env.JWT_SECRET || 'po_tam_super_secret_jwt_key_2026_tunas_antarnusa_muda';

export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '12h' });
}

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ message: 'Autentikasi diperlukan. Silakan login kembali.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.is_active,
              r.id AS role_id, r.name AS role_name, r.label AS role_label, r.permissions
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`,
      [decoded.id]
    );

    if (rows.length === 0 || !rows[0].is_active) {
      return res.status(401).json({ message: 'Akun tidak aktif atau tidak ditemukan.' });
    }

    const user = rows[0];
    if (typeof user.permissions === 'string') {
      user.permissions = JSON.parse(user.permissions);
    }

    req.user = user;

    // Enforce Read-Only for Petugas role on all state-changing HTTP methods
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    if (isMutating && (user.role_name === 'petugas' || user.permissions?.read_only === true)) {
      return res.status(403).json({
        message: 'Akses ditolak: Akun Petugas hanya memiliki hak akses lihat saja (Read-Only).',
      });
    }

    next();
  } catch (err) {
    return res.status(401).json({ message: 'Sesi login tidak valid atau telah berakhir.' });
  }
}

export function requirePermission(permKey) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Autentikasi diperlukan.' });
    }
    if (req.user.role_name === 'admin' || req.user.permissions?.[permKey] === true) {
      return next();
    }
    return res.status(403).json({ message: 'Anda tidak memiliki hak akses untuk fitur ini.' });
  };
}
