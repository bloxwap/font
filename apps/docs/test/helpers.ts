import { expect, type Page } from '@playwright/test';

/** Navigate and wait for React client hydration before interacting with SSR controls. */
export async function gotoHydrated(
  page: Page,
  url: string,
  options?: Parameters<Page['goto']>[1],
): Promise<void> {
  await page.goto(url, options);
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
}
