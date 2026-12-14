import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('Nginx exempts only prototype runtime paths from SAMEORIGIN', () => {
  const config = readFileSync(new URL('../../nginx.conf', import.meta.url), 'utf8')
  assert.match(config, /set \$prototype_frame_options "SAMEORIGIN";/)
  assert.match(config, /add_header X-Frame-Options \$prototype_frame_options always;/)
  const rule = config.match(/if \(\$uri ~ "([^"]+)"\) \{\s*set \$prototype_frame_options "";\s*\}/)
  assert.ok(rule)
  const runtime = new RegExp(rule[1])
  const share = '/api/prototype-hub/public/shares/token/key'
  for (const path of [
    '/api/prototype-hub/runtime/version/key/child.html',
    `${share}/runtime/child.html`,
    `${share}/revisions/rev/runtime/原型图/child.html`,
  ])
    assert.match(path, runtime)

  for (const path of [
    '/share/token',
    '/api/prototype-hub/projects',
    `${share}/revisions/rev/pages`,
    `${share}/revisions/rev/visits`,
    `${share}/revisions/runtime/child.html`,
    `${share}/revisions/rev/runtime-other/child.html`,
  ])
    assert.doesNotMatch(path, runtime)
})
