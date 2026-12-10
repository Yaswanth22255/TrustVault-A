import { KeyRound, ShieldCheck, UserCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../utils/format';

export function ProfilePage() {
  const { user, expiresAt, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <AppShell
      title="User Profile"
      subtitle="Authenticated identity and active HTTP-only session details"
    >
      <div className="mx-auto max-w-2xl space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-white">
              <UserCircle className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{user?.displayName}</h2>
              <p className="text-sm text-slate-500">{user?.email}</p>
            </div>
          </div>

          <dl className="mt-6 grid gap-4 sm:grid-cols-2 border-t border-slate-100 pt-6 text-sm">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-slate-400">
                User UUID
              </dt>
              <dd className="mt-1 font-mono text-xs text-slate-800 break-all">{user?.id}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Account Role
              </dt>
              <dd className="mt-1 font-semibold text-slate-900">{user?.role}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Account Created
              </dt>
              <dd className="mt-1 text-slate-700">
                {user?.createdAt ? formatDateTime(user.createdAt) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Session Expires
              </dt>
              <dd className="mt-1 text-slate-700">
                {expiresAt ? formatDateTime(expiresAt) : '—'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <KeyRound className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                Session Security
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Your session token is stored exclusively as a SHA-256 hash on the server and sent
                via an HttpOnly cookie with CSRF synchronizer protection.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="shrink-0 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            Revoke &amp; Sign Out
          </button>
        </section>
      </div>
    </AppShell>
  );
}
