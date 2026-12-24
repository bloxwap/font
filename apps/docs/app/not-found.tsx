import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SiteFooter } from '@/components/site-footer';
import { assetUrl, repository } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Page not found',
  description: 'The requested page does not exist on this site. Head back to the documentation or try the type tester on the home page.',
  robots: { index: false },
  alternates: { canonical: null },
  openGraph: null,
  twitter: null,
};

export default function NotFound() {
  return <div className="flex flex-1 flex-col">
    <header className="not-found-header">
      <nav aria-label="Primary">
        <Link href="/" className="brand">
          {/* Supplied Bloxwap artwork; the mark is never redrawn. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={assetUrl('/icon.svg')} alt="Bloxwap" width={28} height={28} />
          <span className="brand-product">Font</span>
        </Link>
        <div className="not-found-nav-links">
          <Link href="/docs/">Docs</Link>
          <a href="https://bloxwap.github.io/">Bloxwap</a>
          <a href={repository}>GitHub</a>
        </div>
      </nav>
    </header>
    <main id="main-content" className="not-found" tabIndex={-1}>
      <p className="eyebrow">404 / .notdef</p>
      <h1>That glyph is missing.</h1>
      <p>The page you requested does not exist on this site. It may have moved, or the URL may be wrong. Head back to the documentation, or try the type tester on the home page.</p>
      <Link href="/docs/" className="hig-button btn" data-intent="primary">Open documentation <ArrowRight aria-hidden="true" /></Link>
      <nav className="not-found-links" aria-label="Site indexes">
        <a href={assetUrl('/')}>Home</a>
        <a href={assetUrl('/docs/')}>Documentation</a>
        <a href={assetUrl('/llms.txt')}>llms.txt</a>
        <a href={assetUrl('/sitemap.xml')}>Sitemap</a>
      </nav>
    </main>
    <SiteFooter />
  </div>;
}
