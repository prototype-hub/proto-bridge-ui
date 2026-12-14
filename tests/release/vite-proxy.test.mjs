import assert from 'node:assert/strict'
import { mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { loadConfigFromFile } from 'vite'

test('the development proxy defaults to loopback, honors overrides and stays off in mock mode', async () => {
  const root = process.cwd()
  const empty = mkdtempSync(join(tmpdir(), 'vite-proxy-'))
  const original = process.env.VITE_API_PROXY_TARGET
  async function proxy(mode) {
    const result = await loadConfigFromFile(
      { command: 'serve', mode },
      join(root, 'vite.config.ts'),
    )
    return result.config.server.proxy
  }
  try {
    // Avoid loading developer-specific .env files.
    process.chdir(empty)
    delete process.env.VITE_API_PROXY_TARGET
    assert.equal((await proxy('development'))['/api'].target, 'http://127.0.0.1:8080')
    process.env.VITE_API_PROXY_TARGET = 'http://127.0.0.1:8845'
    assert.equal((await proxy('development'))['/api'].target, 'http://127.0.0.1:8845')
    assert.equal(await proxy('mock'), undefined)
  } finally {
    if (original === undefined) delete process.env.VITE_API_PROXY_TARGET
    else process.env.VITE_API_PROXY_TARGET = original
    process.chdir(root)
    rmdirSync(empty)
  }
})
