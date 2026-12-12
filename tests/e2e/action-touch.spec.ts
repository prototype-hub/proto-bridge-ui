import { expect, test } from '@playwright/test'
import { login } from './system-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

for (const locale of ['zh', 'en'] as const)
  test(`version actions keep usable touch targets in ${locale}`, async ({ page }, testInfo) => {
    await login(page)
    await page.evaluate((value) => localStorage.setItem('proto-bridge-ui:language', value), locale)
    await page.goto('prototype-hub/projects/p1')
    await expect(page.locator('.version-summary')).toBeVisible()
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    const summary = page.locator('.version-management summary')
    await summary.tap()
    const targets = page.locator('.version-actions button:visible, .version-management summary')
    for (const target of await targets.all()) {
      const box = await target.boundingBox()
      expect(box!.width).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeGreaterThanOrEqual(44)
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(390)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await page.screenshot({ path: testInfo.outputPath(`touch-${locale}-390.png`), fullPage: true })
    await summary.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.version-management')).not.toHaveAttribute('open')
  })
