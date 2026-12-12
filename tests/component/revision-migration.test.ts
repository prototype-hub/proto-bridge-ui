import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref, shallowRef } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { message } from 'ant-design-vue'
import { projectTestPinia } from '../fixtures/project-session'
import { ownerProjectAccess } from '../fixtures/project-access'
import { hookHarness } from '../fixtures/hook-harness'
import { request } from '@/shared/api/client'
import { ApiError } from '@/shared/api/errors'
import { permissionKey } from '@/shared/auth/provider'
import { token } from '@/shared/auth/token'
import { useSession } from '@/app/stores/session'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import { protoPermissions as p } from '@/modules/protohub-manager-ui/routes/permissions'
import { versionsApi } from '@/modules/protohub-manager-ui/api'
import type { Project, RevisionMigration, Version } from '@/modules/protohub-manager-ui/types'
import { useRevisionMigration } from '@/modules/protohub-manager-ui/views/project/hooks/useRevisionMigration'
import ProjectDetail from '@/modules/protohub-manager-ui/views/project/detail/index.vue'
import RevisionMigrationDialog from '@/modules/protohub-manager-ui/views/project/components/RevisionMigrationDialog.vue'

vi.mock('@/shared/api/client', () => ({
  request: { get: vi.fn(), post: vi.fn(), put: vi.fn(), remove: vi.fn() },
}))
vi.mock('@/shared/api/public-client', () => ({ publicRequest: { get: vi.fn(), post: vi.fn() } }))
const wrappers: VueWrapper[] = []
const project: Project = {
  ...ownerProjectAccess,
  id: 'p1',
  name: 'Project',
  createdBy: 'u1',
  createdAt: 1,
  updatedAt: 1,
  role: 'admin',
}
const legacy: Version = {
  id: 'v1',
  projectId: 'p1',
  versionName: '<img src=x onerror=alert(1)> Legacy version',
  entryFile: 'index.html',
  status: 'ready',
  createdBy: 'u1',
  createdAt: 1,
  runtimeBaseUrl: null,
  previewUrl: null,
  currentRevisionId: null,
  revisionId: null,
  revisionCount: 0,
  migrationRequired: true,
}
const checked: RevisionMigration = {
  versionId: 'v1',
  migrationRequired: true,
  revisionId: 'random-check-id',
  manifestSha256: 'a'.repeat(64),
  fileCount: 1200,
  totalBytes: 1048576,
  sharesToBind: 2,
  receiptsToBind: 3,
  applied: false,
}
const completed = {
  ...checked,
  migrationRequired: false,
  applied: true,
  revisionId: 'different-apply-id',
}
const response = <T>(result: T) => ({ success: true, status: 200, result })
function deferred<T>() {
  let resolve!: (result: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
const calls = () =>
  vi.mocked(request.post).mock.calls.filter(([path]) => path.endsWith('/revision-migration'))
beforeEach(() => {
  vi.clearAllMocks()
  i18n.global.locale.value = 'zh'
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh })
  i18n.global.mergeLocaleMessage('en', { proto: protoLocales.en })
  vi.spyOn(message, 'success')
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.mocked(request.post).mockImplementation(async () => response(checked))
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  message.destroy()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function setup() {
  const selected = shallowRef<Project | undefined>(structuredClone(project))
  const grants = ref(new Set<string>(Object.values(p).flatMap((group) => Object.values(group))))
  const can = (value: string | string[]) =>
    (Array.isArray(value) ? value : [value]).some((item) => grants.value.has(item))
  const refresh = vi.fn(async () => {})
  const pinia = projectTestPinia()
  let state!: ReturnType<typeof useRevisionMigration>
  const wrapper = mount(
    hookHarness(() => {
      state = useRevisionMigration(selected, refresh)
    }),
    {
      global: { plugins: [pinia, i18n], provide: { [permissionKey]: { can } } },
    },
  )
  wrappers.push(wrapper)
  return { state, selected, grants, refresh, wrapper, session: useSession(pinia) }
}
it('uses the encoded existing endpoint, explicit read/apply body and a long timeout without retry machinery', async () => {
  const signal = new AbortController().signal
  await versionsApi.revisionMigration('id/with spaces', false, { signal, silent: true })
  expect(request.post).toHaveBeenLastCalledWith(
    '/prototype-hub/versions/id%2Fwith%20spaces/revision-migration',
    { apply: false },
    { signal, silent: true, timeout: 1800000 },
  )
})
it('checks on open, requires confirmation, prevents duplicate apply and refreshes after a completed response', async () => {
  const { state, refresh } = setup()
  state.open(legacy)
  expect(state.phase.value).toBe('checking')
  await flushPromises()
  expect(calls().map(([, body]) => body)).toEqual([{ apply: false }])
  expect(state.report.value).toEqual(checked)
  await state.submit()
  expect(calls()).toHaveLength(1)
  state.confirmed.value = true
  const pending = deferred<ReturnType<typeof response<RevisionMigration>>>()
  vi.mocked(request.post).mockReturnValueOnce(pending.promise)
  const submission = state.submit()
  await state.submit()
  expect(calls()).toHaveLength(2)
  expect(state.phase.value).toBe('applying')
  pending.resolve(response(completed))
  await submission
  expect(refresh).toHaveBeenCalledOnce()
  expect(message.success).toHaveBeenCalledOnce()
  expect(state.target.value).toBeUndefined()
})
it('refreshes an already migrated precheck without issuing apply', async () => {
  const { state, refresh } = setup()
  vi.mocked(request.post).mockResolvedValueOnce(response({ ...completed, applied: false }))
  state.open(legacy)
  await flushPromises()
  expect(calls().map(([, body]) => body)).toEqual([{ apply: false }])
  expect(refresh).toHaveBeenCalledOnce()
  expect(state.target.value).toBeUndefined()
})
it('recovers failed checks, and requires a fresh check and confirmation after an uncertain apply', async () => {
  const { state } = setup()
  vi.mocked(request.post).mockRejectedValueOnce(new ApiError('Storage unavailable', 409))
  state.open(legacy)
  await flushPromises()
  expect(state.error.value).toBe('Storage unavailable')
  expect(state.canApply.value).toBe(false)
  await state.check()
  state.confirmed.value = true
  vi.mocked(request.post).mockRejectedValueOnce(new ApiError('Request timed out', 0))
  await state.submit()
  expect(state.needsRecheck.value).toBe(true)
  expect(state.report.value).toBeUndefined()
  state.confirmed.value = true
  await state.submit()
  expect(calls().filter(([, body]) => (body as { apply: boolean }).apply)).toHaveLength(1)
  await state.check()
  expect(state.needsRecheck.value).toBe(false)
  expect(state.confirmed.value).toBe(false)
  expect(state.canApply.value).toBe(false)
})
it.each(['owner', 'editor', 'viewer'] as const)(
  'does not allow project %s to open or invoke migration',
  async (role) => {
    const { state, selected } = setup()
    selected.value = { ...project, role }
    state.open(legacy)
    await state.check()
    state.confirmed.value = true
    await state.submit()
    expect(state.allowed.value).toBe(false)
    expect(calls()).toHaveLength(0)
  },
)
it('requires both edit capability and version-save permission, and rejects modern or foreign versions', () => {
  const { state, selected, grants } = setup()
  state.open({ ...legacy, migrationRequired: false })
  state.open({ ...legacy, projectId: 'foreign' })
  selected.value = { ...project, capabilities: { ...project.capabilities, edit: false } }
  state.open(legacy)
  selected.value = structuredClone(project)
  grants.value.delete(p.version.save)
  state.open(legacy)
  expect(calls()).toHaveLength(0)
})
it.each([
  'project',
  'role',
  'capability',
  'permission',
  'account',
  'disabled',
  'credential',
  'close',
  'unmount',
])('discards a late apply result after %s changes', async (change) => {
  const { state, selected, grants, session, wrapper, refresh } = setup()
  state.open(legacy)
  await flushPromises()
  state.confirmed.value = true
  const pending = deferred<ReturnType<typeof response<RevisionMigration>>>()
  vi.mocked(request.post).mockReturnValueOnce(pending.promise)
  const submission = state.submit()
  const signal = calls().at(-1)![2]!.signal!
  if (change === 'project') selected.value = { ...project, id: 'p2' }
  if (change === 'role') selected.value = { ...project, role: 'owner' }
  if (change === 'capability')
    selected.value = { ...project, capabilities: { ...project.capabilities, edit: false } }
  if (change === 'permission') grants.value.delete(p.version.save)
  if (change === 'account') session.user = { ...session.user!, id: 'u2' }
  if (change === 'disabled') session.user = { ...session.user!, status: 0 }
  if (change === 'credential') token.set('replacement-credential')
  if (change === 'close') state.close()
  if (change === 'unmount') wrapper.unmount()
  pending.resolve(response(completed))
  await submission
  expect(state.target.value).toBeUndefined()
  expect(state.report.value).toBeUndefined()
  expect(state.confirmed.value).toBe(false)
  expect(signal.aborted).toBe(true)
  expect(refresh).not.toHaveBeenCalled()
  expect(message.success).not.toHaveBeenCalled()
})
it('does not replace another version’s precheck with a late response', async () => {
  const { state } = setup()
  const pending = deferred<ReturnType<typeof response<RevisionMigration>>>()
  vi.mocked(request.post).mockReturnValueOnce(pending.promise)
  state.open(legacy)
  vi.mocked(request.post).mockResolvedValueOnce(
    response({ ...checked, versionId: 'v2', fileCount: 8 }),
  )
  state.open({ ...legacy, id: 'v2' })
  await flushPromises()
  pending.resolve(response(checked))
  await flushPromises()
  expect(state.target.value?.id).toBe('v2')
  expect(state.report.value?.fileCount).toBe(8)
})
async function detailPage() {
  vi.mocked(request.get).mockImplementation(async (path) =>
    response(
      path.includes('/projects/')
        ? project
        : {
            projectId: 'p1',
            versions: { used: 1, limit: 5, remaining: 4, canCreate: true, overLimit: false },
          },
    ),
  )
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/projects/:id', component: ProjectDetail }],
  })
  await router.push('/projects/p1')
  const wrapper = mount(RouterView, {
    attachTo: document.body,
    global: {
      plugins: [projectTestPinia(), router, i18n],
      provide: { [permissionKey]: { can: () => true } },
      stubs: {
        UploadDialog: true,
        ShareDialog: true,
        ProjectMembersDialog: true,
        PrototypeListToolbar: true,
      },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}
it('returns focus to the same version’s migration button after canceling the dialog', async () => {
  vi.mocked(request.post).mockImplementation(async (path) =>
    response(
      path.endsWith('/revision-migration')
        ? checked
        : { data: [legacy], total: 1, pageIndex: 0, pageSize: 20 },
    ),
  )
  const wrapper = await detailPage()
  const trigger = wrapper.get<HTMLButtonElement>('[data-version-migration="v1"]')
  trigger.element.focus()
  await trigger.trigger('click')
  await flushPromises()
  const cancel = document.querySelector<HTMLButtonElement>(
    '.revision-migration-modal .ant-modal-footer button',
  )!
  cancel.focus()
  expect(document.activeElement).toBe(cancel)
  cancel.click()
  await flushPromises()
  expect(wrapper.findComponent(RevisionMigrationDialog).exists()).toBe(false)
  expect(document.activeElement).toBe(trigger.element)
  expect(calls().map(([, body]) => body)).toEqual([{ apply: false }])
})
it('shows only an administrator’s legacy entry and restores row actions after successful migration', async () => {
  let migrated = false
  const old = () =>
    migrated
      ? {
          ...legacy,
          migrationRequired: false,
          revisionId: 'r1',
          currentRevisionId: 'r1',
          revisionCount: 1,
        }
      : legacy
  vi.mocked(request.post).mockImplementation(async (path, input) => {
    if (path.endsWith('/revision-migration')) {
      if ((input as { apply: boolean }).apply) {
        migrated = true
        return response(completed)
      }
      return response(checked)
    }
    return response({ data: [old()], total: 1, pageIndex: 0, pageSize: 20 })
  })
  const wrapper = await detailPage()
  expect(wrapper.find('button[aria-label="预览"]').exists()).toBe(false)
  await wrapper.get('[data-version-migration="v1"]').trigger('click')
  await flushPromises()
  const dialog = wrapper.getComponent(RevisionMigrationDialog)
  expect(dialog.props('report')).toEqual(checked)
  expect(dialog.props('canApply')).toBe(false)
  expect(document.querySelector('.revision-migration-modal img')).toBeNull()
  dialog.vm.$emit('update:confirmed', true)
  await flushPromises()
  expect(dialog.props('canApply')).toBe(true)
  dialog.vm.$emit('submit')
  await flushPromises()
  expect(wrapper.find('[data-version-migration="v1"]').exists()).toBe(false)
  expect(wrapper.get('button[aria-label="预览"]').attributes('disabled')).toBeUndefined()
  expect(
    wrapper.get(`button[aria-label="${i18n.global.t('proto.update')}"]`).attributes('disabled'),
  ).toBeUndefined()
  expect(
    wrapper.get(`button[aria-label="${i18n.global.t('proto.share')}"]`).attributes('disabled'),
  ).toBeUndefined()
  expect(wrapper.text()).not.toContain(protoLocales.zh.revisionMigrationRequired)
  expect(wrapper.text()).not.toContain(protoLocales.zh.revisionMigrationAdminHint)
  expect(document.activeElement).toBe(wrapper.get('.version-list-heading h2').element)
})
