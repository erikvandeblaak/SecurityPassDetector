// Brand mark (inline SVG, no external assets): shield + magnifier + keyhole.

export function Logo({ className, title = "SecurityPassDetector" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="200 130 624 770" className={className} role="img" aria-label={title}>
      <defs>
        <linearGradient id="spd-logo-edge" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#2DD4BF" />
          <stop offset="1" stopColor="#38BDF8" />
        </linearGradient>
      </defs>
      <path
        d="M512 150 L800 252 V492 C800 676 682 812 512 878 C342 812 224 676 224 492 V252 Z"
        fill="#14B8A6"
        fillOpacity="0.12"
        stroke="url(#spd-logo-edge)"
        strokeWidth="44"
        strokeLinejoin="round"
      />
      <circle cx="486" cy="470" r="138" fill="none" stroke="currentColor" strokeWidth="44" />
      <path d="M590 574 L676 660" stroke="currentColor" strokeWidth="56" strokeLinecap="round" />
      <circle cx="486" cy="444" r="38" fill="#14B8A6" />
      <path d="M466 460 H506 L520 542 H452 Z" fill="#14B8A6" />
    </svg>
  );
}
