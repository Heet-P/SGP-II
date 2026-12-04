import { useId } from "react";

/**
 * The SolarLeads mark: a sun rising behind three housing blocks of increasing height,
 * solar power, housing societies and leads ranked upward in one shape.
 * The same drawing is app/icon.svg (the favicon); keep the two in step.
 */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFD54A" />
          <stop offset="1" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${id})`} />
      <circle cx="14.5" cy="15" r="6.5" fill="#fff" />
      <g stroke="#fff" strokeWidth="2" strokeLinecap="round">
        <path d="M14.5 4.6v2M7.1 7.6l1.4 1.4M21.9 7.6l-1.4 1.4M4.1 15h2" />
      </g>
      {/* The amber outline keeps the blocks crisp where they overlap the sun. */}
      <g fill="#111214" stroke="#FAB524" strokeWidth="1.4" paintOrder="stroke">
        <rect x="6" y="20" width="5" height="6.5" rx="1" />
        <rect x="12.75" y="16.75" width="5" height="9.75" rx="1" />
        <rect x="19.5" y="12.5" width="6" height="14" rx="1" />
      </g>
    </svg>
  );
}

/** Mark plus wordmark; the text takes the surrounding colour and size. */
export default function Logo({ size = 24 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2 font-semibold tracking-tight">
      <LogoMark size={size} className="shrink-0" />
      SolarLeads
    </span>
  );
}
