import { expect, test } from '@playwright/test'
import { login } from './system-helpers'

for (const locale of ['zh', 'en'] as const)
  for (const width of [1440, 390])
    for (const detail of [false, true])
      test(`refresh preserves ${detail ? 'versions' : 'projects'} without blocking navigation: ${locale} ${width}`, async ({
        page,
      }, testInfo) => {
        await login(page)
        await page.evaluate(
          (value) => localStorage.setItem('proto-bridge-ui:language', value),
          locale,
        )
        await page.setViewportSize({ width, height: 900 })
        await page.goto(detail ? 'prototype-hub/projects/p1' : 'prototype-hub')
        const content = page.locator(detail ? '.version-summary' : '.project-card').first()
        await expect(content).toBeVisible()
        await expect(page.locator('.ant-spin-spinning')).toHaveCount(0)
        const original = await content.elementHandle()
        let release!: () => void
        const gate = new Promise<void>((resolve) => {
          release = resolve
        })
        await page.route(
          detail
            ? '**/api/prototype-hub/versions/_query?*'
            : '**/api/prototype-hub/projects/_query',
          async (route) => {
            await gate
            await route.continue()
          },
        )
        try {
          const refresh = page.getByRole('button', {
            name: locale === 'zh' ? '刷新' : 'Refresh',
            exact: true,
          })
          await refresh.click()
          await expect(page.locator('[aria-busy="true"][inert]')).toBeVisible()
          expect(await original!.evaluate((element) => element.isConnected)).toBe(true)
          await expect(content).toBeVisible()
          expect(
            await page.locator('.pro-layout').evaluate((element) => !!element.closest('[inert]')),
          ).toBe(false)
          const brand = page.locator('.pro-brand')
          await brand.focus()
          await expect(brand).toBeFocused()
          await page.keyboard.press('Tab')
          expect(await page.evaluate(() => document.activeElement?.closest('[inert]'))).toBeNull()
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width)
          await page.screenshot({
            path: testInfo.outputPath(`refresh-${locale}-${width}.png`),
            animations: 'disabled',
          })
        } finally {
          release()
        }
        await expect(page.locator('[aria-busy="true"][inert]')).toHaveCount(0)
        await expect(content).toBeVisible()
        expect(await original!.evaluate((element) => element.isConnected)).toBe(true)
      })
