import { permissionKey } from '@/shared/auth/provider'
import { projectTestPinia } from '../fixtures/project-session'
import { ownerProjectAccess } from '../fixtures/project-access'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, toRef, type PropType } from 'vue'
import { request } from '@/shared/api/client'
import { ApiError } from '@/shared/api/errors'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import type { Project, UploadContext, Version } from '@/modules/protohub-manager-ui/types'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { useProjects } from '@/modules/protohub-manager-ui/views/project/hooks/useProjects'
import { useUpload } from '@/modules/protohub-manager-ui/views/project/hooks/useUpload'
import { createCreationIntent } from '@/modules/protohub-manager-ui/utils/creation-intent'

vi.mock('@/shared/api/client', () => ({
  request: { get: vi.fn(), post: vi.fn(), put: vi.fn(), remove: vi.fn() },
}))
vi.mock('@/shared/api/public-client', () => ({ publicRequest: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/app/modules/extensions', () => ({
  extensions: { projectTypes: [{ value: 'ui_design' }] },
  contentType: (value?: string) =>
    value === 'ui_design'
      ? {
          importFile: {
            validate: (file: File) => file.name.endsWith('.fig'),
            errorKey: 'proto.zipInvalid',
          },
        }
      : undefined,
}))
vi.mock('@/shared/utils/feedback', () => ({ saved: vi.fn(), deleted: vi.fn() }))
vi.mock('ant-design-vue', () => ({ message: { error: vi.fn(), success: vi.fn() } }))
const mounted: VueWrapper[] = []
const response = <T>(result: T) => ({ success: true, status: 200, result })
function creationKey(index: number) {
  const headers = vi.mocked(request.post).mock.calls[index]?.[2]?.headers as
    | Record<string, string>
    | undefined
  expect(headers?.['Idempotency-Key']).toEqual(expect.any(String))
  return headers!['Idempotency-Key']
}
async function renderProjects(can: (key: string) => boolean = () => true, type?: string) {
  let state!: ReturnType<typeof useProjects>
  mounted.push(
    mount(
      defineComponent({
        setup() {
          state = useProjects(undefined, undefined, ref(type))
          return () => h('div')
        },
      }),
      {
        global: {
          plugins: [projectTestPinia()],
          provide: { [permissionKey]: { can } },
        },
      },
    ),
  )
  await flushPromises()
  return state
}
async function renderUpload(version?: Version, projectType?: string) {
  const open = ref(false)
  const context = ref<UploadContext>({ projectId: 'p1', version, projectType })
  const done = vi.fn()
  let state!: ReturnType<typeof useUpload>
  mounted.push(
    mount(
      defineComponent({
        setup() {
          state = useUpload(open, context, done, () => {
            open.value = false
          })
          return () => h('div')
        },
      }),
    ),
  )
  open.value = true
  await nextTick()
  state.form.versionName = 'V2'
  state.choose(
    new File(
      [projectType === 'ui_design' ? 'fig' : 'zip'],
      projectType === 'ui_design' ? 'design.fig' : 'prototype.zip',
    ),
  )
  return { state, open, context, done }
}
beforeEach(() => {
  vi.spyOn(projectsApi, 'query').mockResolvedValue({
    data: [],
    total: 0,
    pageIndex: 0,
    pageSize: 20,
  })
  vi.mocked(request.get).mockReset().mockResolvedValue(response([]))
  vi.mocked(request.post).mockReset().mockRejectedValue(new ApiError('网络连接中断，请重试'))
  vi.mocked(request.put)
    .mockReset()
    .mockResolvedValue(response({ id: 'v1' }))
  i18n.global.locale.value = 'zh'
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh })
})
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('keeps readable design rows after losing writes and ignores other project grants', async () => {
  const grants = ref(
    new Set(['prototype-hub-design-project:query', 'prototype-hub-design-project:save']),
  )
  const project = { id: 'design', projectType: 'ui_design', ...ownerProjectAccess } as Project
  vi.mocked(projectsApi.query).mockResolvedValue({
    data: [project],
    total: 1,
    pageIndex: 0,
    pageSize: 20,
  })
  const state = await renderProjects((key) => grants.value.has(key), 'ui_design')
  state.edit(project)
  expect(state.open.value).toBe(true)
  grants.value.add('prototype-hub-project:query')
  expect(state.open.value).toBe(true)
  grants.value.delete('prototype-hub-design-project:save')
  expect(state.open.value).toBe(false)
  expect(state.resource.data.value).toEqual([project])
  expect(projectsApi.query).toHaveBeenCalledOnce()
  grants.value.delete('prototype-hub-design-project:query')
  expect(state.resource.data.value).toEqual([])
  expect(state.usage.data.value).toBeUndefined()
})

