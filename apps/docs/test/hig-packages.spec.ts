import { test, expect, type Page } from '@playwright/test';
// HIG #34: the docs consume published @bloxwap/hig subpaths instead of copied CSS/primitives.
const live = process.env.DOCS_URL;
test.skip(!live, 'Set DOCS_URL to verify the production export');

async function expectTargetSizes(page: Page, selectors: string[], minimum: number) {
  const undersized = await page.evaluate(({ selectors, minimum }) => selectors.flatMap((selector) =>
    [...document.querySelectorAll<HTMLElement>(selector)].flatMap((element) => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.height >= minimum) return [];
      return [`${selector}: ${rect.height}px`];
    })), { selectors, minimum });
  expect(undersized).toEqual([]);
}

test('package CSS, HIG copy buttons and loading/empty states', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text: string) => { (window as typeof window & { copied: string }).copied = text; } },
  }));
  await page.goto(live!);

  // Token and control CSS come from the packages (the source-reconciliation roles only exist in the packaged tokens).
  const root = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return { action: style.getPropertyValue('--hig-action').trim(), source: style.getPropertyValue('--hig-source-background').trim() };
  });
  expect(root.action).not.toBe('');
  expect(root.source).not.toBe('');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0a0a0a');

  // Copy controls are HIG ghost IconButtons with a full 44px target, keyboard operable, with a polite status.
  const copy = page.getByRole('button', { name: 'Copy install command', exact: true });
  await expect(copy).toHaveAttribute('data-intent', 'ghost');
  expect((await copy.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await copy.focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as typeof window & { copied: string }).copied)).toBe('bun add @bloxwap/font');
  await expect(page.locator('.package-install [role="status"]')).toHaveText('Copied to clipboard.');

  // Link-buttons share the HIG intents.
  await expect(page.locator('.hero a.hig-button[data-intent="primary"]').first()).toBeVisible();
  await expect(page.locator('.hero a.hig-button[data-intent="secondary"]')).toBeVisible();
  expect(await page.locator('.hero .hig-button').first().evaluate((element) => getComputedStyle(element).fontFamily)).toContain('Bloxwap Sans Fallback');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-bloxwap-mono'))).toContain('Bloxwap Mono Fallback');
  const monoFallbackWidths = await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = '100px "Bloxwap Mono Fallback"';
    return ['M', 'i', '0'].map((text) => context.measureText(text).width);
  });
  expect(new Set(monoFallbackWidths).size).toBe(1);

  // Languages: the near-viewport catalog loads, then the HIG EmptyState replaces the hand-built empty card.
  const languages = page.locator('#languages');
  await languages.scrollIntoViewIfNeeded();
  await expect(languages.locator('.l-card').first()).toBeVisible();
  await languages.getByRole('searchbox').fill('zzzz-no-such-language');
  await expect(languages.getByRole('heading', { name: 'No matches', exact: true })).toBeVisible();
  await expect(languages.locator('.hig-surface')).toContainText('Try another name or ISO 639-3 code.');

  // Glyph inspector actions are HIG secondary Buttons.
  const glyphs = page.locator('#glyphs');
  await expect(glyphs.getByRole('button', { name: 'Copy character', exact: true })).toHaveAttribute('data-intent', 'secondary');
  expect(errors).toEqual([]);
});

test('keyboard search opens the static index and deep-links under the base path', async ({ page }) => {
  await page.goto(new URL('docs/', live!).href, { waitUntil: 'networkidle' });
  // Fumadocs registers its ⌘K / Ctrl+K hotkey after hydration; retry until the dialog is open.
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('combobox')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  const input = page.getByRole('combobox');
  await expect(input).toBeFocused();
  await input.fill('variable');
  const dialog = page.getByRole('dialog');
  const header = dialog.locator('.search-header');
  await expect(header).toBeVisible();
  expect((await input.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await header.locator('button').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(input).toHaveCSS('outline-style', 'none');
  expect(await header.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none');
  await expect(dialog.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/font\/docs\//);
});

for (const path of ['', 'docs/installation/', 'docs/character-set/']) {
  test(`390px mobile layout has no horizontal scroll: /${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(new URL(path, live!).href);
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

const homeTargets = ['.seg button', 'button[data-search-full]', '.home select', '.search-field input', '.chip', '.feat', '.switch', '.range', '.copy-btn', '.footer-col a'];
const docsTargets = ['#nd-subnav a', '#nd-subnav button', '#nd-sidebar a', '#nd-sidebar button', '#nd-toc a', '.docs-app-link', '.edit-on-github'];

test('custom controls and docs navigation share 44px targets and visible keyboard focus', async ({ page }) => {
  await page.goto(live!);
  await expect(page.locator('.feat').first()).toBeAttached();
  await page.locator('#languages').scrollIntoViewIfNeeded();
  await expect(page.locator('.chip').first()).toBeAttached();
  await expectTargetSizes(page, homeTargets, 44);

  const search = page.locator('button[data-search-full]').first();
  await search.focus();
  await expect(search).toHaveCSS('outline-style', 'solid');
  await expect(search).toHaveCSS('outline-width', '2px');

  await page.goto(new URL('docs/installation/', live!).href);
  await expectTargetSizes(page, docsTargets, 44);
  const active = page.locator('#nd-sidebar a[data-active="true"]').first();
  await active.focus();
  await expect(active).toHaveCSS('outline-style', 'solid');
  await expect(active).toHaveCSS('outline-width', '2px');
});

test.describe('coarse pointer', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

  test('interactive targets expand to 48px without changing the mobile layout', async ({ page }) => {
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await page.goto(live!);
    await expect(page.locator('.feat').first()).toBeAttached();
    await page.locator('#languages').scrollIntoViewIfNeeded();
  await expect(page.locator('.chip').first()).toBeAttached();
    await expectTargetSizes(page, homeTargets, 48);
    expect((await page.getByRole('button', { name: 'Copy install command', exact: true }).boundingBox())!.height).toBe(48);
    const controlTextSizes = await page.locator('.home select, .search-field input').evaluateAll((elements) =>
      elements.map((element) => Number.parseFloat(getComputedStyle(element).fontSize)));
    expect(controlTextSizes.length).toBeGreaterThan(0);
    expect(controlTextSizes.every((size) => size >= 16)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    await page.goto(new URL('docs/installation/', live!).href);
    await expectTargetSizes(page, docsTargets, 48);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});
