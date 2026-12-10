import { useEffect, useRef, useState } from 'react';

export function AuthBackground() {
  const parallaxRef = useRef<HTMLDivElement | null>(null);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      if (parallaxRef.current) {
        parallaxRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
      }
      return;
    }

    const handleMouseMove = (e: MouseEvent) => {
      if (!parallaxRef.current) return;
      const rx = e.clientX / window.innerWidth - 0.5;
      const ry = e.clientY / window.innerHeight - 0.5;
      parallaxRef.current.style.transform = `translate3d(${rx * -16}px, ${ry * -12}px, 0)`;
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [prefersReducedMotion]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#111619]"
    >
      {/* Subtle Architectural Grid */}
      <div
        className="absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #8BB5A9 1px, transparent 1px), linear-gradient(to bottom, #8BB5A9 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Gentle Security Scanning Sweep */}
      {!prefersReducedMotion && (
        <div
          className="tv-scan-line absolute inset-x-0 top-0 h-28"
          style={{
            background:
              'linear-gradient(to bottom, transparent, rgba(107, 159, 148, 0.14), transparent)',
          }}
        />
      )}

      {/* Parallax Full-Viewport SVG Network */}
      <div
        ref={parallaxRef}
        className="absolute inset-0 transition-transform duration-300 ease-out"
      >
        <svg
          viewBox="0 0 1440 900"
          fill="none"
          className="h-full w-full object-cover"
          preserveAspectRatio="xMidYMid slice"
        >
          {/* Central Subtle Vault Geometric Rings */}
          <g transform="translate(720, 450)">
            <circle
              r="310"
              stroke="#303D40"
              strokeWidth="1"
              strokeOpacity="0.45"
              strokeDasharray="6 8"
            />
            <circle r="230" stroke="#6B9F94" strokeWidth="1" className="tv-vault-ring" />
            <path
              d="M 0 -170 L 147 -85 V 85 L 0 170 L -147 85 V -85 Z"
              stroke="#303D40"
              strokeWidth="1"
              strokeOpacity="0.4"
            />
          </g>

          {/* Interconnected Network Paths across Full Viewport */}
          <path
            id="tv-net-p1"
            d="M 160 210 Q 410 310 620 410"
            stroke="#303D40"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <path
            id="tv-net-p2"
            d="M 1270 190 Q 1010 300 820 410"
            stroke="#303D40"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <path
            id="tv-net-p3"
            d="M 190 710 Q 430 590 620 490"
            stroke="#303D40"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <path
            id="tv-net-p4"
            d="M 1240 720 Q 990 595 820 490"
            stroke="#303D40"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <path
            id="tv-net-p5"
            className="hidden sm:block"
            d="M 280 120 Q 720 60 1150 130"
            stroke="#303D40"
            strokeWidth="1"
            strokeOpacity="0.55"
          />
          <path
            id="tv-net-p6"
            className="hidden sm:block"
            d="M 240 800 Q 720 845 1190 790"
            stroke="#303D40"
            strokeWidth="1"
            strokeOpacity="0.55"
          />

          {/* Travelling Data Particles (paused/omitted when reduced motion is preferred) */}
          {!prefersReducedMotion && (
            <>
              <circle r="3" fill="#8BB5A9">
                <animateMotion dur="7s" repeatCount="indefinite">
                  <mpath href="#tv-net-p1" />
                </animateMotion>
              </circle>
              <circle r="2.5" fill="#6B9F94">
                <animateMotion dur="8.2s" begin="1.4s" repeatCount="indefinite">
                  <mpath href="#tv-net-p2" />
                </animateMotion>
              </circle>
              <circle r="3" fill="#8BB5A9">
                <animateMotion dur="7.6s" begin="0.8s" repeatCount="indefinite">
                  <mpath href="#tv-net-p3" />
                </animateMotion>
              </circle>
              <circle r="2.5" fill="#6B9F94">
                <animateMotion dur="8.5s" begin="2.2s" repeatCount="indefinite">
                  <mpath href="#tv-net-p4" />
                </animateMotion>
              </circle>
            </>
          )}

          {/* Floating Digital Document 1 (Upper Left) */}
          <g transform="translate(88, 160)">
            <g className="tv-doc-drift-a">
              <rect
                width="172"
                height="64"
                rx="8"
                fill="#1B2529"
                fillOpacity="0.78"
                stroke="#303D40"
                strokeWidth="1"
              />
              <rect
                x="14"
                y="14"
                width="20"
                height="24"
                rx="3"
                fill="#222E32"
                stroke="#6B9F94"
                strokeWidth="1"
              />
              <text
                x="44"
                y="25"
                fill="#E8EEEC"
                fontFamily="Inter, sans-serif"
                fontSize="11.5"
                fontWeight="500"
              >
                Board_Deck_Q4.pdf
              </text>
              <text
                x="44"
                y="42"
                fill="#74827F"
                fontFamily="JetBrains Mono, monospace"
                fontSize="9.5"
              >
                PRIVATE · VIEW ONLY
              </text>
            </g>
          </g>

          {/* Floating Digital Document 2 (Upper Right) */}
          <g transform="translate(1168, 152)">
            <g className="tv-doc-drift-b">
              <rect
                width="176"
                height="64"
                rx="8"
                fill="#1B2529"
                fillOpacity="0.78"
                stroke="#303D40"
                strokeWidth="1"
              />
              <rect
                x="14"
                y="14"
                width="20"
                height="24"
                rx="3"
                fill="#222E32"
                stroke="#8BB5A9"
                strokeWidth="1"
              />
              <text
                x="44"
                y="25"
                fill="#E8EEEC"
                fontFamily="Inter, sans-serif"
                fontSize="11.5"
                fontWeight="500"
              >
                Series_C_Terms.docx
              </text>
              <text
                x="44"
                y="42"
                fill="#74827F"
                fontFamily="JetBrains Mono, monospace"
                fontSize="9.5"
              >
                ROLE-GATED · DOWNLOAD
              </text>
            </g>
          </g>

          {/* Floating Digital Document 3 (Lower Left) */}
          <g className="hidden sm:block" transform="translate(112, 672)">
            <g className="tv-doc-drift-c">
              <rect
                width="172"
                height="64"
                rx="8"
                fill="#1B2529"
                fillOpacity="0.78"
                stroke="#303D40"
                strokeWidth="1"
              />
              <rect
                x="14"
                y="14"
                width="20"
                height="24"
                rx="3"
                fill="#222E32"
                stroke="#6B9F94"
                strokeWidth="1"
              />
              <text
                x="44"
                y="25"
                fill="#E8EEEC"
                fontFamily="Inter, sans-serif"
                fontSize="11.5"
                fontWeight="500"
              >
                SOC2_Report.pdf
              </text>
              <text
                x="44"
                y="42"
                fill="#74827F"
                fontFamily="JetBrains Mono, monospace"
                fontSize="9.5"
              >
                SHA-256 AUDITED · #09
              </text>
            </g>
          </g>

          {/* Floating Digital Document 4 (Lower Right) */}
          <g className="hidden sm:block" transform="translate(1148, 680)">
            <g className="tv-doc-drift-a">
              <rect
                width="172"
                height="64"
                rx="8"
                fill="#1B2529"
                fillOpacity="0.78"
                stroke="#303D40"
                strokeWidth="1"
              />
              <rect
                x="14"
                y="14"
                width="20"
                height="24"
                rx="3"
                fill="#222E32"
                stroke="#8BB5A9"
                strokeWidth="1"
              />
              <text
                x="44"
                y="25"
                fill="#E8EEEC"
                fontFamily="Inter, sans-serif"
                fontSize="11.5"
                fontWeight="500"
              >
                Vendor_DPA.pdf
              </text>
              <text
                x="44"
                y="42"
                fill="#74827F"
                fontFamily="JetBrains Mono, monospace"
                fontSize="9.5"
              >
                REVOCABLE · PRIVATE
              </text>
            </g>
          </g>

          {/* Subtle Access Verification Indicators */}
          <g className="hidden sm:block tv-access-blink-1" transform="translate(278, 342)">
            <rect
              width="118"
              height="24"
              rx="4"
              fill="#1B2529"
              stroke="#6B9F94"
              strokeOpacity="0.5"
              strokeWidth="1"
            />
            <circle cx="12" cy="12" r="3" fill="#6B9F94" />
            <text
              x="22"
              y="16"
              fill="#8BB5A9"
              fontFamily="JetBrains Mono, monospace"
              fontSize="9.5"
            >
              ACCESS VERIFIED
            </text>
          </g>

          <g className="hidden sm:block tv-access-blink-2" transform="translate(1042, 474)">
            <rect
              width="112"
              height="24"
              rx="4"
              fill="#1B2529"
              stroke="#6B9F94"
              strokeOpacity="0.5"
              strokeWidth="1"
            />
            <circle cx="12" cy="12" r="3" fill="#8BB5A9" />
            <text
              x="22"
              y="16"
              fill="#8BB5A9"
              fontFamily="JetBrains Mono, monospace"
              fontSize="9.5"
            >
              AUDIT CHAINED
            </text>
          </g>
        </svg>
      </div>

      {/* Dark Radial Vignette for Card Readability */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 52%, rgba(17, 22, 25, 0.72) 0%, rgba(17, 22, 25, 0.25) 60%, rgba(17, 22, 25, 0.55) 100%)',
        }}
      />
    </div>
  );
}
