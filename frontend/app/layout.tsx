import type { Metadata, Viewport } from 'next';
import 'maplibre-gl/dist/maplibre-gl.css';
import './tokens.css';
import './style.css';
import './caregiver.css';
import './entry.css';
import './checkins.css';
import './companion.css';
import './brand.css';
import './reports.css';
import './map-sheet.css';
import './tabbar.css';
import './timeline.css';
import './story.css';
import './caregiver-home.css';
import './companion-type.css';
import './outings-fab.css';

export const metadata: Metadata = { title: 'SafeZone', description: 'Family caregiver app for SafeZone (demo with simulated GPS)',
  icons: { icon: { url: '/brand/safezone-symbol-light.svg', type: 'image/svg+xml' } } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#FBF6EF' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-GB">
    <head>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,500&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap" />
    </head>
    <body>{children}</body>
  </html>;
}
