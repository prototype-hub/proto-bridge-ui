import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { request } from '@/shared/api/client'
import { permissionKey } from '@/shared/auth/provider'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import ProjectDetail from '@/modules/protohub-manager-ui/views/project/detail/index.vue'
import { projectTestPinia } from '../fixtures/project-session'
import { ownerProjectAccess } from '../fixtures/project-access'
import { useSession } from '@/app/stores/session'
const { toolSetup } = vi.hoisted(() => ({ toolSetup: vi.fn() }))
vi.mock('@/shared/api/client', () => ({
  request: { get: vi.fn(), post: vi.fn(), put: vi.fn(), remove: vi.fn() },
}))
vi.mock('@/shared/api/public-client', () => ({ publicRequest: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/app/modules/extensions', () => ({
  contentType: () => undefined,
  extensions: {
    versionTools: [
      {
        setup: () => {
          toolSetup()
        },
        props: ['project', 'version'],
        emits: ['changed'],
        template:
          '<button data-version-tool @click="$emit(\'changed\')">Refresh {{ version.versionName }}</button>',
      },
    ],
  },
}))
const wrappers: VueWrapper[] = []
let updated = false
let dropAnchor = false
let projectType: string | null | undefined
beforeEach(() => {
  updated = false
  dropAnchor = false
  projectType = undefined
  vi.resetAllMocks()
  const layoutStyle = window.getComputedStyle(document.createElement('div'))
  vi.stubGlobal('getComputedStyle', () => layoutStyle)
  i18n.global.locale.value = 'zh'
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.mocked(request.get).mockImplementation(async (path) => ({
    success: true,
    status: 200,
    result:
      path === '/prototype-hub/projects/p1'
        ? {
            id: 'p1',
            name: 'Project',
            projectType,
            createdBy: 'u1',
            createdAt: 1,
            updatedAt: 1,
            ...ownerProjectAccess,
          }
        : {
            projectId: 'p1',
            versions: {
              used: updated ? 2 : 1,
              limit: 5,
              remaining: updated ? 3 : 4,
              canCreate: true,
              overLimit: false,
            },
          },
  }))
  vi.mocked(request.post).mockImplementation(async () => ({
    success: true,
    status: 200,
    result: {
      data: [
        {
          id: dropAnchor ? 'v2' : 'v1',
          projectId: 'p1',
          versionName: 'Version',
          entryFile: 'index.html',
          status: 'ready',
          createdBy: 'u1',
          createdAt: 1,
          runtimeBaseUrl: null,
          previewUrl: null,
          currentRevisionId: 'r1',
          revisionId: 'r1',
          revisionCount: 1,
          migrationRequired: false,
        },
      ],
      total: 1,
      pageIndex: 0,
      pageSize: 20,
    },
  }))
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})
async function render() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/projects/:id', name: 'project-detail', component: { template: '<div />' } }],
  })
  await router.push('/projects/p1')
  const wrapper = mount(ProjectDetail, {
    attachTo: document.body,
    global: {
      plugins: [projectTestPinia(), router, i18n],
      provide: { [permissionKey]: { can: () => true } },
      stubs: { UploadDialog: true, ShareDialog: true, ProjectMembersDialog: true },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, router }
}
it('refreshes both the authorized version list and capacity and restores the same tool identity', async () => {
  const { wrapper } = await render()
  const versions = () =>
    vi
      .mocked(request.post)
      .mock.calls.filter((call) => call[0] === '/prototype-hub/versions/_query').length
  const usage = () =>
    vi.mocked(request.get).mock.calls.filter((call) => call[0] === '/prototype-hub/versions/_usage')
      .length
  expect(versions()).toBe(1)
  expect(usage()).toBe(1)
  updated = true
  await wrapper.find('[data-version-tool]').trigger('click')
  await flushPromises()
  expect(versions()).toBe(2)
  expect(usage()).toBe(2)
  expect(wrapper.text()).toContain('2 / 5')
  expect(document.activeElement).toBe(wrapper.get('[data-version-tool]').element)
})
it('returns focus to the version heading when the refreshed page no longer contains the anchor', async () => {
  const { wrapper } = await render()
  updated = dropAnchor = true
  await wrapper.get('[data-version-tool]').trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(wrapper.get('.version-list-heading h2').element)
})
it('does not move focus into a changed actor scope after an in-flight refresh', async () => {
  const { wrapper } = await render()
  let finish!: (value: Awaited<ReturnType<typeof request.post>>) => void
  vi.mocked(request.post).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  await wrapper.get('[data-version-tool]').trigger('click')
  await flushPromises()
  useSession().user = { id: 'other', username: 'other', name: 'Other' }
  const outside = document.createElement('button')
  document.body.appendChild(outside)
  outside.focus()
  finish({ success: true, status: 200, result: { data: [], total: 0, pageIndex: 0, pageSize: 20 } })
  await flushPromises()
  expect(document.activeElement).toBe(outside)
  outside.remove()
})

it.each([
  ['prototype', true],
  [undefined, true],
  [null, true],
  ['ui_design', false],
  ['unavailable-module', false],
] as const)('limits prototype tools to applicable project type %s', async (type, supported) => {
  projectType = type
  const { wrapper } = await render()
  expect(wrapper.find('[data-version-tool]').exists()).toBe(supported)
  expect(toolSetup).toHaveBeenCalledTimes(supported ? 1 : 0)
  expect(wrapper.find(`button[aria-label="${protoLocales.zh.reviewGuests}"]`).exists()).toBe(
    supported,
  )
  for (const label of [protoLocales.zh.preview, protoLocales.zh.revisionHistory])
    expect(wrapper.find(`button[aria-label="${label}"]`).exists()).toBe(true)
  expect(wrapper.find('.version-management').exists()).toBe(true)
})