it('reuses a project creation key after a network failure, renews it for changed metadata or a new dialog', async () => {
  const state = await renderProjects()
  state.edit()
  await state.save({ name: ' Project ', description: ' Notes ' })
  const first = creationKey(0)
  expect(state.task.error.value).toBe('网络连接中断，请重试')
  expect(state.open.value).toBe(true)
  expect(request.post).toHaveBeenCalledTimes(1)
  await state.save({ name: 'Project', description: 'Notes' })
  expect(creationKey(1)).toBe(first)
  await state.save({ name: 'Changed', description: 'Notes' })
  const changed = creationKey(2)
  expect(changed).not.toBe(first)
  state.open.value = false
  state.edit()
  await state.save({ name: 'Changed', description: 'Notes' })
  expect(creationKey(3)).not.toBe(changed)
})

it('does not attach a creation key to editing an existing project', async () => {
  const state = await renderProjects()
  const editable = {
    id: 'p1',
    name: 'Existing',
    createdBy: 'admin',
    createdAt: 1,
    updatedAt: 1,
    ...ownerProjectAccess,
  }
  state.resource.data.value = [editable]
  state.edit(editable)
  await state.save({ name: 'Renamed' })
  expect(request.post).not.toHaveBeenCalled()
  expect(request.put).toHaveBeenCalledWith('/prototype-hub/projects/p1', {
    name: 'Renamed',
    description: undefined,
  })
})

it('keeps a confirmed project when its cover upload fails and retries without creating another project', async () => {
  const state = await renderProjects()
  const project: Project = {
    id: 'created-cover-project',
    projectType: 'prototype',
    name: 'Project',
    createdBy: 'u1',
    createdAt: 1,
    updatedAt: 1,
    ...ownerProjectAccess,
  }
  vi.spyOn(projectsApi, 'create').mockResolvedValue(project)
  vi.spyOn(projectsApi, 'update').mockResolvedValue(project)
  const cover = vi
    .spyOn(projectsApi, 'uploadCover')
    .mockRejectedValueOnce(new ApiError('Cover unavailable', 503))
    .mockResolvedValueOnce({
      ...project,
      cover: '/prototype-hub/projects/created-cover-project/cover/c1',
    })
  const coverFile = new File(['png'], 'cover.png', { type: 'image/png' })
  state.edit()
  await state.save({ name: 'Project', projectType: 'prototype', coverFile })
  expect(projectsApi.create).toHaveBeenCalledOnce()
  expect(projectsApi.create).toHaveBeenCalledWith(
    { name: 'Project', description: undefined, projectType: 'prototype' },
    expect.any(Object),
  )
  expect(state.open.value).toBe(true)
  expect(state.savedProject.value?.id).toBe(project.id)
  expect(state.task.error.value).toContain('项目已保存，封面未能保存')
  await state.save({ name: 'Project', projectType: 'prototype', coverFile })
  expect(projectsApi.create).toHaveBeenCalledOnce()
  expect(projectsApi.update).toHaveBeenCalledWith(project.id, {
    name: 'Project',
    description: undefined,
    projectType: 'prototype',
  })
  expect(cover).toHaveBeenLastCalledWith(project.id, coverFile)
  expect(state.open.value).toBe(false)
})

it('preserves an unknown upload and renews its key for changes after a confirmed rejection', async () => {
  const { state, open } = await renderUpload()
  await state.submit()
  const first = creationKey(0)
  expect(state.task.error.value).toBe('网络连接中断，请重试')
  expect(state.file.value?.name).toBe('prototype.zip')
  expect(request.post).toHaveBeenCalledTimes(1)
  await state.submit()
  expect(creationKey(1)).toBe(first)
  expect(state.outcomeUnknown.value).toBe(true)
  const originalFile = state.file.value
  state.choose(new File(['unconfirmed replacement'], 'prototype.zip'))
  state.cancel()
  expect(state.file.value).toBe(originalFile)
  expect(open.value).toBe(true)
  vi.mocked(request.post).mockRejectedValue(new ApiError('Upload rejected', 400))
  await state.submit()
  expect(creationKey(2)).toBe(first)
  expect(state.outcomeUnknown.value).toBe(false)
  state.form.description = 'Changed notes'
  await state.submit()
  const changed = creationKey(3)
  expect(changed).not.toBe(first)
  state.choose(new File(['different zip'], 'prototype.zip'))
  await state.submit()
  const replaced = creationKey(4)
  expect(replaced).not.toBe(changed)
  const previousFile = state.file.value!
  open.value = false
  await nextTick()
  open.value = true
  await nextTick()
  state.form.versionName = 'V2'
  state.form.description = 'Changed notes'
  state.choose(previousFile)
  await state.submit()
  expect(creationKey(5)).not.toBe(replaced)
})

