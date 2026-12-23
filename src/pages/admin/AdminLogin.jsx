import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, ShieldCheck, User } from 'lucide-react';
import TamLogo from '../../components/TamLogo';
import { useAuth } from '../../context/AuthContext';

export default function AdminLogin() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(username, password);
      navigate('/admin/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Login gagal. Periksa username dan password Anda.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0B1120] px-4 py-12">
      {/* Modern Blue Ambient Glow */}
      <div className="pointer-events-none absolute -top-40 -left-40 h-96 w-96 rounded-full bg-blue-600/25 blur-3xl" />
      <div className="pointer-events-none absolute -right-40 -bottom-40 h-96 w-96 rounded-full bg-sky-500/20 blur-3xl" />

      <div className="relative w-full max-w-md">
        <div className="mb-7 flex justify-center">
          <TamLogo light />
        </div>

        <div className="rounded-3xl border border-slate-200/90 bg-white p-8 shadow-2xl shadow-blue-950/40">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-[11px] font-bold text-blue-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            Portal Internal PO TAM
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
            Login Admin & Marketing
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Masuk untuk mengelola booking, armada, SO, pembayaran, dan laporan.
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Username
              </label>
              <div className="relative">
                <User className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin / marketing"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-slate-900 transition focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-slate-900 transition focus:bg-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 w-full rounded-xl bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110 disabled:opacity-60"
            >
              {loading ? 'Memverifikasi...' : 'Masuk Panel Internal'}
            </button>
          </form>

          <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50/70 p-3.5 text-xs text-slate-600 space-y-0.5">
            <div className="font-bold text-blue-900">Akun Default Sistem:</div>
            <div>Super Admin: <code className="font-semibold text-blue-800">admin</code> / <code className="font-semibold text-blue-800">admin123</code></div>
            <div>Marketing (Edit): <code className="font-semibold text-blue-800">marketing</code> / <code className="font-semibold text-blue-800">marketing123</code></div>
            <div>Petugas (Lihat Saja): <code className="font-semibold text-blue-800">petugas</code> / <code className="font-semibold text-blue-800">petugas123</code></div>
          </div>

          <div className="mt-5 text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-blue-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Halaman Konsumen
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
