import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { usePreview } from '@/modules/protohub-manager-ui/views/preview/hooks/usePreview'
import { projectsApi, versionsApi } from '@/modules/protohub-manager-ui/api'
import { permissionKey } from '@/shared/auth/provider'
import { ApiError } from '@/shared/api/errors'
import { hookHarness } from '../fixtures/hook-harness'
vi.mock('vue-router', () => ({ useRoute: () => route }))
vi.mock('@/modules/protohub-manager-ui/api', () => ({
  projectsApi: { get: vi.fn() },
  versionsApi: {
    get: vi.fn(),
    revision: vi.fn(),
    currentRevision: vi.fn(),
    revisionPages: vi.fn(),
    revisionPreviewSession: vi.fn(),
    renewRevisionPreviewSession: vi.fn(),
  },
}))
const route = reactive({
  path: '/preview/p1/v1',
  params: { projectId: 'p1', versionId: 'v1' },
  query: {} as Record<string, string>,
})
const token = 'a'.repeat(64)
const runtimeBaseUrl = `/api/prototype-hub/runtime/v1/${token}`
const previewUrl = `${runtimeBaseUrl}/index.html`
const actor = ref('u1')
let wrapper: VueWrapper | undefined
let state: ReturnType<typeof usePreview>
const unavailable = vi.fn()
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { resolve, promise }
}
async function setup() {
  wrapper = mount(
    hookHarness(() => {
      state = usePreview(unavailable, () => actor.value)
    }),
    { global: { provide: { [permissionKey]: { can: () => true } } } },
  )
  await flushPromises()
  return state.data.value
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1000000)
  vi.clearAllMocks()
  actor.value = 'u1'
  route.query = {}
  route.params = { projectId: 'p1', versionId: 'v1' }
  vi.mocked(projectsApi.get).mockResolvedValue({
    id: 'p1',
    name: 'Project',
    capabilities: { read: true },
  } as never)
  vi.mocked(versionsApi.get).mockResolvedValue({ id: 'v1', projectId: 'p1' } as never)
  vi.mocked(versionsApi.currentRevision).mockResolvedValue({
    id: 'r1',
    projectId: 'p1',
    versionId: 'v1',
    entryFile: 'index.html',
  } as never)
  vi.mocked(versionsApi.revision).mockResolvedValue({
    id: 'r1',
    projectId: 'p1',
    versionId: 'v1',
    entryFile: 'index.html',
  } as never)
  vi.mocked(versionsApi.revisionPages).mockResolvedValue([{ name: 'Home', path: 'index.html' }])
  vi.mocked(versionsApi.revisionPreviewSession).mockImplementation(async () => ({
    runtimeBaseUrl,
    previewUrl,
    expiresAt: Date.now() + 300000,
  }))
  vi.mocked(versionsApi.renewRevisionPreviewSession).mockImplementation(async () => ({
    runtimeBaseUrl,
    previewUrl,
    expiresAt: Date.now() + 300000,
  }))
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.useRealTimers()
})
it('renews the same fixed grant before expiry without replacing workspace data or iframe URL', async () => {
  const original = await setup()
  route.query = { revisionId: 'r1', pageId: 'page2' }
  await flushPromises()
  await vi.advanceTimersByTimeAsync(240000)
  await flushPromises()
  expect(versionsApi.renewRevisionPreviewSession).toHaveBeenCalledWith(
    'v1',
    'r1',
    token,
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(state.data.value).toBe(original)
  expect(state.data.value?.runtimeBaseUrl).toBe(runtimeBaseUrl)
  expect(versionsApi.revisionPreviewSession).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(61000)
  expect(state.data.value).toBe(original)
  expect(state.expired.value).toBe(false)
})
it.each([401, 403, 404])('clears immediately when renewal is denied with %s', async (status) => {
  vi.mocked(versionsApi.renewRevisionPreviewSession).mockRejectedValue(
    new ApiError('Denied', status),
  )
  await setup()
  await vi.advanceTimersByTimeAsync(240000)
  await flushPromises()
  expect(state.data.value).toBeUndefined()
  expect(state.expired.value).toBe(true)
  expect(unavailable).toHaveBeenCalledTimes(1)
})
it('retries transient failures within the server deadline and never invents local validity', async () => {
  vi.mocked(versionsApi.renewRevisionPreviewSession).mockRejectedValue(new ApiError('Offline', 0))
  await setup()
  await vi.advanceTimersByTimeAsync(250000)
  expect(vi.mocked(versionsApi.renewRevisionPreviewSession).mock.calls.length).toBeGreaterThan(1)
  expect(state.data.value).toBeDefined()
  await vi.advanceTimersByTimeAsync(50000)
  expect(state.data.value).toBeUndefined()
})
it('expires a pending renewal at the old deadline and ignores its late success', async () => {
  const pending = deferred<{ runtimeBaseUrl: string; previewUrl: string; expiresAt: number }>()
  vi.mocked(versionsApi.renewRevisionPreviewSession).mockReturnValue(pending.promise)
  await setup()
  await vi.advanceTimersByTimeAsync(300000)
  const options = vi.mocked(versionsApi.renewRevisionPreviewSession).mock.calls[0]![3]
  expect(options?.signal?.aborted).toBe(true)
  expect(state.data.value).toBeUndefined()
  pending.resolve({ runtimeBaseUrl, previewUrl, expiresAt: Date.now() + 300000 })
  await flushPromises()
  expect(state.data.value).toBeUndefined()
})
it('aborts renewals on actor change and never applies the old actor result to a new scope', async () => {
  const pending = deferred<{ runtimeBaseUrl: string; previewUrl: string; expiresAt: number }>()
  vi.mocked(versionsApi.renewRevisionPreviewSession).mockReturnValue(pending.promise)
  await setup()
  await vi.advanceTimersByTimeAsync(240000)
  const options = vi.mocked(versionsApi.renewRevisionPreviewSession).mock.calls[0]![3]
  actor.value = 'u2'
  await flushPromises()
  expect(options?.signal?.aborted).toBe(true)
  const current = state.data.value
  pending.resolve({ runtimeBaseUrl, previewUrl, expiresAt: Date.now() + 600000 })
  await flushPromises()
  expect(state.data.value).toBe(current)
  wrapper?.unmount()
  wrapper = undefined
  await vi.advanceTimersByTimeAsync(300000)
  expect(versionsApi.renewRevisionPreviewSession).toHaveBeenCalledTimes(1)
})
it('rejects a rotated runtime URL and checks the hard expiry when visibility returns', async () => {
  vi.mocked(versionsApi.renewRevisionPreviewSession).mockResolvedValue({
    runtimeBaseUrl: runtimeBaseUrl + 'x',
    previewUrl,
    expiresAt: 2000000,
  })
  await setup()
  await vi.advanceTimersByTimeAsync(240000)
  expect(state.data.value).toBeUndefined()
  expect(unavailable).toHaveBeenCalledOnce()
  await state.load()
  vi.setSystemTime(Date.now() + 300001)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(state.data.value).toBeUndefined()
})
