import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, reactive, type EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { extensions, type ProjectContentType } from '@/app/modules/extensions'
import { availableProjectTypes, installedProjectMenus } from '@/app/modules/project-types'
import { usePreview } from '@/modules/protohub-manager-ui/views/preview/hooks/usePreview'
import { usePublicShare } from '@/modules/protohub-manager-ui/views/share/hooks/usePublicShare'
import { projectsApi, versionsApi, publicApi } from '@/modules/protohub-manager-ui/api'
import type { Project, Version, Revision, PublicShare } from '@/modules/protohub-manager-ui/types'
import { ownerProjectAccess } from '../fixtures/project-access'
const { route } = vi.hoisted(() => ({
  route: {
    params: { projectId: 'p1', versionId: 'v1', token: 'share' },
    path: '/preview/p1/v1',
    query: {} as Record<string, unknown>,
  },
}))
vi.mock('vue-router', () => ({ useRoute: () => reactive(route) }))
vi.mock('@/modules/protohub-manager-ui/api', () => ({
  projectsApi: { get: vi.fn() },
  versionsApi: {
    get: vi.fn(),
    revision: vi.fn(),
    currentRevision: vi.fn(),
    revisionPages: vi.fn(),
    revisionPreviewSession: vi.fn(),
  },
  publicApi: { get: vi.fn(), verify: vi.fn(), pages: vi.fn() },
}))
const registered = [...extensions.projectTypes]
const provider: ProjectContentType = {
  value: 'example',
  labelKey: 'example.label',
  memberViewer: {},
  publicViewer: {},
  importFile: {
    accept: '.example',
    hintKey: 'example.hint',
    errorKey: 'example.invalid',
    validate: () => true,
  },
}
const project: Project = {
  id: 'p1',
  name: 'Project',
  projectType: 'example',
  createdBy: 'u1',
  createdAt: 1,
  updatedAt: 1,
  ...ownerProjectAccess,
}
const version: Version = {
  id: 'v1',
  projectId: 'p1',
  versionName: 'V1',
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
}
const revision: Revision = {
  id: 'r1',
  projectId: 'p1',
  versionId: 'v1',
  versionName: 'V1',
  entryFile: 'index.html',
  manifestSha256: 'hash',
  fileCount: 1,
  totalBytes: 1,
  createdBy: 'u1',
  createdAt: 1,
}
const share: PublicShare = {
  token: 'share',
  revisionId: 'r1',
  projectType: 'example',
  allowDownload: false,
  revisionMode: 'fixed',
  projectName: 'Project',
  versionName: 'V1',
  passwordRequired: true,
}
let scope: EffectScope
beforeEach(() => {
  vi.clearAllMocks()
  extensions.projectTypes.splice(0, extensions.projectTypes.length, provider)
  route.query = {}
  scope = effectScope()
  vi.mocked(projectsApi.get).mockResolvedValue(project)
  vi.mocked(versionsApi.get).mockResolvedValue(version)
  vi.mocked(versionsApi.currentRevision).mockResolvedValue(revision)
})
afterEach(() => {
  scope.stop()
  extensions.projectTypes.splice(0, extensions.projectTypes.length, ...registered)
})
it('offers only content types installed in both frontend and backend', () => {
  expect(
    availableProjectTypes([
      { value: 'prototype', labelKey: 'server.label', available: true },
      { value: 'example', labelKey: 'server.example', available: true },
      { value: 'missing', labelKey: 'missing', available: true },
    ]),
  ).toEqual([
    { value: 'prototype', labelKey: 'proto.projectTypePrototype' },
    { value: 'example', labelKey: 'example.label' },
  ])
  expect(
    availableProjectTypes([{ value: 'example', labelKey: 'example', available: false }]),
  ).toEqual([])
})
it('authorizes an immutable member revision then delegates before any HTML runtime request', async () => {
  const state = scope.run(() => usePreview(undefined, () => 'u1'))!
  await flushPromises()
  expect(state.content.value).toEqual({ project, revision, actorId: 'u1' })
  expect(state.data.value).toBeUndefined()
  expect(versionsApi.revisionPages).not.toHaveBeenCalled()
  expect(versionsApi.revisionPreviewSession).not.toHaveBeenCalled()
})
it('does not fall back to an iframe when a content module is unavailable', async () => {
  vi.mocked(projectsApi.get).mockResolvedValue({ ...project, projectType: 'missing' })
  const state = scope.run(() => usePreview())!
  await flushPromises()
  expect(state.content.value).toBeUndefined()
  expect(state.error.value).toBeTruthy()
  expect(versionsApi.revisionPreviewSession).not.toHaveBeenCalled()
})
it('requires the original password grant before delegating public content without HTML URLs', async () => {
  vi.mocked(publicApi.get).mockResolvedValue(share)
  vi.mocked(publicApi.verify).mockResolvedValue({ ...share, accessKey: 'key' })
  const state = scope.run(usePublicShare)!
  await flushPromises()
  expect(state.resource.data.value.content).toBeUndefined()
  state.password.value = 'password'
  await state.verify()
  expect(state.resource.data.value.content?.share.accessKey).toBe('key')
  expect(state.resource.data.value.context).toBeUndefined()
  expect(publicApi.pages).not.toHaveBeenCalled()
})

it('keeps the public password grant when canonicalizing a fixed content frame link', async () => {
  vi.mocked(publicApi.get).mockResolvedValue(share)
  vi.mocked(publicApi.verify).mockResolvedValue({ ...share, accessKey: 'key' })
  const state = scope.run(usePublicShare)!
  await flushPromises()
  state.password.value = 'password'
  await state.verify()
  reactive(route).query = { revisionId: 'r1', pageId: 'page', frameId: 'frame' }
  await flushPromises()
  expect(state.resource.data.value.content?.share.accessKey).toBe('key')
  expect(publicApi.get).toHaveBeenCalledTimes(1)
})

it('keeps granted menus only while their content module is installed on both sides', async () => {
  const root = {
    id: 'group',
    code: 'group',
    name: 'Group',
    children: [
      { id: 'list', code: 'prototype-hub/Project', name: 'Project' },
      { id: 'example', code: 'prototype-hub/Example', name: 'Example' },
    ],
  }
  const menu = [root]
  expect(
    (await installedProjectMenus(menu, async () => []))[0].children?.map((child) => child.id),
  ).toEqual(['list'])
  expect(
    await installedProjectMenus(menu, async () => [
      { value: 'example', available: true, labelKey: 'type' },
    ]),
  ).toEqual(menu)
  expect(root.children).toHaveLength(2)
})