it('starts a new key after a successful upload and invokes the usage refresh callback only on success', async () => {
  const { state, open, done } = await renderUpload()
  await state.submit()
  const first = creationKey(0)
  expect(done).not.toHaveBeenCalled()
  vi.mocked(request.post).mockResolvedValue(response({ id: 'v2' }))
  await state.submit()
  expect(creationKey(1)).toBe(first)
  expect(done).toHaveBeenCalledTimes(1)
  expect(open.value).toBe(false)
  open.value = true
  await nextTick()
  state.form.versionName = 'V2'
  state.choose(new File(['zip'], 'prototype.zip'))
  await state.submit()
  expect(creationKey(2)).not.toBe(first)
})

it('uploads a revision with the expected current identity and without a creation idempotency key', async () => {
  const version: Version = {
    currentRevisionId: 'r1',
    revisionId: 'r1',
    revisionCount: 1,
    migrationRequired: false,
    id: 'v1',
    projectId: 'p1',
    versionName: 'V1',
    entryFile: 'index.html',
    status: 'ready',
    createdBy: 'admin',
    createdAt: 1,
    runtimeBaseUrl: '/runtime',
    previewUrl: '/runtime/index.html',
  }
  const { state, done } = await renderUpload(version)
  await state.submit()
  expect(request.post).not.toHaveBeenCalled()
  expect(vi.mocked(request.put).mock.calls[0]?.[2]?.headers).toBeUndefined()
  expect((vi.mocked(request.put).mock.calls[0]?.[1] as FormData).get('expectedRevisionId')).toBe(
    'r1',
  )
  expect(done).toHaveBeenCalledOnce()
})

it('initializes the upload form from the new context when the parent changes context and open together', async () => {
  let state!: ReturnType<typeof useUpload>
  const version: Version = {
    currentRevisionId: 'r1',
    revisionId: 'r1',
    revisionCount: 1,
    migrationRequired: false,
    id: 'v2',
    projectId: 'p2',
    versionName: 'Another version',
    description: 'Another project',
    entryFile: 'index.html',
    status: 'ready',
    createdBy: 'admin',
    createdAt: 1,
    runtimeBaseUrl: '/runtime',
    previewUrl: '/runtime/index.html',
  }
  const wrapper = mount(
    defineComponent({
      props: {
        open: Boolean,
        context: { type: Object as PropType<UploadContext>, required: true },
      },
      setup(props) {
        state = useUpload(toRef(props, 'open'), toRef(props, 'context'), vi.fn(), vi.fn())
        return () => h('div')
      },
    }),
    { props: { open: false, context: { projectId: 'p1' } } },
  )
  mounted.push(wrapper)
  await wrapper.setProps({ open: true, context: { projectId: 'p2', version } })
  expect(state.form.versionName).toBe('Another version')
  expect(state.form.description).toBe('Another project')
})

it('creates a cryptographically random key on LAN HTTP browsers without randomUUID', () => {
  let sequence = 0
  const getRandomValues = vi.fn((array: Uint8Array) => {
    array.fill(++sequence)
    return array
  })
  vi.stubGlobal('crypto', { getRandomValues })
  const intent = createCreationIntent()
  const first = intent.key(['Project'])
  expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(intent.key(['Project'])).toBe(first)
  expect(getRandomValues).toHaveBeenCalledTimes(1)
  intent.reset()
  expect(intent.key(['Project'])).not.toBe(first)
})

it.each([undefined, 'ui_design'])(
  'surfaces concurrent revision conflicts for %s without retrying or treating them as an unknown upload result',
  async (projectType) => {
    const version: Version = {
      id: 'v1',
      projectId: 'p1',
      versionName: 'V1',
      entryFile: 'index.html',
      status: 'ready',
      createdBy: 'admin',
      createdAt: 1,
      runtimeBaseUrl: null,
      previewUrl: null,
      currentRevisionId: 'r1',
      revisionId: 'r1',
      revisionCount: 1,
      migrationRequired: false,
    }
    vi.mocked(request.put).mockRejectedValue(
      new ApiError('Conflict', 409, 'PROTOTYPE_HUB_VERSION_CONFLICT'),
    )
    const { state, done, open } = await renderUpload(version, projectType)
    await state.submit()
    expect(request.put).toHaveBeenCalledOnce()
    expect(state.task.error.value).toBe(protoLocales.zh.revisionConflict)
    expect(state.outcomeUnknown.value).toBe(false)
    expect(open.value).toBe(true)
    expect(done).not.toHaveBeenCalled()
  },
)

