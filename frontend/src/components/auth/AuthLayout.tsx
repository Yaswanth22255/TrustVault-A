import { ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import '../../styles/auth.css';
import { AuthBackground } from './AuthBackground';

interface AuthLayoutProps {
  headline: string;
  description: string;
  children: ReactNode;
}

export function AuthLayout({ headline, description, children }: AuthLayoutProps) {
  return (
    <div className="tv-auth-shell relative min-h-screen overflow-x-hidden selection:bg-[#6B9F94] selection:text-[#111619]">
      <AuthBackground />

      <div className="relative z-10 min-h-screen flex flex-col justify-between p-5 sm:p-8 lg:p-10">
        {/* Upper-Left Brand Identity */}
        <header className="w-full flex items-center justify-between gap-4">
          <Link to="/" className="inline-flex items-center gap-3 group focus:outline-none">
            <div className="w-9 h-9 rounded-lg bg-[#1B2529]/90 border border-[#303D40] flex items-center justify-center shrink-0 group-hover:border-[#6B9F94] transition-colors">
              <ShieldCheck className="w-5 h-5 text-[#6B9F94]" aria-hidden="true" />
            </div>
            <span className="tv-auth-display text-[17px] font-extrabold tracking-wider text-[#E8EEEC] uppercase">
              TRUSTVAULT
            </span>
          </Link>

          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1B2529]/80 border border-[#303D40] text-[11px] tv-auth-mono text-[#8BB5A9] backdrop-blur-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-[#6B9F94]" />
            SERVER-ENFORCED VAULT
          </span>
        </header>

        {/* Centered Headline + Translucent Authentication Card */}
        <main className="w-full max-w-[440px] mx-auto my-6 flex flex-col items-center gap-6">
          <div className="text-center flex flex-col gap-2">
            <h1 className="tv-auth-display text-[26px] sm:text-[32px] font-bold leading-tight tracking-tight text-[#E8EEEC] text-balance">
              {headline}
            </h1>
            <p className="text-[13.5px] sm:text-[14px] leading-relaxed text-[#A0AEAA] text-pretty">
              {description}
            </p>
          </div>

          {children}
        </main>

        {/* Minimal Honest Architecture Footer */}
        <footer className="w-full flex items-center justify-center">
          <p className="tv-auth-mono text-[11px] text-[#74827F] tracking-wide text-center">
            ARGON2ID · HTTP-ONLY SESSIONS · SHA-256 AUDIT CHAIN
          </p>
        </footer>
      </div>
    </div>
  );
}
