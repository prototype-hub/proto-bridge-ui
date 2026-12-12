import fs from 'node:fs'
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
// Synthetic manifest benchmark: measures page picker CPU work, not whole-platform latency.
const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '')
const require = createRequire(`${root}/package.json`)
const ts = require('typescript')
const compile = (source) =>
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const urls = dataUrl(
  compile(fs.readFileSync(`${root}/src/modules/protohub-manager-ui/utils/urls.ts`, 'utf8')),
)
const previewSource = compile(
  fs.readFileSync(`${root}/src/modules/protohub-manager-ui/utils/preview-location.ts`, 'utf8'),
).replace("'./urls'", JSON.stringify(urls))
globalThis.window = { location: { origin: 'http://127.0.0.1:5173' } }
const { flattenPages, stablePageId, selectablePage, navigablePages } = await import(
  dataUrl(previewSource)
)
const before = (context) =>
  flattenPages(context.pages).flatMap((page) => {
    const pageId = stablePageId(page, context.pages)
    return pageId && selectablePage(page, context.runtimeBaseUrl)
      ? [{ pageId, name: page.name }]
      : []
  })
const after = (context) =>
  navigablePages(context.pages, context.runtimeBaseUrl).map((page) => ({
    pageId: page.pageId,
    name: page.name,
  }))
const median = (samples) => samples.toSorted((a, b) => a - b)[Math.floor(samples.length / 2)]
const results = []
for (const count of [100, 500, 1000, 3000]) {
  const context = {
    runtimeBaseUrl: '/api/prototype-hub/runtime/v1/key',
    pages: Array.from({ length: count }, (_, index) => ({
      name: `Page ${index}`,
      pageId: `page-${index}`,
      path: `page-${index}.html`,
    })),
  }
  if (JSON.stringify(before(context)) !== JSON.stringify(after(context)))
    throw new Error('Behavior differs')
  for (let warm = 0; warm < 3; warm++) {
    before(context)
    after(context)
  }
  const oldSamples = [],
    newSamples = []
  for (let index = 0; index < 11; index++) {
    let start = performance.now()
    before(context)
    oldSamples.push(performance.now() - start)
    start = performance.now()
    after(context)
    newSamples.push(performance.now() - start)
  }
  const beforeMs = median(oldSamples),
    afterMs = median(newSamples)
  results.push({
    pages: count,
    beforeMs: +beforeMs.toFixed(3),
    afterMs: +afterMs.toFixed(3),
    speedup: +(beforeMs / afterMs).toFixed(2),
  })
}
console.log(
  JSON.stringify(
    {
      environment: {
        node: process.version,
        platform: process.platform,
        architecture: process.arch,
      },
      iterations: 11,
      statistic: 'median',
      results,
    },
    null,
    2,
  ),
)
