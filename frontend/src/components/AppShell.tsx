import {
  Activity,
  FileText,
  FolderLock,
  LayoutDashboard,
  LogOut,
  Menu,
  Share2,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  UserCheck,
  UserCircle,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/documents/mine', label: 'My Documents', icon: FolderLock },
  { to: '/documents/shared-with-me', label: 'Shared With Me', icon: UserCheck },
  { to: '/documents/shared-by-me', label: 'Shared By Me', icon: Share2 },
  { to: '/upload', label: 'Upload Document', icon: UploadCloud },
  { to: '/audit', label: 'Audit Explorer', icon: Activity },
  { to: '/profile', label: 'User Profile', icon: UserCircle },
];

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navContent = (
    <div className="flex h-full flex-col bg-[var(--tv-surface-primary)] text-[var(--tv-text-primary)]">
      <div className="flex items-center gap-2.5 border-b border-[var(--tv-border-line)] px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--tv-surface-secondary)] border border-[var(--tv-border-line)] text-[var(--tv-accent-primary)] shadow-sm">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <Link to="/dashboard" className="text-base font-semibold tracking-tight text-[var(--tv-text-primary)]">
            TrustVault
          </Link>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--tv-text-muted)]">
            Zero-Trust Vault
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[var(--tv-accent-primary)]/15 text-[var(--tv-text-primary)] border border-[var(--tv-accent-primary)]/40'
                    : 'text-[var(--tv-text-secondary)] hover:bg-[var(--tv-surface-secondary)] hover:text-[var(--tv-text-primary)]'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0 text-[var(--tv-accent-secondary)]" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}

        {user?.role === 'ADMIN' && (
          <NavLink
            to="/admin"
            onClick={() => setMobileMenuOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-[var(--tv-accent-primary)]/15 text-[var(--tv-text-primary)] border border-[var(--tv-accent-primary)]/40'
                  : 'text-[var(--tv-text-secondary)] hover:bg-[var(--tv-surface-secondary)] hover:text-[var(--tv-text-primary)]'
              }`
            }
          >
            <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--tv-warning)]" />
            <span>Admin Dashboard</span>
          </NavLink>
        )}
      </nav>

      <div className="border-t border-[var(--tv-border-line)] p-4">
        <div className="mb-3 rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[var(--tv-accent-primary)] shrink-0" />
            <p className="truncate text-xs font-semibold text-[var(--tv-text-primary)]">{user?.displayName}</p>
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--tv-text-secondary)]">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] px-3 py-2 text-xs font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] hover:text-[var(--tv-accent-secondary)] transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--tv-bg-main)] text-[var(--tv-text-primary)] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[var(--tv-border-line)]">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#111619]/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[80vw] h-full">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-[var(--tv-text-muted)] hover:text-[var(--tv-text-primary)]"
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 border-b border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)]/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-lg border border-[var(--tv-border-line)] p-2 text-[var(--tv-text-secondary)] hover:bg-[var(--tv-surface-secondary)] hover:text-[var(--tv-text-primary)] lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-semibold text-[var(--tv-text-primary)] sm:text-xl">
                  {title}
                </h1>
                {subtitle && (
                  <p className="truncate text-xs sm:text-sm text-[var(--tv-text-secondary)]">{subtitle}</p>
                )}
              </div>
            </div>
            {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
