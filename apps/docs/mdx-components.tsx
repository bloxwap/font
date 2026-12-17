import type { ComponentProps, ReactNode } from 'react';
import defaults from 'fumadocs-ui/mdx';
import { Tab, Tabs } from 'fumadocs-ui/components/tabs';
import { Step, Steps } from 'fumadocs-ui/components/steps';
import { Callout as HIGCallout } from '@bloxwap/hig/react/status';
import type { MDXComponents } from 'mdx/types';
import {
  AxesTable, CatalogCount, CharacterSets, CombinedCss, DownloadTable, FamilyCatalog, FamilyFacts, FamilySpecimen,
  FeatureTable, FontFaceSnippet, GeneratedCode, GlyphBrowserEmbed, InDevelopment, LanguageSupport, OflText,
  ScriptCoverage, Stat, WebFiles,
} from '@/components/docs/family-docs';

const calloutSeverities = {
  info: 'note',
  note: 'note',
  idea: 'tip',
  tip: 'tip',
  warn: 'warning',
  warning: 'warning',
  error: 'error',
  success: 'success',
} as const;

const calloutTitles = {
  note: 'Note',
  tip: 'Tip',
  warning: 'Important',
  error: 'Error',
  success: 'Success',
} as const;

function Callout({ type = 'info', title, children }: {
  type?: keyof typeof calloutSeverities;
  title?: ReactNode;
  children?: ReactNode;
}) {
  const severity = calloutSeverities[type] ?? 'note';
  return <div className="docs-callout not-prose" role="note">
    <HIGCallout title={title ?? calloutTitles[severity]} severity={severity} announce={false}>{children}</HIGCallout>
  </div>;
}

function DocsTable(props: ComponentProps<'table'>) {
  return <div className="docs-table-scroll prose-no-margin" role="region" aria-label="Scrollable table" tabIndex={0}>
    <table {...props} />
  </div>;
}

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaults, Tab, Tabs, Step, Steps, Callout, table: DocsTable,
    AxesTable, CatalogCount, CharacterSets, CombinedCss, DownloadTable, FamilyCatalog, FamilyFacts, FamilySpecimen,
    FeatureTable, FontFaceSnippet, GeneratedCode, GlyphBrowserEmbed, InDevelopment, LanguageSupport, OflText,
    ScriptCoverage, Stat, WebFiles,
    ...components,
  };
}
export const useMDXComponents = getMDXComponents;
