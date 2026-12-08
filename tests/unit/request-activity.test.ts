import { expect, it } from 'vitest'
import axios from 'axios'
import { createClient } from '@/shared/api/client'
import { beginRequest, pendingRequests } from '@/shared/api/request-activity'
import { flushPromises, mount } from '@vue/test-utils'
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

it('blocks pointer and keyboard background access until the final request settles and restores focus', async () => {
  const trigger = document.createElement('button')
  const alreadyBlocked = document.createElement('div')
  alreadyBlocked.setAttribute('inert', '')
  document.body.append(trigger, alreadyBlocked)
  trigger.focus()
  const wrapper = mount(RequestActivity, { attachTo: document.body, global: { plugins: [i18n] } })
  const first = beginRequest(),
    second = beginRequest()
  try {
    await flushPromises()
    const overlay = document.querySelector<HTMLElement>('.request-activity')!
    expect(document.activeElement).toBe(overlay)
    expect(trigger.hasAttribute('inert')).toBe(true)
    first()
    await flushPromises()
    expect(document.querySelector('.request-activity')).toBe(overlay)
    const popup = document.createElement('button')
    document.body.append(popup)
    await flushPromises()
    expect(popup.hasAttribute('inert')).toBe(true)
    second()
    await flushPromises()
    expect(document.querySelector('.request-activity')).toBeNull()
    expect(trigger.hasAttribute('inert')).toBe(false)
    expect(alreadyBlocked.hasAttribute('inert')).toBe(true)
    expect(popup.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(trigger)
    popup.remove()
  } finally {
    first()
    second()
    wrapper.unmount()
    trigger.remove()
    alreadyBlocked.remove()
  }
})

it('preserves workspace inert changes made while a request mask owns the background', async () => {
  const closingWorkspace = document.createElement('div'),
    openingWorkspace = document.createElement('div')
  closingWorkspace.setAttribute('inert', '')
  document.body.append(closingWorkspace, openingWorkspace)
  const wrapper = mount(RequestActivity, { attachTo: document.body, global: { plugins: [i18n] } })
  const end = beginRequest()
  try {
    await flushPromises()
    closingWorkspace.removeAttribute('inert')
    closingWorkspace.setAttribute('inert', '')
    closingWorkspace.removeAttribute('inert')
    openingWorkspace.setAttribute('inert', '')
    openingWorkspace.removeAttribute('inert')
    openingWorkspace.setAttribute('inert', '')
    await flushPromises()
    expect(closingWorkspace.hasAttribute('inert')).toBe(true)
    end()
    await flushPromises()
    expect(closingWorkspace.hasAttribute('inert')).toBe(false)
    expect(openingWorkspace.hasAttribute('inert')).toBe(true)
  } finally {
    end()
    wrapper.unmount()
    closingWorkspace.remove()
    openingWorkspace.remove()
  }
})

it('focuses the newly opened dialog when the old trigger becomes background during the mask', async () => {
  const previousRoot = document.createElement('div'),
    trigger = document.createElement('button')
  previousRoot.append(trigger)
  document.body.append(previousRoot)
  trigger.focus()
  const wrapper = mount(RequestActivity, { attachTo: document.body, global: { plugins: [i18n] } })
  const end = beginRequest()
  const dialog = document.createElement('section'),
    next = document.createElement('button')
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('aria-modal', 'true')
  dialog.append(next)
  try {
    await flushPromises()
    previousRoot.setAttribute('inert', '')
    document.body.append(dialog)
    await flushPromises()
    expect(dialog.hasAttribute('inert')).toBe(true)
    end()
    await flushPromises()
    expect(previousRoot.hasAttribute('inert')).toBe(true)
    expect(dialog.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(next)
  } finally {
    end()
    wrapper.unmount()
    previousRoot.remove()
    dialog.remove()
  }
})
