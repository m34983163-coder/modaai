import type { SVGProps } from 'react';

const base = (props: SVGProps<SVGSVGElement>) => ({
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  ...props,
});

export const MenuIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 6h16M4 12h16M4 18h10" />
  </svg>
);

export const PlusIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const SendIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 12l16-8-6 8 6 8-16-8z" />
  </svg>
);

export const StopIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <rect x="7" y="7" width="10" height="10" rx="2.2" fill="currentColor" stroke="none" />
  </svg>
);

export const ClipIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M20 11.5l-8.2 8.2a4.6 4.6 0 01-6.5-6.5l8.6-8.6a3.1 3.1 0 014.4 4.4l-8.5 8.5a1.6 1.6 0 01-2.2-2.2l7.8-7.8" />
  </svg>
);

export const TrashIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </svg>
);

export const PencilIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 20h4l11-11a2.5 2.5 0 10-3.5-3.5L4 16.5V20z" />
  </svg>
);

export const CheckIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M5 13l4 4L19 7" />
  </svg>
);

export const XIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const CopyIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <rect x="9" y="9" width="11" height="11" rx="2.4" />
    <path d="M15 5.5A2.5 2.5 0 0012.5 3h-6A3.5 3.5 0 003 6.5v6A2.5 2.5 0 005.5 15" />
  </svg>
);

export const RefreshIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M20 11a8 8 0 10-2.3 5.6M20 5v6h-6" />
  </svg>
);

export const ChevronIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M9 6l6 6-6 6" />
  </svg>
);

export const SparkIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
  </svg>
);

export const BookIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 5.5A2.5 2.5 0 016.5 3H19v15H6.5A2.5 2.5 0 004 20.5V5.5z" />
    <path d="M4 20.5A2.5 2.5 0 016.5 18H19v3H6.5" />
  </svg>
);

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size, borderRadius: size * 0.32 }}>
      <svg width={size * 0.84} height={size * 0.84} viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="17" cy="22.5" r="7.2" fill="#1B1730" />
        <circle cx="47" cy="22.5" r="7.2" fill="#1B1730" />
        <circle cx="17" cy="22.5" r="3" fill="#B7AED4" />
        <circle cx="47" cy="22.5" r="3" fill="#B7AED4" />
        <ellipse cx="32" cy="36.5" rx="19" ry="16.2" fill="#F3EFFA" />
        <path d="M32 20.5h3.2l-1 8.4h-4.4z" fill="#1B1730" />
        <path d="M12.8 33.4c4.2-6.8 34.2-6.8 38.4 0-4.2 6.6-34.2 6.6-38.4 0z" fill="#1B1730" />
        <circle cx="23.4" cy="32.6" r="3.3" fill="#F3EFFA" />
        <circle cx="23.7" cy="32.9" r="1.7" fill="#1B1730" />
        <circle cx="40.6" cy="32.6" r="3.3" fill="#F3EFFA" />
        <circle cx="40.3" cy="32.9" r="1.7" fill="#1B1730" />
        <ellipse cx="32" cy="46" rx="9.2" ry="6.6" fill="#FFFFFF" />
        <path d="M32 43.1l3 3h-6z" fill="#1B1730" />
        <path d="M32 46.2v1.5" stroke="#1B1730" strokeWidth="1.5" strokeLinecap="round" />
        <path
          d="M31.4 47.7c-.9 1-2.2 1-3 0M32.6 47.7c.9 1 2.2 1 3 0"
          stroke="#1B1730"
          strokeWidth="1.3"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </span>
  );
}
