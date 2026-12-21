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

export const PlusIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="M8 3v10M3 8h10" /></svg>
);
export const TrashIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.5 8h5l.5-8" /></svg>
);
export const UpIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="m4 10 4-4 4 4" /></svg>
);
export const DownIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="m4 6 4 4 4-4" /></svg>
);
export const GearIcon = ({ className }: P) => (
  <svg {...base} className={className}><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" /></svg>
);
export const PlayIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="M5 3.5v9l7-4.5z" /></svg>
);
export const SpinnerIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="M8 2a6 6 0 1 0 6 6" /></svg>
);
