'use client';

import { useState } from 'react';
import { plural } from '@/lib/format';
import type { Language } from '@/lib/types';

export interface ScriptSummary {
  script: string;
  count: number;
}

/**
 * Renders each script's summary statically and loads the full per-script language list
 * from the shared public/data/languages.json on first <details> expand, keeping docs HTML compact.
 */
export function LazyLanguageSupport({ id, scripts }: { id: string; scripts: ScriptSummary[] }) {
  const [loaded, setLoaded] = useState<Map<string, Language[]> | 'loading' | 'error' | undefined>(undefined);

  function load() {
    if (loaded === 'loading' || loaded instanceof Map) return;
    setLoaded('loading');
    void import('@/lib/client-data').then(({ languagesForFamily, loadLanguages }) =>
      loadLanguages().then((all) => {
        if (!all) { setLoaded('error'); return; }
        const fam = languagesForFamily(all, id);
        setLoaded(new Map(fam.scripts.map((s) => [s.script, s.languages])));
      }),
    ).catch(() => setLoaded('error'));
  }

  return <div className="not-prose">
    {scripts.map((s) => {
      const list = loaded instanceof Map ? loaded.get(s.script) : undefined;
      return <details key={s.script} className="bw-lang-script" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) load(); }}>
        <summary>{s.script} <span>{plural(s.count, 'language')}</span></summary>
        {list ? <ul className="bw-lang-list">
          {list.map((l) => <li key={l.iso}>{l.name} <span>{l.iso}</span></li>)}
        </ul> : <p className="bw-lang-list" role="status">{loaded === 'error' ? 'Language data isn’t available yet.' : 'Loading languages…'}</p>}
      </details>;
    })}
  </div>;
}
