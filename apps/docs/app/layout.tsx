import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import { tokens } from '@bloxwap/hig/tokens';
import { Provider } from '@/components/provider';
import { basePath, fileUrl, siteUrl, stylesheetHref } from '@/lib/site';
import { homeSocial, socialImagePath, socialMetadata } from '@/lib/social';
import './global.css';

export const metadata: Metadata = {
  metadataBase: new URL(`${siteUrl}${basePath}/`),
  title: { default: 'Bloxwap Font — Sans, Mono & Pixel typefaces', template: '%s · Bloxwap Font' },
  description: 'Bloxwap Font is a free, open-source type system from Bloxwap, Inc.: Bloxwap Sans, a rounded neo-grotesk with 9 weights and italics; Bloxwap Mono, with code ligatures; and Bloxwap Pixel, a variable pixel display face. SIL Open Font License 1.1.',
  icons: { icon: [{ url: `${basePath}/icon.svg`, type: 'image/svg+xml' }] },
  ...socialMetadata({ ...homeSocial, path: '/', imagePath: socialImagePath() }),
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: tokens.colors.background.srgb,
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  preload(fileUrl('fonts/BloxwapSans/variable/subsets/BloxwapSans[wght].latin.woff2'), { as: 'font', type: 'font/woff2', crossOrigin: '' });
  preload(fileUrl('fonts/BloxwapMono/variable/subsets/BloxwapMono[wght].latin.woff2'), { as: 'font', type: 'font/woff2', crossOrigin: '' });
  return <html lang="en" dir="ltr" className="dark" style={{ colorScheme: 'dark' }} suppressHydrationWarning>
    <head>
      {/* The site is set in its own fonts: the same generated stylesheet users can link (see /docs/installation). */}
      <link rel="stylesheet" href={stylesheetHref} />
    </head>
    <body className="flex min-h-screen flex-col antialiased">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Provider>{children}</Provider>
    </body>
  </html>;
}
