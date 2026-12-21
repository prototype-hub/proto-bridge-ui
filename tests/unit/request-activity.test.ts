import { afterEach, expect, it, vi } from 'vitest'
import axios from 'axios'
import { createClient } from '@/shared/api/client'
import { beginRequest, pendingRequests } from '@/shared/api/request-activity'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import RequestActivity from '@/shared/components/RequestActivity.vue'
import { i18n } from '@/shared/i18n'
it('counts overlapping requests and ends each activity only once', () => {
  const first = beginRequest(),
    second = beginRequest()
  expect(pendingRequests.value).toBe(2)
  first()
  first()
  expect(pendingRequests.value).toBe(1)
  second()
  expect(pendingRequests.value).toBe(0)
})
it('only counts foreground activity while a background request remains in flight', async () => {
  const release = new Map<string, () => void>()
  const client = createClient(
    true,
    axios.create({
      adapter: async (config) => {
        await new Promise<void>((resolve) => release.set(config.url!, resolve))
        return { config, status: 200, statusText: 'OK', headers: {}, data: { result: true } }
      },
    }),
  )
  const polling = client.get('/poll', undefined, { background: true })
  const foreground = client.get('/foreground', undefined, { silent: true })
  const count = pendingRequests.value
  release.get('/foreground')!()
  await foreground
  const remaining = pendingRequests.value
  release.get('/poll')!()
  await polling
  expect([count, remaining, pendingRequests.value]).toEqual([1, 0, 0])
})
it('tracks anonymous binary and silent member requests through success, failure and cancellation', async () => {
  let release!: () => void
  const client = createClient(
    false,
    axios.create({
      adapter: async (config) => {
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'image/png' },
          data: new Blob(['image']),
        }
      },
    }),
  )
  const binary = client.getStream('/image', undefined, { silent: true })
  expect(pendingRequests.value).toBe(1)
  release()
  await binary
  expect(pendingRequests.value).toBe(0)
  const failing = createClient(
    true,
    axios.create({
      adapter: async () => {
        throw new Error('failed')
      },
    }),
  )
  await expect(failing.get('/failed', undefined, { silent: true })).rejects.toThrow()
  expect(pendingRequests.value).toBe(0)
  const cancelled = new AbortController()
  cancelled.abort()
  await expect(client.get('/cancel', undefined, { signal: cancelled.signal })).rejects.toThrow()
  expect(pendingRequests.value).toBe(0)
})

afterEach(() => vi.useRealTimers())

it('delays progress for short requests and cancels pending indicators on unmount', async () => {
  vi.useFakeTimers()
  const wrapper = mount(RequestActivity, { attachTo: document.body, global: { plugins: [i18n] } })
  const end = beginRequest()
  try {
    await vi.advanceTimersByTimeAsync(199)
    expect(document.querySelector('.request-activity')).toBeNull()
    end()
    await vi.advanceTimersByTimeAsync(200)
    expect(document.querySelector('.request-activity')).toBeNull()
    const finish = beginRequest()
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(200)
    expect(document.querySelector('.request-activity')).toBeNull()
    finish()
  } finally {
    end()
    wrapper.unmount()
  }
})

it('announces overlapping requests without blocking focus or changing workspace inert ownership', async () => {
  vi.useFakeTimers()
  const trigger = document.createElement('button'),
    blockedWorkspace = document.createElement('div')
  blockedWorkspace.setAttribute('inert', '')
  document.body.append(trigger, blockedWorkspace)
  trigger.focus()
  const wrapper = mount(RequestActivity, { attachTo: document.body, global: { plugins: [i18n] } })
  const first = beginRequest(),
    second = beginRequest()
  try {
    await vi.advanceTimersByTimeAsync(200)
    const progress = document.querySelector<HTMLElement>('.request-activity')!
    expect(progress.getAttribute('role')).toBe('status')
    expect(progress.getAttribute('aria-live')).toBe('polite')
    expect(progress.textContent).toContain(i18n.global.t('common.loading'))
    expect(document.activeElement).toBe(trigger)
    expect(trigger.hasAttribute('inert')).toBe(false)
    expect(blockedWorkspace.hasAttribute('inert')).toBe(true)
    const keyboard = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true })
    progress.dispatchEvent(keyboard)
    expect(keyboard.defaultPrevented).toBe(false)
    first()
    await nextTick()
    expect(document.querySelector('.request-activity')).toBe(progress)
    blockedWorkspace.removeAttribute('inert')
    second()
    await nextTick()
    expect(document.querySelector('.request-activity')).toBeNull()
    expect(blockedWorkspace.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(trigger)
  } finally {
    first()
    second()
    wrapper.unmount()
    trigger.remove()
    blockedWorkspace.remove()
  }
})
