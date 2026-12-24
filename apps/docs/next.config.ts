import { createMDX } from 'fumadocs-mdx/next';
import type { NextConfig } from 'next';

const withMDX = createMDX();

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  basePath: process.env.NEXT_PUBLIC_BASE_PATH ?? '',
  images: { unoptimized: true },
  reactStrictMode: true,
  // HIG 0.2 is one package. Next compiles its subpath exports (tokens, React, CSS).
  transpilePackages: ['@bloxwap/hig'],
  experimental: {
    optimizePackageImports: ['@bloxwap/hig'],
  },
  // Type checking runs before `next build` via scripts/typecheck.mjs (tsrs on supported
  // architectures, with a tsc fallback otherwise), so Next's built-in TypeScript 6 pass is skipped.
  typescript: { ignoreBuildErrors: true },
  // Resolve dependencies from the workspace root (bun workspaces); the font build lives in
  // packages/font and writes its web fonts and data into public/.
  turbopack: { root: new URL('../..', import.meta.url).pathname },
};

export default withMDX(config);
