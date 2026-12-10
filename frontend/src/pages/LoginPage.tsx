import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthCard } from '../components/auth/AuthCard';
import { AuthLayout } from '../components/auth/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError } from '../lib/apiClient';

export function LoginPage() {
  const { login } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      notify('success', 'Authenticated session started');
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid email or password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      headline="Your files. Your rules. Your security."
      description="Share sensitive documents with the right people, control what they can do, and stay informed about every interaction."
    >
      <AuthCard
        heading="Welcome to TrustVault"
        subtitle="Your secure workspace is just one step away."
        error={error}
        footer={
          <p>
            New to TrustVault?{' '}
            <Link
              to="/signup"
              className="font-medium text-[#8BB5A9] hover:text-[#6B9F94] focus-visible:outline-none focus-visible:underline"
            >
              Create your secure account.
            </Link>
          </p>
        }
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="email" className="text-[13px] font-medium text-[#E8EEEC]">
              Email Address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email address"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#111619]/90 border border-[#303D40] text-[14px] text-[#E8EEEC] placeholder:text-[#74827F] focus:outline-none focus:border-[#6B9F94] focus:ring-1 focus:ring-[#6B9F94] transition-colors duration-150"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="text-[13px] font-medium text-[#E8EEEC]">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-lg bg-[#111619]/90 border border-[#303D40] text-[14px] text-[#E8EEEC] placeholder:text-[#74827F] focus:outline-none focus:border-[#6B9F94] focus:ring-1 focus:ring-[#6B9F94] transition-colors duration-150"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#74827F] hover:text-[#E8EEEC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6B9F94] transition-colors duration-150"
              >
                {showPassword ? (
                  <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                ) : (
                  <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 w-full py-2.5 px-4 rounded-lg bg-[#6B9F94] text-[#111619] font-semibold text-[14px] hover:bg-[#8BB5A9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#1B2529] focus-visible:ring-[#6B9F94] disabled:opacity-60 transition-colors duration-150 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {submitting && <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />}
            <span>{submitting ? 'Verifying...' : 'Access My Vault'}</span>
          </button>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}
