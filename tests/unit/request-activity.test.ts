import { expect, it } from 'vitest'
import axios from 'axios'
import { createClient } from '@/shared/api/client'
import { beginRequest, pendingRequests } from '@/shared/api/request-activity'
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
