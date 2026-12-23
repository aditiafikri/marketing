import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import LandingPage from './pages/LandingPage';
import AdminLogin from './pages/admin/AdminLogin';
import AdminLayout from './components/AdminLayout';
import DashboardPage from './pages/admin/DashboardPage';
import BookingsPage from './pages/admin/BookingsPage';
import TenantsPage from './pages/admin/TenantsPage';
import CatalogPage from './pages/admin/CatalogPage';
import FleetPage from './pages/admin/FleetPage';
import CalendarPage from './pages/admin/CalendarPage';
import PaymentsPage from './pages/admin/PaymentsPage';
import ProofsPage from './pages/admin/ProofsPage';
import ReportsPage from './pages/admin/ReportsPage';
import SettingsPage from './pages/admin/SettingsPage';

function ProtectedRoute({ children, perm }) {
  const { user, loading, hasPerm } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-semibold text-blue-700">
        Memuat sesi PO TAM...
      </div>
    );
  }
  if (!user) return <Navigate to="/admin/login" replace />;
  if (perm && !hasPerm(perm)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm font-semibold text-amber-900">
        Anda tidak memiliki hak akses untuk membuka halaman ini. Hubungi Administrator Utama.
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/admin/login" element={<AdminLogin />} />

          <Route
            path="/admin"
            element={
              <ProtectedRoute>
                <AdminLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="dashboard" element={<ProtectedRoute perm="dashboard"><DashboardPage /></ProtectedRoute>} />
            <Route path="bookings" element={<ProtectedRoute perm="bookings"><BookingsPage /></ProtectedRoute>} />
            <Route path="tenants" element={<ProtectedRoute perm="tenants"><TenantsPage /></ProtectedRoute>} />
            <Route path="catalog" element={<Navigate to="/admin/fleet?tab=catalog" replace />} />
            <Route path="fleet" element={<ProtectedRoute perm="fleet"><FleetPage /></ProtectedRoute>} />
            <Route path="calendar" element={<ProtectedRoute perm="calendar"><CalendarPage /></ProtectedRoute>} />
            <Route path="payments" element={<ProtectedRoute perm="payments"><PaymentsPage /></ProtectedRoute>} />
            <Route path="proofs" element={<ProtectedRoute perm="proofs"><ProofsPage /></ProtectedRoute>} />
            <Route path="reports" element={<ProtectedRoute perm="reports"><ReportsPage /></ProtectedRoute>} />
            <Route path="settings" element={<ProtectedRoute perm="settings"><SettingsPage /></ProtectedRoute>} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
