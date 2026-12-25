import { rehypeCodeDefaultOptions } from 'fumadocs-core/mdx-plugins';
import { defineConfig, defineDocs } from 'fumadocs-mdx/config';

export const docs = defineDocs({ dir: 'content/docs' });
export default defineConfig({
  mdxOptions: {
    // Dark-only site: emit a single dark theme instead of dual --shiki-light/--shiki-dark vars.
    rehypeCodeOptions: {
      themes: { dark: 'github-dark' },
      defaultColor: 'dark',
      transformers: [
        ...(rehypeCodeDefaultOptions.transformers ?? []),
        {
          name: 'strip-shiki-bg',
          pre(node) {
            delete node.properties.style;
          },
        },
      ],
    },
  },
});
