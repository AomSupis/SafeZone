import type { Metadata } from 'next';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
export const metadata: Metadata = { title: 'Patient GPS Safety Demo', description: 'Simulated GPS tracking dashboard' };
export default function RootLayout({children}: {children: React.ReactNode}) { return <html lang="en"><body>{children}</body></html>; }
