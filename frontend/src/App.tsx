import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AuditExplorerPage } from './pages/AuditExplorerPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentPreviewPage } from './pages/DocumentPreviewPage';
import { DocumentsListPage } from './pages/DocumentsListPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { ManageSharingPage } from './pages/ManageSharingPage';
import { ProfilePage } from './pages/ProfilePage';
import { SignUpPage } from './pages/SignUpPage';
import { UploadDocumentPage } from './pages/UploadDocumentPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--tv-bg-main)] text-sm text-[var(--tv-text-secondary)]">
        Verifying authenticated session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'ADMIN') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/signup" element={<SignUpPage />} />
            <Route path="/login" element={<LoginPage />} />

            <Route
              path="/dashboard"
              element={
                <RequireAuth>
                  <DashboardPage />
                </RequireAuth>
              }
            />
            <Route
              path="/documents/mine"
              element={
                <RequireAuth>
                  <DocumentsListPage scope="mine" />
                </RequireAuth>
              }
            />
            <Route
              path="/documents/shared-with-me"
              element={
                <RequireAuth>
                  <DocumentsListPage scope="shared-with-me" />
                </RequireAuth>
              }
            />
            <Route
              path="/documents/shared-by-me"
              element={
                <RequireAuth>
                  <DocumentsListPage scope="shared-by-me" />
                </RequireAuth>
              }
            />
            <Route
              path="/upload"
              element={
                <RequireAuth>
                  <UploadDocumentPage />
                </RequireAuth>
              }
            />
            <Route
              path="/documents/:id/preview"
              element={
                <RequireAuth>
                  <DocumentPreviewPage />
                </RequireAuth>
              }
            />
            <Route
              path="/documents/:id/sharing"
              element={
                <RequireAuth>
                  <ManageSharingPage />
                </RequireAuth>
              }
            />
            <Route
              path="/audit"
              element={
                <RequireAuth>
                  <AuditExplorerPage />
                </RequireAuth>
              }
            />
            <Route
              path="/profile"
              element={
                <RequireAuth>
                  <ProfilePage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireAdmin>
                  <AdminDashboardPage />
                </RequireAdmin>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
