import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { useWorkspace } from '@/modules/protohub-manager-ui/hooks/useWorkspace'
import type { WorkspaceContext } from '@/modules/protohub-manager-ui/types'
import { hookHarness } from '../fixtures/hook-harness'

const wrappers: VueWrapper[] = []
async function setup() {
  const context = ref<WorkspaceContext>({
    title: 'Project',
    versionName: 'V1',
    revisionId: 'r1',
    locationPath: '/preview/p1/v1',
    runtimeBaseUrl: '/api/prototype-hub/runtime/v1/private-runtime-grant',
    entryFile: 'index.html',
    pages: [
      { name: 'Home', pageId: 'home', path: 'index.html' },
      { name: 'Detail', pageId: 'detail', path: 'detail.html' },
      { name: 'Chinese', pageId: 'chinese', path: '中文% file.html' },
    ],
  })
  let state!: ReturnType<typeof useWorkspace>
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/preview/:projectId/:versionId',
        component: hookHarness(() => {
          state = useWorkspace(context)
        }),
      },
    ],
  })
  await router.push('/preview/p1/v1?revisionId=r1&pageId=home')
  wrappers.push(mount(RouterView, { global: { plugins: [router] } }))
  const frame = document.createElement('iframe')
  document.body.append(frame)
  state.frame.value = frame
  const messages = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  const command = () =>
    messages.mock.calls
      .map(([data]) => data)
      .filter((data) => data.type === 'PROTOTYPE_PAGE_LOCATION_COMMAND')
      .at(-1)!
  const respond = async (
    resourcePath: string,
    extra = {},
    source: MessageEventSource = frame.contentWindow!,
    origin = 'null',
  ) => {
    window.dispatchEvent(
      new MessageEvent('message', {
        source,
        origin,
        data: {
          type: 'PROTOTYPE_PAGE_LOCATION_EVENT',
          channel: command().channel,
          resourcePath,
          ...extra,
        },
      }),
    )
    await flushPromises()
  }
  state.loaded()
  return { state, router, context, frame, messages, command, respond }
}
beforeEach(() =>
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
)
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  document.querySelectorAll('iframe').forEach((frame) => frame.remove())
  vi.unstubAllGlobals()
})
it('synchronizes a naturally navigated manifest page without reloading it, then really returns to the old src', async () => {
  const { state, router, command, respond } = await setup()
  const original = state.url.value
  expect(command()).toEqual({
    type: 'PROTOTYPE_PAGE_LOCATION_COMMAND',
    channel: expect.any(String),
    prefixLength: '/api/prototype-hub/runtime/v1/private-runtime-grant/'.length,
  })
  expect(JSON.stringify(command())).not.toContain('private-runtime-grant')
  await respond('index.html')
  state.loaded()
  await respond('detail.html')
  expect(router.currentRoute.value.query).toEqual({ revisionId: 'r1', pageId: 'detail' })
  expect(state.currentPage.value).toBe('detail.html')
  expect(state.selectedPage.value?.name).toBe('Detail')
  expect(state.url.value).toBe(original)
  expect(state.frameKey.value).toBe(0)
  await state.select('index.html', 'home')
  await flushPromises()
  expect(router.currentRoute.value.query.pageId).toBe('home')
  expect(state.url.value).toBe(original)
  expect(state.frameKey.value).toBe(1)
})
it('rejects foreign sources, origins, stale channels and extra fields, and restores a known page after an unknown resource', async () => {
  const { state, router, command, respond } = await setup()
  await respond('detail.html', {}, window)
  await respond('detail.html', {}, undefined, 'https://foreign.invalid')
  await respond('detail.html', { channel: 'wrong-channel' })
  await respond('detail.html', { pageId: 'detail' })
  const stale = command().channel
  state.loaded()
  await respond('detail.html', { channel: stale })
  expect(router.currentRoute.value.query.pageId).toBe('home')
  await respond('../unknown.html')
  expect(router.currentRoute.value.query.pageId).toBe('home')
  expect(state.frameKey.value).toBe(1)
})
it('uses encoded manifest paths and restores the accepted page when a draft guard cancels natural navigation', async () => {
  const { state, router, respond } = await setup()
  await respond('%E4%B8%AD%E6%96%87%25%20file.html')
  expect(router.currentRoute.value.query.pageId).toBe('chinese')
  state.loaded()
  router.beforeEach((to) => to.query.pageId !== 'detail')
  await respond('detail.html')
  expect(router.currentRoute.value.query.pageId).toBe('chinese')
  expect(state.currentPage.value).toBe('中文% file.html')
  expect(state.url.value).toMatch(/%E4%B8%AD%E6%96%87%25%20file.html$/)
})

it('reloads a valid runtime after an invalid route unmounted the observed document', async () => {
  const { state, router, respond } = await setup()
  await respond('index.html')
  await router.push({ query: { revisionId: 'r1', pageId: 'missing' } })
  await flushPromises()
  expect(state.url.value).toBe('')
  await router.push({ query: { revisionId: 'r1', pageId: 'home' } })
  await flushPromises()
  expect(state.url.value).toMatch(/index.html$/)
  expect(state.loading.value).toBe(true)
})
