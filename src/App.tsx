import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { HeartHandshake } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { AppShell } from './components/AppShell';
import { PwaBanner } from './components/PwaBanner';
import { LoginPage } from './pages/LoginPage';
import { ResidentSelectorPage } from './pages/ResidentSelectorPage';
import { FamilyDashboardPage } from './pages/FamilyDashboardPage';
import { ResidentsDirectoryPage } from './pages/ResidentsDirectoryPage';
import { ResidentClinicalPage } from './pages/ResidentClinicalPage';
import { ShiftHandoffPage } from './pages/ShiftHandoffPage';
import { StatsComparisonPage } from './pages/StatsComparisonPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { MedicationInventoryPage } from './pages/MedicationInventoryPage';
import { SchedulePage } from './pages/SchedulePage';
import { PaymentsPage } from './pages/PaymentsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import type { UserRole } from './types';

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 rounded-3xl bg-sage-600 text-white flex items-center justify-center shadow-warm animate-pulse mb-4">
        <HeartHandshake className="w-8 h-8" />
      </div>
      <p className="text-base font-extrabold text-ink">Cargando AsiloCare...</p>
      <p className="text-xs text-ink-muted mt-1">Sincronizando residencia y caché seguro</p>
    </div>
  );
}

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}) {
  const { loadingAuth, firebaseUser, profile, needsBootstrap, getDefaultRouteForUser } = useApp();

  if (loadingAuth) {
    return <LoadingScreen />;
  }

  if (!firebaseUser || needsBootstrap || !profile) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return <Navigate to={getDefaultRouteForUser(profile)} replace />;
  }

  return <AppShell>{children}</AppShell>;
}

function RootRedirect() {
  const { loadingAuth, profile, getDefaultRouteForUser } = useApp();
  if (loadingAuth) return <LoadingScreen />;
  return <Navigate to={getDefaultRouteForUser(profile)} replace />;
}

function AppRoutes() {
  const { loadingAuth, profile, needsBootstrap, getDefaultRouteForUser } = useApp();

  return (
    <>
      <Routes>
        <Route
          path="/login"
          element={
            !loadingAuth && profile && !needsBootstrap ? (
              <Navigate to={getDefaultRouteForUser(profile)} replace />
            ) : (
              <LoginPage />
            )
          }
        />

        {/* Bloque 1: Selector y Seguimiento Familiar */}
        <Route
          path="/select-resident"
          element={
            <ProtectedRoute allowedRoles={['family']}>
              <ResidentSelectorPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/family"
          element={
            <ProtectedRoute allowedRoles={['family']}>
              <FamilyDashboardPage />
            </ProtectedRoute>
          }
        />

        {/* Bloque 2: Operación Clínica y Estadísticas Comparativas */}
        <Route
          path="/residents"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff']}>
              <ResidentsDirectoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/residents/:residentId"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff', 'family']}>
              <ResidentClinicalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/handoff"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff']}>
              <ShiftHandoffPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/stats"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff', 'family']}>
              <StatsComparisonPage />
            </ProtectedRoute>
          }
        />

        {/* Bloque 3: Notificaciones, Botiquín, Agenda, Dirección y Pagos */}
        <Route
          path="/notifications"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff', 'family']}>
              <NotificationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/medications"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff']}>
              <MedicationInventoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/schedule"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff', 'family']}>
              <SchedulePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/payments"
          element={
            <ProtectedRoute allowedRoles={['admin', 'staff', 'family']}>
              <PaymentsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminDashboardPage />
            </ProtectedRoute>
          }
        />

        <Route path="/" element={<RootRedirect />} />
        <Route path="*" element={<RootRedirect />} />
      </Routes>
      <PwaBanner />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  );
}
