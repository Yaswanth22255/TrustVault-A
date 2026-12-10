import { AlertCircle } from 'lucide-react';
import type { ReactNode } from 'react';

interface AuthCardProps {
  heading: string;
  subtitle: string;
  error?: string | null;
  footer?: ReactNode;
  children: ReactNode;
}

export function AuthCard({ heading, subtitle, error, footer, children }: AuthCardProps) {
  return (
    <section
      aria-label={heading}
      className="w-full max-w-[400px] p-6 sm:p-7 rounded-xl bg-[#1B2529]/85 backdrop-blur-md border border-[#303D40] shadow-2xl flex flex-col gap-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="tv-auth-display text-[20px] font-bold tracking-tight text-[#E8EEEC]">
          {heading}
        </h2>
        <p className="text-[13px] text-[#A0AEAA]">{subtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="p-3 rounded-lg border border-[#E07A7A]/40 bg-[#2A181A] text-[#E07A7A] text-[13px] flex items-center gap-2"
        >
          <AlertCircle className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {children}

      {footer && (
        <div className="text-center text-[13px] text-[#A0AEAA] pt-3 border-t border-[#303D40]/70">
          {footer}
        </div>
      )}
    </section>
  );
}
