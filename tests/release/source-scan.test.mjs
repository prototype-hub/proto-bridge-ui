import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

for (const [script, prohibited] of [
  ['verify-open-source.mjs', '@jetlinks-web/fixture'],
  ['secret-scan.mjs', 'ghp_' + 'x'.repeat(35)],
])
  test(`${script} ignores nested Git metadata and still rejects prohibited source`, () => {
    const root = mkdtempSync(join(tmpdir(), 'proto-source-scan-'))
    try {
      for (const dir of ['src/extension/.git', 'public', 'tools', 'third-party'])
        mkdirSync(join(root, dir), { recursive: true })
      writeFileSync(join(root, 'src/extension/.git/config'), prohibited)
      symlinkSync('absent', join(root, 'src/extension/.git/broken'))
      writeFileSync(join(root, 'package.json'), JSON.stringify({ license: 'Apache-2.0' }))
      writeFileSync(join(root, 'LICENSE'), 'Apache License')
      writeFileSync(join(root, 'vite.config.ts'), '')
      const target = fileURLToPath(new URL(`../../tools/${script}`, import.meta.url))
      const run = () => spawnSync(process.execPath, [target], { cwd: root, encoding: 'utf8' })
      const clean = run()
      assert.equal(clean.status, 0, clean.stderr)
      writeFileSync(join(root, 'src/content.ts'), prohibited)
      assert.notEqual(run().status, 0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
