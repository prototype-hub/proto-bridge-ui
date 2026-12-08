import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { request } from '@/shared/api/client'
import { permissionKey } from '@/shared/auth/provider'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import type { Project, Revision, Version } from '@/modules/protohub-manager-ui/types'
import RevisionHistoryDrawer from '@/modules/protohub-manager-ui/views/project/components/RevisionHistoryDrawer.vue'
import { ownerProjectAccess } from '../fixtures/project-access'

vi.mock('@/shared/api/client', () => ({ request: { get: vi.fn() } }))
vi.mock('@/shared/api/public-client', () => ({ publicRequest: { get: vi.fn(), post: vi.fn() } }))
const project: Project = {
  id: 'p1',
  name: 'Project',
  createdBy: 'u1',
  createdAt: 1,
  updatedAt: 1,
  ...ownerProjectAccess,
}
const version: Version = {
  id: 'v1',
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
  revisionCount: 2,
  migrationRequired: false,
}
const revisions: Revision[] = ['r1', 'r2'].map((id) => ({
  id,
  projectId: 'p1',
  versionId: 'v1',
  versionName: 'Version',
  entryFile: 'index.html',
  manifestSha256: 'a'.repeat(64),
  fileCount: 3,
  totalBytes: 100,
  createdBy: 'u1',
  createdAt: 1,
}))
const wrappers: VueWrapper[] = []
const drawer = () => new DOMWrapper(document.body).get('.revision-history-drawer')

beforeEach(() => {
  vi.mocked(request.get)
    .mockReset()
    .mockResolvedValue({ success: true, status: 200, result: revisions })
  i18n.global.locale.value = 'zh'
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh })
  const computedStyle = window.getComputedStyle.bind(window)
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }))
  vi.stubGlobal('open', vi.fn())
})
afterEach(async () => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  await flushPromises()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})
async function render(projectType?: string | null) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/compare/:projectId/:versionId',
        name: 'PrototypeHub-revision-compare',
        component: { template: '<div />' },
      },
    ],
  })
  await router.push('/compare/p1/v1')
  const wrapper = mount(RevisionHistoryDrawer, {
    props: { project: { ...project, projectType } as Project, version },
    attachTo: document.body,
    global: { plugins: [router, i18n], provide: { [permissionKey]: { can: () => true } } },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

it.each([
  ['prototype', true],
  [undefined, true],
  [null, true],
  ['ui_design', false],
  ['unavailable-module', false],
] as const)(
  'retains fixed history previews but only applicable prototype actions for %s',
  async (type, supported) => {
    const wrapper = await render(type)
    expect(drawer().findAll('thead th')).toHaveLength(supported ? 3 : 2)
    expect(drawer().find('.history-compare-bar').exists()).toBe(supported)
    expect(drawer().find('input[type="checkbox"]').exists()).toBe(supported)
    expect(drawer().find(`button[aria-label="${protoLocales.zh.feedbackHelp}"]`).exists()).toBe(
      supported,
    )
    for (const label of [
      protoLocales.zh.pageResources,
      protoLocales.zh.workItems,
      protoLocales.zh.qualityCheck,
    ]) {
      const action = drawer().find(`button[aria-label="${label}"]`)
      expect(action.exists()).toBe(supported)
      if (supported) {
        expect(action.text()).toBe('')
        expect(action.find('svg').exists()).toBe(true)
      }
    }
    const preview = drawer().get(`button[aria-label="${protoLocales.zh.preview}"]`)
    await preview.trigger('click')
    expect(wrapper.emitted('preview')?.[0]).toEqual([version, 'r1'])
    if (!supported) {
      expect(drawer().text()).toContain(protoLocales.zh.revisionHistoryHint)
      expect(drawer().text()).not.toContain(protoLocales.zh.historyFixedContext)
      expect(request.get).toHaveBeenCalledOnce()
    }
  },
)

it('discards comparison selection when the history scope stops supporting prototype tools', async () => {
  const wrapper = await render('prototype')
  await drawer().get('input[type="checkbox"]').setValue(true)
  expect(drawer().get('.history-compare-bar').text()).toContain('1 / 2')
  await wrapper.setProps({ project: { ...project, projectType: 'ui_design' } })
  expect(drawer().find('.history-compare-bar').exists()).toBe(false)
  expect(drawer().findAll('thead th')).toHaveLength(2)
  await wrapper.setProps({ project: { ...project, projectType: 'prototype' } })
  expect(drawer().get('.history-compare-bar').text()).toContain('0 / 2')
  expect(window.open).not.toHaveBeenCalled()
})
