import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { login } from './system-helpers'
import { protoLocales } from '../../src/modules/protohub-manager-ui/locales'
import { common } from '../../src/shared/i18n/common'
import type { Project } from '../../src/modules/protohub-manager-ui/types'

test.beforeEach(async ({ request, baseURL }) => {
  await request.post(new URL('/__test/reset', baseURL).href)
})

async function noPageHeadingCard(page: Page) {
  await expect(page.locator('main h1, .pro-page-header, .pro-page-actions')).toHaveCount(0)
}

for (const language of ['zh', 'en'] as const)
  for (const width of [1440, 390])
    test(`${language} ${width}: project cards, keyboard links and deferred cover edits stay usable`, async ({
      page,
      request,
      baseURL,
    }) => {
      const text = protoLocales[language]
      const labels = common[language]
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 })
      // Both kinds share the base card; the additional row exercises historical extension metadata too.
      await page.route('**/api/prototype-hub/projects/_query', async (route) => {
        const response = await route.fetch()
        const payload = (await response.json()) as {
          result: { data: Project[]; total: number }
        }
        const original = payload.result.data.find((project) => project.id === 'p1')!
        payload.result.data.push({
          ...original,
          id: 'ui-card-fixture',
          name: 'UI sample',
          projectType: 'ui_design',
          cover: '',
        })
        payload.result.total++
        await route.fulfill({ response, json: payload })
      })
      await login(page)
      if (language === 'en') await page.getByRole('button', { name: '语言', exact: true }).click()
      const card = page.locator('.project-card').filter({ hasText: 'Contract project' })
      await expect(card.locator('.project-kind')).toHaveText(text.projectTypePrototype)
      await expect(card.locator('.project-kind')).toHaveClass(/ant-tag-blue/)
      const uiKind = page
        .locator('.project-card')
        .filter({ hasText: 'UI sample' })
        .locator('.project-kind')
      await expect(uiKind).toHaveText(/^(UI 设计项目|UI design project|ui_design)$/)
      await expect(uiKind).toHaveClass(/ant-tag-purple/)
      await noPageHeadingCard(page)
      await expect(
        page
          .locator('.list-heading-actions')
          .getByRole('link', { name: text.searchEntry, exact: true }),
      ).toBeVisible()
      const actionCenters = await card
        .locator('.project-actions .action-button')
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const rect = button.getBoundingClientRect()
            return rect.y + rect.height / 2
          }),
        )
      expect(actionCenters).toHaveLength(3)
      expect(Math.max(...actionCenters) - Math.min(...actionCenters)).toBeLessThan(1)
      const iconCenters = await card
        .locator('.project-actions .action-button svg')
        .evaluateAll((icons) =>
          icons.map((icon) => {
            const rect = icon.getBoundingClientRect()
            return rect.y + rect.height / 2
          }),
        )
      expect(Math.max(...iconCenters) - Math.min(...iconCenters)).toBeLessThan(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await page.screenshot({
        path: test.info().outputPath(`proto-polish-projects-${language}-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      })
      const open = card.locator('a.project-open')
      await open.focus()
      await expect(open).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/prototype-hub\/projects\/p1$/)
      await noPageHeadingCard(page)
      await page.goto('prototype-hub')

      const imageResponse = await request.get(new URL('/__test/project-cover.png', baseURL).href)
      const image = {
        name: 'project-cover.png',
        mimeType: 'image/png',
        buffer: await imageResponse.body(),
      }
      const writes: string[] = []
      page.on('request', (event) => {
        if (
          ['POST', 'DELETE'].includes(event.method()) &&
          /\/api\/prototype-hub\/projects\/[^/]+\/cover$/.test(new URL(event.url()).pathname)
        )
          writes.push(event.method())
      })
      page.on('dialog', (dialog) => dialog.accept())
      await card.getByRole('button', { name: labels.edit, exact: true }).click()
      const modal = page.locator('.ant-modal:visible')
      await expect(modal.locator('.cover-requirements')).toHaveText(text.coverRequirements)
      await expect(modal.locator('input[type="file"]')).toBeHidden()
      await modal.locator('input[type="file"]').setInputFiles(image)
      await expect(modal.locator('.cover-draft-preview')).toHaveAttribute('src', /^blob:/)
      expect(writes).toEqual([])
      await modal.getByRole('button', { name: labels.cancel, exact: true }).click()
      await expect(modal).toBeHidden()
      expect(writes).toEqual([])

      await card.getByRole('button', { name: labels.edit, exact: true }).click()
      await modal.locator('input[type="file"]').setInputFiles(image)
      await page.screenshot({
        path: test.info().outputPath(`proto-polish-cover-editor-${language}-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      })
      await modal.getByRole('button', { name: labels.save, exact: true }).click()
      await expect(modal).toBeHidden()
      await expect(card.locator('.project-cover img')).toHaveAttribute('src', /^blob:/)
      await expect
        .poll(() =>
          card
            .locator('.project-cover img')
            .evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBeGreaterThan(0)
      expect(writes).toEqual(['POST'])
      await card.locator('.project-cover').click()
      await expect(page.locator('.project-cover-preview')).toHaveAttribute('src', /^blob:/)
      await page.getByRole('button', { name: text.coverClose, exact: true }).click()
      await expect(page.locator('.project-cover-preview')).toBeHidden()
      await page.screenshot({
        path: test.info().outputPath(`proto-polish-cover-saved-${language}-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      })

      await card.getByRole('button', { name: labels.edit, exact: true }).click()
      await modal.getByRole('button', { name: text.coverRemove, exact: true }).click()
      expect(writes).toEqual(['POST'])
      await modal.getByRole('button', { name: labels.save, exact: true }).click()
      await expect(modal).toBeHidden()
      await expect(card.locator('.project-cover')).toHaveCount(0)
      expect(writes).toEqual(['POST', 'DELETE'])
    })

for (const outcome of ['retry', 'remove'] as const)
  test(`a lost cover response supports ${outcome} without creating another project`, async ({
    page,
    request,
    baseURL,
  }) => {
    let creations = 0
    let uploads = 0
    let removals = 0
    let createdId = ''
    page.on('request', (event) => {
      if (
        event.method() === 'POST' &&
        new URL(event.url()).pathname === '/api/prototype-hub/projects'
      )
        creations++
      if (
        event.method() === 'DELETE' &&
        /\/api\/prototype-hub\/projects\/[^/]+\/cover$/.test(new URL(event.url()).pathname)
      )
        removals++
    })
    await page.route('**/api/prototype-hub/projects/*/cover', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      uploads++
      if (uploads === 1) {
        const response = await route.fetch()
        expect(response.ok()).toBe(true)
        createdId = (await response.json()).result.id
        return route.fulfill({
          status: 503,
          json: { success: false, status: 503, message: 'Temporary cover failure' },
        })
      }
      await route.continue()
    })
    await login(page)
    await page.getByRole('button', { name: protoLocales.zh.newProject, exact: true }).click()
    const modal = page.locator('.ant-modal:visible')
    await expect(modal.locator('.ant-select')).not.toHaveClass(/ant-select-disabled/)
    await modal.locator('.ant-select-selector').click()
    await page
      .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
      .getByText(protoLocales.zh.projectTypePrototype, { exact: true })
      .click()
    await modal.getByLabel(common.zh.name, { exact: true }).fill('Cover retry project')
    const imageResponse = await request.get(new URL('/__test/project-cover.png', baseURL).href)
    await modal.locator('input[type="file"]').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: await imageResponse.body(),
    })
    await modal.getByRole('button', { name: common.zh.save, exact: true }).click()
    await expect(modal.getByRole('alert')).toContainText('项目已保存，封面未能保存')
    expect(creations).toBe(1)
    expect(uploads).toBe(1)
    await expect(modal.locator('.cover-draft-preview')).toBeVisible()
    await expect(modal.locator('.ant-select')).toHaveCount(0)
    if (outcome === 'remove')
      await modal.getByRole('button', { name: protoLocales.zh.coverRemove, exact: true }).click()
    await modal.getByRole('button', { name: common.zh.save, exact: true }).click()
    await expect(modal).toBeHidden()
    const created = page.locator('.project-card').filter({ hasText: 'Cover retry project' })
    await expect(created).toHaveCount(1)
    if (outcome === 'retry')
      await expect(created.locator('.project-cover img')).toHaveAttribute('src', /^blob:/)
    else await expect(created.locator('.project-cover')).toHaveCount(0)
    expect(creations).toBe(1)
    expect(uploads).toBe(outcome === 'retry' ? 2 : 1)
    expect(removals).toBe(outcome === 'remove' ? 1 : 0)
    const saved = await request.get(
      new URL(`/api/prototype-hub/projects/${createdId}`, baseURL).href,
      { headers: { 'X-Access-Token': 'mock-admin' } },
    )
    const cover = (await saved.json()).result.cover
    if (outcome === 'remove') expect(cover).toBe('')
    else expect(cover).toMatch(/^\/prototype-hub\/projects\/[^/]+\/cover\/[^/]+$/)
  })

for (const language of ['zh', 'en'] as const)
  for (const width of [1440, 390])
    test(`${language} ${width}: shared page content and relocated operations remain complete`, async ({
      page,
    }) => {
      test.setTimeout(120000)
      const text = protoLocales[language]
      const labels = common[language]
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 })
      await login(page)
      if (language === 'en') await page.getByRole('button', { name: '语言', exact: true }).click()
      const surfaces = [
        ['prototype-hub', '.project-card'],
        ['prototype-hub/projects/p1', '.version-table'],
        ['prototype-hub/statistics', '.statistics-metrics'],
        ['prototype-hub/diagnostics', '.diagnostics-summary'],
        ['prototype-hub/license', '.license-advanced'],
        ['prototype-hub/search', '.search-controls'],
        ['prototype-hub/recycle-bin', '.ant-tabs-nav'],
        ['system/user', '.ant-table'],
        ['system/Role', '.ant-table'],
        ['system/Menu', '.ant-table'],
        ['system/Permission', '.ant-table'],
        ['system/Department', '.department-workspace'],
        ['system/positions', '.ant-table'],
        ['system/Basis', '.basis-columns'],
        ['system/Dictionary', '.dictionary-workspace'],
        ['logger/access', '.ant-table'],
        ['system/Log/System', '.ant-table'],
      ] as const
      for (const [path, content] of surfaces) {
        await page.goto(path)
        const section = page.locator('main > section')
        await expect(section).toBeVisible()
        await expect(
          section.locator(':scope > h1, :scope > header, :scope > .page-utilities'),
        ).toHaveCount(0)
        await expect(page.locator('.pro-page-header, .pro-page-actions')).toHaveCount(0)
        await expect(section.locator(content).first()).toBeVisible()
        expect(await section.innerText()).not.toBe('')
        expect
          .soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path)
          .toBe(true)

        if (path === 'prototype-hub/license') {
          const refresh = section
            .locator('.license-advanced')
            .getByRole('button', { name: labels.refresh, exact: true })
          await refresh.focus()
          const response = page.waitForResponse(
            (result) =>
              new URL(result.url()).pathname === '/api/prototype-hub/license' &&
              result.request().method() === 'GET' &&
              result.ok(),
          )
          await page.keyboard.press('Enter')
          await response
          await expect(refresh).not.toHaveClass(/ant-btn-loading/)
        }

        if (path === 'prototype-hub/diagnostics') {
          const summary = section.locator('.diagnostics-summary')
          const collect = summary.getByRole('button', {
            name: text.diagnosticsRefresh,
            exact: true,
          })
          await collect.focus()
          const response = page.waitForResponse(
            (result) =>
              new URL(result.url()).pathname === '/api/prototype-hub/diagnostics' &&
              result.request().method() === 'GET' &&
              result.ok(),
          )
          await page.keyboard.press('Enter')
          await response
          const exportButton = summary.getByRole('button', {
            name: text.diagnosticsDownload,
            exact: true,
          })
          await expect(exportButton).toBeEnabled()
          await exportButton.focus()
          const exported = page.waitForEvent('download')
          await page.keyboard.press('Enter')
          const snapshot = JSON.parse(await readFile((await (await exported).path())!, 'utf8'))
          expect(snapshot.schemaVersion).toBe(1)
          expect(Object.keys(snapshot.checks)).toHaveLength(5)
        }

        if (path === 'system/Menu') {
          const refresh = section.locator('.query-table-refresh')
          await expect(refresh).toBeVisible()
          const box = await refresh.boundingBox()
          expect(box!.x).toBeGreaterThanOrEqual(0)
          expect(box!.x + box!.width).toBeLessThanOrEqual(width)
          await refresh.focus()
          const response = page.waitForResponse(
            (result) =>
              new URL(result.url()).pathname === '/api/menu/_all/tree' &&
              result.request().method() === 'POST' &&
              result.ok(),
          )
          await page.keyboard.press('Enter')
          await response
        }

        await page.screenshot({
          path: test
            .info()
            .outputPath(`proto-polish-pages-${path.replaceAll('/', '-')}-${language}-${width}.png`),
          fullPage: true,
          animations: 'disabled',
        })
      }
    })

for (const language of ['zh', 'en'] as const)
  for (const width of [1440, 390])
    test(`${language} ${width}: version actions remain visible and work by keyboard`, async ({
      page,
    }) => {
      const text = protoLocales[language]
      const labels = common[language]
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 })
      await login(page)
      if (language === 'en') await page.getByRole('button', { name: '语言', exact: true }).click()
      await page.goto('prototype-hub/projects/p1')
      const section = page.locator('main > section')
      await expect(section.locator('.version-table')).toBeVisible()
      await noPageHeadingCard(page)
      const actions = section.locator('.version-list-actions')
      const table = section.locator('.version-table')
      await expect(actions).toBeVisible()
      for (const label of [
        labels.back,
        text.favorite,
        text.organizationEdit,
        text.reviewGuests,
        text.members,
      ]) {
        await expect(actions.getByRole('button', { name: label, exact: true })).toBeVisible()
      }
      await expect(
        actions.getByRole('link', { name: text.searchThisProject, exact: true }),
      ).toBeVisible()
      const actionBox = await actions.boundingBox()
      const tableBox = await table.boundingBox()
      expect(actionBox!.y + actionBox!.height).toBeLessThanOrEqual(tableBox!.y)
      const favorite = actions.getByRole('button', { name: text.favorite, exact: true })
      await favorite.focus()
      const mutation = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/prototype-hub/projects/p1/_favorite' &&
          response.request().method() === 'PUT' &&
          response.ok(),
      )
      await page.keyboard.press('Enter')
      await mutation
      await expect(
        actions.getByRole('button', { name: text.unfavorite, exact: true }),
      ).toHaveAttribute('aria-pressed', 'true')
      const members = actions.getByRole('button', { name: text.members, exact: true })
      await members.focus()
      await page.keyboard.press('Enter')
      const dialog = page.getByRole('dialog', { name: text.members, exact: true })
      await expect(dialog).toBeVisible()
      await expect
        .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
        .toBe(true)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      expect(await table.evaluate((element) => element.closest('[inert]') === null)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await page.screenshot({
        path: test.info().outputPath(`proto-polish-version-actions-${language}-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    })
