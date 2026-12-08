'use client';

import { useState, type ReactNode } from 'react';
import { Switch } from '@/components/ui/controls';

/** Client boundary for the Mono code sample's ligatures toggle; sibling cards stay server-rendered. */
export function MonoCodeCard({ children }: { children: ReactNode }) {
  const [ligatures, setLigatures] = useState(true);
  return <article className="card card-code span-7" aria-labelledby="code-title">
    <div className="card-bar">
      <div className="tabs-faux"><span className="tf-dot" /><span className="tf-dot" /><span className="tf-dot" /><h3 id="code-title" className="tf-name">chart.ts</h3></div>
      <Switch label="Ligatures" checked={ligatures} onChange={setLigatures} />
    </div>
    <pre className={`code${ligatures ? '' : ' no-liga'}`} role="region" aria-label="chart.ts code, horizontally scrollable" tabIndex={0}><code>{children}</code></pre>
  </article>;
}
