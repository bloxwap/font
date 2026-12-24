'use client';

import { RootProvider } from 'fumadocs-ui/provider/next';
import { lazy, useEffect, type ReactNode } from 'react';

const StaticSearch = lazy(() => import('./search'));
const theme = { enabled: false } as const;
const search = { SearchDialog: StaticSearch, preload: false } as const;

/** Dark only, like the other Bloxwap sites, with the static Orama search index. */
export function Provider({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);
  return <RootProvider theme={theme} search={search}>{children}</RootProvider>;
}
