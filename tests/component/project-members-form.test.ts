import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { i18n } from '@/shared/i18n'
import { request } from '@/shared/api/client'
import { permissionKey } from '@/shared/auth/provider'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import ProjectMembersDialog from '@/modules/protohub-manager-ui/views/project/components/ProjectMembersDialog.vue'
import type { Project } from '@/modules/protohub-manager-ui/types'
import type { MemberCandidate, ProjectMember } from '@/modules/protohub-manager-ui/types'
import { useProjectMembers } from '@/modules/protohub-manager-ui/views/project/hooks/useProjectMembers'
import { useSession } from '@/app/stores/session'
import { token } from '@/shared/auth/token'
import { ApiError } from '@/shared/api/errors'
import { protoPermissions as p } from '@/modules/protohub-manager-ui/routes/permissions'
import { ownerProjectAccess } from '../fixtures/project-access'
import { projectTestPinia } from '../fixtures/project-session'
import { hookHarness } from '../fixtures/hook-harness'

vi.mock('@/shared/api/client', () => ({
  request: { get: vi.fn(), post: vi.fn(), put: vi.fn(), remove: vi.fn() },
}))
vi.mock('@/shared/api/public-client', () => ({ publicRequest: { get: vi.fn(), post: vi.fn() } }))
const response = <T>(result: T) => ({ success: true, status: 200, result })
const wrappers: VueWrapper[] = []
const project: Project = {
  ...ownerProjectAccess,
  id: 'p1',
  name: 'Project',
  createdBy: 'u1',
  createdAt: 1,
  updatedAt: 1,
}
const people: MemberCandidate[] = [
  { userId: 'u2', name: 'Viewer', username: 'viewer' },
  { userId: 'u3', name: 'Editor', username: 'editor' },
  { userId: 'u4', name: 'Fourth', username: 'fourth' },
]
let remoteCandidates: MemberCandidate[]
let serverMembers: ProjectMember[]
beforeEach(() => {
  vi.clearAllMocks()
  i18n.global.locale.value = 'zh'
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh })
  i18n.global.mergeLocaleMessage('en', { proto: protoLocales.en })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  remoteCandidates = structuredClone(people)
  serverMembers = []
  vi.mocked(request.get).mockImplementation(async (path) =>
    response(path.endsWith('/member-candidates') ? remoteCandidates : serverMembers),
  )
  vi.mocked(request.put).mockImplementation(async (path, input) => {
    const userId = path.split('/').at(-1)!
    const person = people.find((user) => user.userId === userId)!
    serverMembers = [
      ...serverMembers.filter((user) => user.userId !== userId),
      { ...person, role: (input as { role: 'editor' | 'viewer' }).role },
    ]
    return response(true)
  })
  vi.mocked(request.post).mockResolvedValue(response(true))
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
})
async function render(selected = project) {
  const wrapper = mount(ProjectMembersDialog, {
    attachTo: document.body,
    props: { open: true, project: selected },
    global: {
      plugins: [projectTestPinia(), i18n],
      provide: { [permissionKey]: { can: () => true } },
      stubs: { DataTable: true },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}
function setup() {
  const selected = ref<Project | undefined>(structuredClone(project))
  const open = ref(true)
  const permitted = ref(true)
  const changed = vi.fn()
  const pinia = projectTestPinia()
  let state!: ReturnType<typeof useProjectMembers>
  const wrapper = mount(
    hookHarness(() => {
      state = useProjectMembers(selected, open, changed)
    }),
    {
      global: {
        plugins: [pinia, i18n],
        provide: {
          [permissionKey]: {
            can: (permission: string | string[]) =>
              permission !== p.project.save || permitted.value,
          },
        },
      },
    },
  )
  wrappers.push(wrapper)
  return { state, selected, open, permitted, changed, wrapper, session: useSession(pinia) }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
async function choose(name: string) {
  const selector = document.querySelector('.member-form .ant-select-selector')!
  selector.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  await flushPromises()
  const option = Array.from(document.querySelectorAll<HTMLElement>('.ant-select-item-option')).find(
    (value) => value.title === name,
  )!
  expect(option).toBeDefined()
  option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  option.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  await flushPromises()
}
it('validates a real selected member and submits through the real Ant Design form', async () => {
  await render()
  await choose('Viewer (viewer)')
  expect(document.querySelector('.member-form .ant-select-selection-item')?.textContent).toContain(
    'Viewer',
  )
  expect(document.querySelector('.member-form .ant-form-item-explain-error')).toBeNull()
  document
    .querySelector<HTMLFormElement>('.member-form')!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
  expect(request.put).toHaveBeenCalledWith(
    '/prototype-hub/projects/p1/members/u2',
    { role: 'viewer' },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
})
it('keeps required validation and clears it after real control selection', async () => {
  await render()
  const form = document.querySelector<HTMLFormElement>('.member-form')!
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
  expect(document.querySelector('.ant-form-item-explain-error')?.textContent).toContain(
    '请选择至少一个用户',
  )
  expect(request.put).not.toHaveBeenCalled()
  await choose('Viewer (viewer)')
  await expect
    .poll(() => document.querySelector('.member-form .ant-form-item-has-error'))
    .toBeNull()
  await expect.poll(() => document.querySelector('.ant-form-item-explain-error')).toBeNull()
})
it('selects several real users and keeps their names after remote search replaces all options', async () => {
  await render()
  await choose('Viewer (viewer)')
  await choose('Editor (editor)')
  remoteCandidates = []
  const search = document.querySelector<HTMLInputElement>('.member-form input[role=combobox]')!
  search.value = 'another person'
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await vi.waitFor(() =>
    expect(request.get).toHaveBeenCalledWith(
      '/prototype-hub/projects/p1/member-candidates',
      { keyword: 'another person' },
      expect.any(Object),
    ),
  )
  await flushPromises()
  const labels = Array.from(
    document.querySelectorAll('.member-form .ant-select-selection-item'),
  ).map((item) => item.textContent)
  expect(labels).toEqual(
    expect.arrayContaining([
      expect.stringContaining('Viewer (viewer)'),
      expect.stringContaining('Editor (editor)'),
    ]),
  )
  document
    .querySelector('.member-form')!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
  expect(vi.mocked(request.put).mock.calls.map(([path]) => path)).toEqual([
    '/prototype-hub/projects/p1/members/u2',
    '/prototype-hub/projects/p1/members/u3',
  ])
})
it('saves one shared role serially and ignores duplicate submissions while a user is pending', async () => {
  const { state, changed } = setup()
  await flushPromises()
  state.form.userIds = ['u2', 'u3', 'u4']
  state.form.role = 'editor'
  const pending = deferred<ReturnType<typeof response<boolean>>>()
  vi.mocked(request.put).mockReturnValueOnce(pending.promise)
  const saving = state.saveSelected()
  await state.saveSelected()
  expect(request.put).toHaveBeenCalledTimes(1)
  pending.resolve(response(true))
  await saving
  expect(vi.mocked(request.put).mock.calls.map(([path, input]) => [path, input])).toEqual([
    ['/prototype-hub/projects/p1/members/u2', { role: 'editor' }],
    ['/prototype-hub/projects/p1/members/u3', { role: 'editor' }],
    ['/prototype-hub/projects/p1/members/u4', { role: 'editor' }],
  ])
  expect(state.form.userIds).toEqual([])
  expect(state.busy.value).toBe(false)
  expect(changed).toHaveBeenCalledOnce()
})
it('stops on partial failure, reloads confirmed members, preserves remaining choices across same-project refresh and retries only those', async () => {
  const { state, selected, changed } = setup()
  await flushPromises()
  const original = vi.mocked(request.put).getMockImplementation()!
  vi.mocked(request.put).mockImplementation(async (path, ...args) => {
    if (path.endsWith('/u3')) throw new ApiError('Interrupted', 0)
    return original(path, ...args)
  })
  state.form.userIds = ['u2', 'u3', 'u4']
  await state.saveSelected()
  expect(request.put).toHaveBeenCalledTimes(2)
  expect(state.members.value.map((member) => member.userId)).toEqual(['u2'])
  expect(state.form.userIds).toEqual(['u3', 'u4'])
  expect(state.error.value).toContain('已确认保存 1 位，剩余 2 位')
  selected.value = structuredClone(project)
  await flushPromises()
  expect(state.form.userIds).toEqual(['u3', 'u4'])
  expect(changed).toHaveBeenCalledOnce()
  vi.mocked(request.put).mockImplementation(original)
  await state.saveSelected()
  expect(vi.mocked(request.put).mock.calls.map(([path]) => path.split('/').at(-1))).toEqual([
    'u2',
    'u3',
    'u3',
    'u4',
  ])
  expect(state.form.userIds).toEqual([])
  expect(state.members.value.map((member) => member.userId)).toEqual(['u2', 'u3', 'u4'])
})
it('keeps the refreshed member table visible beside a partial binding error', async () => {
  const original = vi.mocked(request.put).getMockImplementation()!
  vi.mocked(request.put).mockImplementation(async (path, ...args) => {
    if (path.endsWith('/u3')) throw new ApiError('Interrupted', 0)
    return original(path, ...args)
  })
  const wrapper = await render()
  await choose('Viewer (viewer)')
  await choose('Editor (editor)')
  document
    .querySelector('.member-form')!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
  expect(wrapper.getComponent({ name: 'DataTable' }).props('rows')).toEqual([
    expect.objectContaining({ userId: 'u2' }),
  ])
  expect(document.querySelector('.ant-alert-error')?.textContent).toContain('剩余 1 位')
  expect(document.querySelector('.member-form .ant-select-selection-item')?.textContent).toContain(
    'Editor (editor)',
  )
})
it.each(['close', 'project', 'permission', 'capability', 'account', 'credential', 'unmount'])(
  'stops the remaining users and ignores a late response after %s changes',
  async (change) => {
    const { state, selected, open, permitted, changed, wrapper, session } = setup()
    await flushPromises()
    state.form.userIds = ['u2', 'u3', 'u4']
    const pending = deferred<ReturnType<typeof response<boolean>>>()
    vi.mocked(request.put).mockReturnValueOnce(pending.promise)
    const saving = state.saveSelected()
    const signal = vi.mocked(request.put).mock.calls[0][2]!.signal!
    if (change === 'close') open.value = false
    if (change === 'project') selected.value = { ...project, id: 'p2' }
    if (change === 'permission') permitted.value = false
    if (change === 'capability')
      selected.value = {
        ...project,
        capabilities: { ...project.capabilities, manageMembers: false },
      }
    if (change === 'account') session.user = { ...session.user!, id: 'u2' }
    if (change === 'credential') token.set('replacement')
    if (change === 'unmount') wrapper.unmount()
    pending.resolve(response(true))
    await saving
    expect(request.put).toHaveBeenCalledTimes(1)
    expect(signal.aborted).toBe(true)
    expect(state.form.userIds).toEqual([])
    expect(changed).not.toHaveBeenCalled()
  },
)
it('clears scope on a denied user and never processes later users', async () => {
  const { state, changed } = setup()
  await flushPromises()
  state.form.userIds = ['u2', 'u3']
  vi.mocked(request.put).mockRejectedValueOnce(new ApiError('Denied', 403))
  await state.saveSelected()
  expect(request.put).toHaveBeenCalledOnce()
  expect(state.form.userIds).toEqual([])
  expect(state.candidates.value).toEqual([])
  expect(state.members.value).toEqual([])
  expect(state.error.value).toBe('Denied')
  expect(changed).toHaveBeenCalledOnce()
})
it('keeps the owner-claim flow as a real validated single selection', async () => {
  await render({ ...project, role: 'admin', ownerId: null, claimRequired: true })
  expect(document.querySelector('.member-form .ant-select-multiple')).toBeNull()
  await choose('Viewer (viewer)')
  expect(document.querySelector('.ant-form-item-explain-error')).toBeNull()
  document
    .querySelector('.member-form')!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
  expect(request.post).toHaveBeenCalledWith(
    '/prototype-hub/projects/p1/claim',
    { userId: 'u2' },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(request.put).not.toHaveBeenCalled()
})
