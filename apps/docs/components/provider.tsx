'use client';

import dynamic from 'next/dynamic';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { useState, type ReactNode } from 'react';
import type { SharedProps } from 'fumadocs-ui/components/dialog/search';

const StaticSearch = dynamic(() => import('./search'), { ssr: false });

/** Load the Orama search engine and dialog chunk only once the user actually opens search. */
function LazySearch(props: SharedProps) {
  const [mounted, setMounted] = useState(false);
  if (props.open && !mounted) setMounted(true);
  if (!mounted) return null;
  return <StaticSearch {...props} />;
}

/** Dark only, like the other Bloxwap sites, with the static Orama search index. */
export function Provider({ children }: { children: ReactNode }) {
  return <RootProvider theme={{ forcedTheme: 'dark' }} search={{ SearchDialog: LazySearch }}>{children}</RootProvider>;
}
