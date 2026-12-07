import type { Metadata, Viewport } from 'next';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Business Finance OS — DAVAN TECHNOLOGIES',
    template: '%s · Business Finance OS',
  },
  description:
    'AI-powered business management platform: smart billing, GST invoicing, inventory, double-entry accounting, ITC reconciliation and a professional services console for accountants.',
  applicationName: 'Business Finance OS',
};

export const viewport: Viewport = {
  themeColor: '#f36f21',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
