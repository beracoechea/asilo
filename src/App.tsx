import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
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
import { NotificationsPage } from './pages/NotificationsPage';
import { MedicationInventoryPage } from './pages/MedicationInventoryPage';
import { SchedulePage } from './pages/SchedulePage';
import { PaymentsPage } from './pages/PaymentsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { UsersManagementPage } from './pages/UsersManagementPage';
import type { AppModuleKey, UserRole } from './types';

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 rounded-3xl bg-sage-600 text-white flex items-center justify-center shadow-warm animate-pulse mb-4">
        <HeartHandshake className="w-8 h-8" />
      </div>
      <p className="text-base font-extrabold text-ink">Cargando AsiloCare...</p>
      <p className="text-xs text-ink-muted mt-1">Verificando permisos y caché seguro</p>
    </div>
  );
}

function ProtectedRoute({
  allowedRoles,
  requiredModule,
  allowFamilyPatient = false,
  children,
}: {
  allowedRoles?: UserRole[];
  requiredModule?: AppModuleKey;
  allowFamilyPatient?: boolean;
  children: React.ReactNode;
}) {
  const {
    loadingAuth,
    firebaseUser,
    profile,
    needsBootstrap,
    canView,
    getDefaultRouteForUser,
  } = useApp();

  if (loadingAuth) {
    return <LoadingScreen />;
  }

  if (!firebaseUser || needsBootstrap || !profile) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return <Navigate to={getDefaultRouteForUser(profile)} replace />;
  }

  if (requiredModule) {
    const allowedByFamily = allowFamilyPatient && profile.role === 'family';
    if (!allowedByFamily && !canView(requiredModule)) {
      return <Navigate to={getDefaultRouteForUser(profile)} replace />;
    }
  }

  return <AppShell>{children}</AppShell>;
}

function RootRedirect() {
  const { loadingAuth, profile, getDefaultRouteForUser } = useApp();
  if (loadingAuth) return <LoadingScreen />;
  return <Navigate to={getDefaultRouteForUser(profile)} replace />;
}

function LegacyStatsRedirect() {
  const { loadingAuth, profile, residents, getDefaultRouteForUser } = useApp();
  const [searchParams] = useSearchParams();
  if (loadingAuth) return <LoadingScreen />;
  if (!profile) return <Navigate to="/login" replace />;
  if (profile.role === 'family') return <Navigate to="/family" replace />;
  const rid = searchParams.get('residentId') || residents[0]?.id;
  if (rid) return <Navigate to={`/residents/${rid}?tab=stats`} replace />;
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

        {/* Apartado del Paciente / Familiar */}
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

        {/* Gestión Administrativa y Matriz de Usuarios */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute requiredModule="admin">
              <AdminDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/users"
          element={
            <ProtectedRoute requiredModule="users">
              <UsersManagementPage />
            </ProtectedRoute>
          }
        />

        {/* Módulos Clínicos y Operativos (controlados por matriz Ver/Editar) */}
        <Route
          path="/residents"
          element={
            <ProtectedRoute requiredModule="residents">
              <ResidentsDirectoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/residents/:residentId"
          element={
            <ProtectedRoute requiredModule="residents" allowFamilyPatient>
              <ResidentClinicalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/handoff"
          element={
            <ProtectedRoute requiredModule="handoff">
              <ShiftHandoffPage />
            </ProtectedRoute>
          }
        />
        <Route path="/stats" element={<LegacyStatsRedirect />} />
        <Route
          path="/notifications"
          element={
            <ProtectedRoute requiredModule="notifications" allowFamilyPatient>
              <NotificationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/medications"
          element={
            <ProtectedRoute requiredModule="medications">
              <MedicationInventoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/schedule"
          element={
            <ProtectedRoute requiredModule="schedule" allowFamilyPatient>
              <SchedulePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/payments"
          element={
            <ProtectedRoute requiredModule="payments" allowFamilyPatient>
              <PaymentsPage />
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