const designVersion: Version = {
  id: 'v1',
  projectId: 'p1',
  versionName: 'Design V1',
  entryFile: 'index.html',
  status: 'ready',
  createdBy: 'admin',
  createdAt: 1,
  runtimeBaseUrl: null,
  previewUrl: null,
  currentRevisionId: 'r1',
  revisionId: 'r1',
  revisionCount: 1,
  migrationRequired: false,
}
function replacementKey(index: number) {
  const headers = vi.mocked(request.put).mock.calls[index]?.[2]?.headers as
    | Record<string, string>
    | undefined
  expect(headers?.['Idempotency-Key']).toEqual(expect.any(String))
  return headers!['Idempotency-Key']
}
it('recovers a design replacement with its original key, file and expected revision after an unknown result', async () => {
  const { state, open, done } = await renderUpload(designVersion, 'ui_design')
  state.form.versionName = '  Design V2  '
  state.form.description = '  Notes  '
  const originalFile = state.file.value
  vi.mocked(request.put).mockRejectedValueOnce(new ApiError('Network interrupted'))
  await state.submit()
  const key = replacementKey(0)
  expect(state.outcomeUnknown.value).toBe(true)
  expect(done).not.toHaveBeenCalled()
  expect(request.put).toHaveBeenCalledOnce()
  state.choose(new File(['another design'], 'design.fig'))
  state.cancel()
  expect(open.value).toBe(true)
  expect(state.file.value).toBe(originalFile)
  vi.mocked(request.put).mockResolvedValueOnce(
    response({ ...designVersion, currentRevisionId: 'r2', revisionId: 'r2' }),
  )
  await state.submit()
  expect(replacementKey(1)).toBe(key)
  for (const [, data] of vi.mocked(request.put).mock.calls) {
    const form = data as FormData
    expect(form.get('expectedRevisionId')).toBe('r1')
    expect(form.get('file')).toBe(originalFile)
    expect(form.get('versionName')).toBe('Design V2')
    expect(form.get('description')).toBe('Notes')
  }
  expect(done).toHaveBeenCalledOnce()
  expect(open.value).toBe(false)
})
it('renews a rejected design replacement intent only when its normalized payload or scope changes', async () => {
  const { state, context, done } = await renderUpload(designVersion, 'ui_design')
  state.form.versionName = '  Design V2  '
  state.form.sourceTool = '  Figma  '
  state.form.sourceUrl = ' https://example.invalid/design/one '
  vi.mocked(request.put).mockRejectedValue(new ApiError('Rejected', 422))
  await state.submit()
  const key = replacementKey(0)
  expect(state.outcomeUnknown.value).toBe(false)
  state.form.versionName = 'Design V2'
  state.form.sourceTool = 'Figma'
  state.form.sourceUrl = 'https://example.invalid/design/one'
  await state.submit()
  expect(replacementKey(1)).toBe(key)
  state.form.sourceUrl = 'https://example.invalid/design/two'
  await state.submit()
  expect(replacementKey(2)).not.toBe(key)
  state.form.description = 'Changed notes'
  await state.submit()
  expect(replacementKey(3)).not.toBe(replacementKey(2))
  state.form.versionName = 'Design V3'
  await state.submit()
  expect(replacementKey(4)).not.toBe(replacementKey(3))
  state.choose(new File(['new bytes'], 'design.fig'))
  await state.submit()
  expect(replacementKey(5)).not.toBe(replacementKey(4))
  context.value = {
    projectId: 'p2',
    projectType: 'ui_design',
    version: { ...designVersion, id: 'v2', projectId: 'p2', currentRevisionId: 'r3' },
  }
  await nextTick()
  state.choose(new File(['new bytes'], 'design.fig'))
  await state.submit()
  expect(replacementKey(6)).not.toBe(replacementKey(5))
  expect((vi.mocked(request.put).mock.calls[6]?.[1] as FormData).get('expectedRevisionId')).toBe(
    'r3',
  )
  expect(done).not.toHaveBeenCalled()
})
