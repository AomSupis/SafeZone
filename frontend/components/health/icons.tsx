import type { ReactNode } from 'react';

function Svg({ size = 22, width = 2, children }: { size?: number; width?: number; children: ReactNode }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

type P = { size?: number };
export const Heart = (p: P) => <Svg {...p}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z" /></Svg>;
export const Steps = (p: P) => <Svg {...p}><path d="M7 16c-1.7 0-3-1.6-3-4.5S5.3 6 7 6s3 2.6 3 5.5S8.7 16 7 16z" /><path d="M5 19h4" /><path d="M17 12c-1.7 0-3-1.6-3-4.5S15.3 2 17 2s3 2.6 3 5.5S18.7 12 17 12z" /><path d="M15 15h4" /></Svg>;
export const Moon = (p: P) => <Svg {...p}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></Svg>;
export const Watch = (p: P) => <Svg {...p}><rect x="6" y="6" width="12" height="12" rx="3" /><path d="M9 6l1-4h4l1 4M9 18l1 4h4l1-4" /></Svg>;
export const Warn = (p: P) => <Svg {...p}><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4" /><path d="M12 17h.01" /></Svg>;
