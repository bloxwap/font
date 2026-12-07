'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import type { Format, NumberFlowProps } from '@number-flow/react';

type NumberFlowModule = typeof import('@number-flow/react');

let loadedModule: NumberFlowModule | null = null;
let loadingPromise: Promise<NumberFlowModule> | null = null;
const listeners = new Set<() => void>();

function loadNumberFlow(): Promise<NumberFlowModule> {
  if (!loadingPromise) {
    loadingPromise = import('@number-flow/react').then((mod) => {
      loadedModule = mod;
      for (const listener of listeners) listener();
      return mod;
    });
  }
  return loadingPromise;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (!loadedModule) void loadNumberFlow();
  return () => { listeners.delete(listener); };
};
const getSnapshot = () => loadedModule;
const getServerSnapshot = () => null;

const formatters = new Map<string, Intl.NumberFormat>();

function formatStatic(value: number | string, locales?: Intl.LocalesArgument, format?: Format, prefix?: string, suffix?: string): string {
  const key = `${JSON.stringify(locales ?? 'en-US')}|${format ? JSON.stringify(format) : ''}`;
  let fmt = formatters.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locales ?? 'en-US', format);
    formatters.set(key, fmt);
  }
  return `${prefix ?? ''}${fmt.format(Number(value))}${suffix ?? ''}`;
}

/**
 * Renders identical formatted text during SSR (avoiding ~1.1 KB of Declarative Shadow DOM per instance)
 * and dynamically loads @number-flow/react after hydration so the initial JS bundle stays lean.
 */
export function LiveNumber(props: NumberFlowProps) {
  const mod = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!mod) {
    return <span>{formatStatic(props.value, props.locales, props.format, props.prefix, props.suffix)}</span>;
  }
  const NumberFlow = mod.default;
  return <NumberFlow {...props} />;
}

export function LiveNumberGroup({ children }: { children: ReactNode }) {
  const mod = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!mod) return <>{children}</>;
  const { NumberFlowGroup } = mod;
  return <NumberFlowGroup>{children}</NumberFlowGroup>;
}
