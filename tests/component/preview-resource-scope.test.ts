import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import PreviewView from '@/modules/protohub-manager-ui/views/preview/index.vue'
import { projectsApi, versionsApi } from '@/modules/protohub-manager-ui/api'
import { useSession } from '@/app/stores/session'
import { ApiError } from '@/shared/api/errors'
import { permissionKey } from '@/shared/auth/provider'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import { projectTestPinia } from '../fixtures/project-session'
import { tokenScope } from '../fixtures/design-token-package'

vi.mock('@/app/modules/extensions', async (original) => {
  const actual = await original<typeof import('@/app/modules/extensions')>()
  const { defineComponent, h, ref } = await import('vue')
  return {
    ...actual,
    extensions: {
      ...actual.extensions,
      previewResourceTools: [
        {
          key: 'resource',
          labelKey: 'test.resource',
          component: defineComponent({
            name: 'ScopedResource',
            props: { context: { type: Object, default: undefined }, open: Boolean },
            setup() {
              const draft = ref('')
              return () =>
                h('section', { 'data-resource': true }, [
                  h('input', {
                    value: draft.value,
                    onInput: (event: Event) => {
                      draft.value = (event.target as HTMLInputElement).value
                    },
                  }),
                ])
            },
          }),
        },
      ],
    },
  }
})
const wrappers: VueWrapper[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(projectsApi, 'get').mockImplementation(async () => structuredClone(tokenScope.project))
  vi.spyOn(versionsApi, 'get').mockResolvedValue({
    ...tokenScope.revision,
    revisionId: 'r1',
    currentRevisionId: 'r1',
    revisionCount: 1,
    migrationRequired: false,
    status: 'ready',
    runtimeBaseUrl: null,
    previewUrl: null,
  })
  vi.spyOn(versionsApi, 'revision').mockImplementation(async () =>
    structuredClone(tokenScope.revision),
  )
  vi.spyOn(versionsApi, 'revisionPages').mockResolvedValue([])
  vi.spyOn(versionsApi, 'revisionPreviewSession').mockImplementation(async () => ({
    runtimeBaseUrl: '/api/prototype-hub/runtime/v1/scoped-key',
    previewUrl: '/api/prototype-hub/runtime/v1/scoped-key/index.html',
    expiresAt: Date.now() + 300000,
  }))
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh, test: { resource: 'Resource' } })
  i18n.global.locale.value = 'zh'
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function setup() {
  const pinia = projectTestPinia(),
    query = ref(true),
    save = ref(true)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/preview/:projectId/:versionId', component: PreviewView },
      { path: '/search', name: 'PrototypeHub-search', component: { template: '<div />' } },
    ],
  })
  await router.push('/preview/p1/v1?revisionId=r1')
  const wrapper = mount(RouterView, {
    global: {
      plugins: [router, pinia, i18n],
      provide: {
        [permissionKey]: {
          can: (value: string) => (value.endsWith(':query') ? query.value : save.value),
        },
      },
      stubs: {
        Teleport: true,
        PrototypeWorkspace: { template: '<div data-runtime-frame><slot name="actions" /></div>' },
        ADropdown: { template: '<div><slot /><slot name="overlay" /></div>' },
        ReviewThreadsDrawer: true,
        ReviewThreadsOverviewDrawer: true,
        ReviewAssociationsDrawer: true,
      },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  await wrapper
    .findAll('[role="menuitem"]')
    .find((item) => item.text() === 'Resource')!
    .trigger('click')
  await flushPromises()
  const workspace = wrapper.findComponent({ name: 'ScopedResource' })
  await workspace.get('input').setValue('Unsaved member resource')
  return { wrapper, workspace, router, query, save, session: useSession(pinia) }
}
async function reauthorize(wrapper: VueWrapper) {
  await wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.reauthorizePreview)!
    .trigger('click')
  await flushPromises()
}
it('preserves the resource instance and draft across runtime expiry and reauthorization, disabling only page navigation', async () => {
  const { wrapper, workspace, save } = await setup()
  const id = workspace.vm.$.uid
  await vi.advanceTimersByTimeAsync(300000)
  await flushPromises()
  expect(wrapper.find('[data-runtime-frame]').exists()).toBe(false)
  expect(wrapper.findComponent({ name: 'ScopedResource' }).vm.$.uid).toBe(id)
  expect((workspace.get('input').element as HTMLInputElement).value).toBe('Unsaved member resource')
  expect(workspace.props('context')).toMatchObject({
    actorId: 'u1',
    revisionId: 'r1',
    canEdit: true,
    disabled: false,
    navigationDisabled: true,
  })
  expect(JSON.stringify(workspace.props('context'))).not.toContain('runtime')
  save.value = false
  await flushPromises()
  expect(workspace.props('context').canEdit).toBe(false)
  save.value = true
  await reauthorize(wrapper)
  expect(wrapper.findComponent({ name: 'ScopedResource' }).vm.$.uid).toBe(id)
  expect(workspace.props('context').navigationDisabled).toBe(false)
  expect((workspace.get('input').element as HTMLInputElement).value).toBe('Unsaved member resource')
})
it.each(['actor', 'query', 'project', 'version', 'revision'] as const)(
  'clears the member resource on real %s change',
  async (kind) => {
    const { wrapper, session, query, router } = await setup()
    if (kind === 'actor') session.user = { id: 'u2', username: 'other', name: 'Other', status: 1 }
    else if (kind === 'query') query.value = false
    else
      await router.push(
        kind === 'project'
          ? '/preview/p2/v1?revisionId=r1'
          : kind === 'version'
            ? '/preview/p1/v2?revisionId=r1'
            : '/preview/p1/v1?revisionId=r2',
      )
    await flushPromises()
    expect(wrapper.findComponent({ name: 'ScopedResource' }).exists()).toBe(false)
  },
)
it.each(['READ', 401, 403, 404] as const)(
  'clears the member resource on fresh %s revocation',
  async (status) => {
    const { wrapper } = await setup()
    await vi.advanceTimersByTimeAsync(300000)
    if (status === 'READ')
      vi.mocked(projectsApi.get).mockResolvedValueOnce({
        ...tokenScope.project,
        capabilities: { ...tokenScope.project.capabilities, read: false },
      })
    else
      vi.mocked(projectsApi.get).mockRejectedValueOnce(
        new ApiError('Member scope unavailable', status),
      )
    await reauthorize(wrapper)
    expect(wrapper.findComponent({ name: 'ScopedResource' }).exists()).toBe(false)
  },
)

it.each(['pages', 'session'] as const)(
  'clears the resource on fresh %s member-authorization denial',
  async (resource) => {
    const { wrapper } = await setup()
    await vi.advanceTimersByTimeAsync(300000)
    vi.mocked(
      resource === 'pages' ? versionsApi.revisionPages : versionsApi.revisionPreviewSession,
    ).mockRejectedValueOnce(new ApiError('Member authorization revoked', 403))
    await reauthorize(wrapper)
    expect(wrapper.findComponent({ name: 'ScopedResource' }).exists()).toBe(false)
  },
)
it.each([
  ['pages', 0],
  ['pages', 500],
  ['session', 0],
  ['session', 500],
] as const)('preserves the resource on temporary %s %s failure', async (resource, status) => {
  const { wrapper, workspace } = await setup()
  await vi.advanceTimersByTimeAsync(300000)
  vi.mocked(
    resource === 'pages' ? versionsApi.revisionPages : versionsApi.revisionPreviewSession,
  ).mockRejectedValueOnce(new ApiError('Temporary failure', status))
  await reauthorize(wrapper)
  expect(wrapper.findComponent({ name: 'ScopedResource' }).vm.$.uid).toBe(workspace.vm.$.uid)
  expect((workspace.get('input').element as HTMLInputElement).value).toBe('Unsaved member resource')
})
