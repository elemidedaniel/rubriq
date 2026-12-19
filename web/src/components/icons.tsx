type P = { className?: string };
const base = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, focusable: false };

export const CheckIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="m3 8.5 3.2 3.2L13 4.5" /></svg>
);
export const CrossIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="m4 4 8 8M12 4l-8 8" /></svg>
);
export const AlertIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="M8 3v6.2M8 12.4v.1" /></svg>
);
