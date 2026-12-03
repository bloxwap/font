'use client';

import { useSyncExternalStore } from 'react';
import NumberFlow, { type Format, type NumberFlowProps } from '@number-flow/react';

const subscribe = () => () => {};
const isClient = () => true;
const isServer = () => false;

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
 * and upgrades to rolling <NumberFlow> once hydrated on the client.
 */
export function LiveNumber(props: NumberFlowProps) {
  const hydrated = useSyncExternalStore(subscribe, isClient, isServer);
  if (!hydrated) {
    return <span>{formatStatic(props.value, props.locales, props.format, props.prefix, props.suffix)}</span>;
  }
  return <NumberFlow {...props} />;
}
