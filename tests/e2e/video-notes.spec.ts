import { expect, test } from '@playwright/test'
import { login } from './system-helpers'
import { videoNotesLocales } from '../../src/modules/protohub-manager-ui/locales/video-notes'
// Mock journeys verify editing/recovery/layout contracts; real MP4 playback is accepted against the JAR.
for (const language of ['zh', 'en'] as const)
  for (const width of [1440, 390])
    test(`video notes member journey ${language} ${width}`, async ({ page, request }) => {
      await request.post('/__test/reset')
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
      await login(page)
      await page.evaluate(
        (value) => localStorage.setItem('proto-bridge-ui:language', value),
        language,
      )
      await page.goto('preview/p1/v1?revisionId=r-v1')
      await page
        .getByRole('button', {
          name: language === 'zh' ? '页面资料' : 'Page resources',
          exact: true,
        })
        .first()
        .click()
      const labels = videoNotesLocales[language]
      await page.getByRole('menuitem', { name: labels.videoNotes, exact: true }).click()
      const panel = page.locator('.video-notes')
      await expect(panel.getByText(labels.videoEmpty)).toBeVisible()
      await panel.getByRole('button', { name: labels.videoUpload, exact: true }).click()
      await panel.getByLabel(labels.videoTitle, { exact: true }).fill('Member demo')
      await expect(panel.locator('input[type=file]')).toBeHidden()
      await panel.locator('input[type=file]').setInputFiles({
        name: 'original.mp4',
        mimeType: 'video/mp4',
        buffer: Buffer.from(
          'controlled mock bytes; actual decoding uses the service acceptance file',
        ),
      })
      await panel.getByRole('checkbox', { name: labels.videoRights }).check()
      let lost = false
      await page.route('**/videos', async (route) => {
        if (lost) return route.continue()
        lost = true
        await route.fetch()
        await route.abort('failed')
      })
      const footer = page.locator('.video-editor-footer')
      await footer.getByRole('button', { name: labels.videoUpload, exact: true }).click()
      await expect(
        panel.getByRole('button', { name: labels.videoRetry, exact: true }),
      ).toBeVisible()
      await panel.getByRole('button', { name: labels.videoRetry, exact: true }).click()
      await expect(panel.locator('.video-detail-header h3')).toHaveText('Member demo')
      await panel.getByRole('button', { name: labels.videoEditPoints, exact: true }).click()
      await panel.getByRole('button', { name: labels.videoAddPoint, exact: true }).click()
      await panel.getByLabel(labels.videoPointTime, { exact: true }).fill('00:00:01.250')
      await panel.getByLabel(labels.videoPointTitle, { exact: true }).fill('First point')
      await panel
        .getByLabel(labels.videoPointNotes, { exact: true })
        .fill('Plain text <script>stays text</script>')
      await footer
        .getByRole('button', { name: language === 'zh' ? '保存' : 'Save', exact: true })
        .click()
      await expect(panel.locator('.video-point-list')).toContainText('00:00:01.250')
      await expect(panel.locator('.video-point-list')).toContainText(
        'Plain text <script>stays text</script>',
      )
      await panel.getByRole('button', { name: labels.videoAddCaption, exact: true }).click()
      await panel.getByLabel(labels.videoCaptionLanguage, { exact: true }).fill('en-US')
      await panel.getByLabel(labels.videoCaptionLabel, { exact: true }).fill('English')
      await panel.locator('input[type=file]').setInputFiles({
        name: 'original.vtt',
        mimeType: 'text/vtt',
        buffer: Buffer.from('WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nPlain subtitle\n'),
      })
      await footer
        .getByRole('button', { name: language === 'zh' ? '保存' : 'Save', exact: true })
        .click()
      await expect(panel.locator('.video-caption-section')).toContainText('English')
      const download = page.waitForEvent('download')
      await panel.getByRole('button', { name: labels.videoDownloadCaption, exact: true }).click()
      expect((await download).suggestedFilename()).toBe('original.vtt')
      await panel.getByRole('button', { name: labels.videoRemoveCaption, exact: true }).click()
      await page
        .getByRole('dialog')
        .filter({ hasText: labels.videoCaptionRemoveTitle })
        .getByRole('button', { name: language === 'zh' ? /删\s*除/ : /^Delete$/ })
        .click()
      await expect(panel.locator('.video-caption-section')).toContainText(labels.videoNoCaption)
      const overflow = await panel.evaluate((element) => element.scrollWidth > element.clientWidth)
      expect(overflow).toBe(false)
      await panel.getByRole('button', { name: labels.videoDelete, exact: true }).click()
      await page
        .getByRole('dialog')
        .filter({ hasText: labels.videoDeleteTitle })
        .getByRole('button', { name: language === 'zh' ? /删\s*除/ : /^Delete$/ })
        .click()
      await expect(panel.getByText(labels.videoEmpty)).toBeVisible()
    })
