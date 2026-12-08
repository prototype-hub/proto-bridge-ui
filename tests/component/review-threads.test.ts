import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { h, ref, shallowRef } from 'vue'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import {
  useReviewThreads,
  type ReviewThreadScope,
} from '@/modules/protohub-manager-ui/hooks/useReviewThreads'
import ReviewThreadsDrawer from '@/modules/protohub-manager-ui/components/ReviewThreadsDrawer.vue'
import {
  publicReviewThreadsApi,
  reviewThreadsApi,
} from '@/modules/protohub-manager-ui/api/review-thread'
import type {
  ReviewThread,
  ReviewContext,
  ReviewMessage,
  Project,
  ReviewAnchor,
  ReviewElementTarget,
} from '@/modules/protohub-manager-ui/types'
import { protoPermissions as p } from '@/modules/protohub-manager-ui/routes/permissions'
import { permissionKey } from '@/shared/auth/provider'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import { ApiError } from '@/shared/api/errors'
import ProQuery from '@/shared/components/ProQuery.vue'
import QueryValue from '@/shared/components/QueryValue.vue'
import { Select } from 'ant-design-vue'
import { i18n } from '@/shared/i18n'
import { hookHarness } from '../fixtures/hook-harness'
import { ownerProjectAccess } from '../fixtures/project-access'
vi.mock('@/modules/protohub-manager-ui/api/review-thread', () => ({
  publicReviewThreadsApi: {
    detail: vi.fn(),
    query: vi.fn(),
    create: vi.fn(),
    createImage: vi.fn(),
    messages: vi.fn(),
    reply: vi.fn(),
    replyImage: vi.fn(),
    image: vi.fn(),
    status: vi.fn(),
  },
  reviewThreadsApi: {
    assignment: vi.fn(),
    assignees: vi.fn(),
    assign: vi.fn(),
    detail: vi.fn(),
    query: vi.fn(),
    messages: vi.fn(),
    reply: vi.fn(),
    replyImage: vi.fn(),
    image: vi.fn(),
    status: vi.fn(),
  },
}))
const page = { revisionId: 'r1', pageId: 'page', name: 'Page', path: 'index.html' }
const publicScope = (): ReviewThreadScope => ({
  kind: 'public',
  page: { ...page },
  share: {
    token: 'open',
    revisionId: 'r1',
    revisionMode: 'fixed',
    accessKey: 'grant',
    projectName: 'Project',
    versionName: 'Version',
    passwordRequired: false,
    reviewEnabled: true,
  },
  pendingInvitation: false,
})
const project: Project = {
  id: 'p1',
  name: 'Project',
  createdBy: 'owner',
  createdAt: 1,
  updatedAt: 1,
  ...ownerProjectAccess,
}
const memberScope = (): ReviewThreadScope => ({
  kind: 'member',
  page: { ...page },
  versionId: 'v1',
  project: structuredClone(project),
  actorId: 'member',
})
const context = (): ReviewContext => ({
  revisionId: 'r1',
  enabled: true,
  allowComment: true,
  allowUnverified: true,
  mailAvailable: true,
  csrfToken: 'csrf',
  session: {
    guestId: 'g1',
    displayName: 'Visitor',
    company: null,
    maskedEmail: 'v***@example.invalid',
    verificationLevel: 'email',
    expiresAt: Date.now() + 3600000,
  },
})
const thread = (): ReviewThread => ({
  id: 't1',
  revisionId: 'r1',
  pageId: 'page',
  pageName: 'Page',
  pagePath: 'index.html',
  summary: 'First text',
  authorName: 'Visitor',
  authorCompany: null,
  verificationLevel: 'email',
  state: 'open',
  configVersion: 2,
  createdAt: 1,
  updatedAt: 2,
})
const message = (): ReviewMessage => ({
  id: 'm1',
  threadId: 't1',
  text: 'First text',
  authorType: 'guest',
  authorName: 'Visitor',
  authorCompany: null,
  verificationLevel: 'email',
  visibility: 'public',
  createdAt: 1,
  image: null,
})

it('keeps optional thread tools in the trusted detail and leaves their recovery available while navigation is blocked', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  const wrapper = mount(ReviewThreadsDrawer, {
    props: { open: true, page, state, externalBlocked: true },
    slots: {
      'thread-tools': ({ thread, disabled }: { thread: ReviewThread; disabled: boolean }) =>
        h('button', { 'data-tool': thread.id, disabled }, 'Example tool'),
    },
    global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
  })
  wrappers.push(wrapper)
  expect(wrapper.get('[data-tool="t1"]').attributes('disabled')).toBeUndefined()
  expect(wrapper.get('.feedback-footer button').attributes('disabled')).toBeDefined()
  await wrapper.setProps({ externalBlocked: false })
  expect(wrapper.get('.feedback-footer button').attributes('disabled')).toBeUndefined()
  expect(wrapper.find('iframe [data-tool]').exists()).toBe(false)
})
const pager = <T>(data: T[], total = data.length) => ({ data, total, pageIndex: 0, pageSize: 20 })
const wrappers: VueWrapper[] = []
const OriginalURL = URL
const file = (type = 'image/png', bytes = 'png') => new File([bytes], 'private-name.png', { type })
function setup(
  value: ReviewThreadScope | null = publicScope(),
  active = true,
  requested?: string | null,
) {
  const target = ref<ReviewThreadScope | undefined>(value ?? undefined),
    open = ref(active),
    identity = shallowRef<ReviewContext | undefined>(context()),
    grants = ref([p.version.query, p.version.save] as string[]),
    threadId = ref(requested)
  let state!: ReturnType<typeof useReviewThreads>
  const wrapper = mount(
    hookHarness(() => {
      state = useReviewThreads(
        target,
        open,
        identity,
        requested === undefined
          ? undefined
          : {
              threadId,
              select: (thread) => {
                threadId.value = thread?.id
              },
            },
      )
    }),
    {
      global: {
        provide: { [permissionKey]: { can: (key: string) => grants.value.includes(key) } },
      },
    },
  )
  wrappers.push(wrapper)
  return { state, target, open, identity, grants, threadId, wrapper }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
beforeEach(() => {
  vi.clearAllMocks()
  let sequence = 0
  vi.stubGlobal(
    'URL',
    class extends OriginalURL {
      static createObjectURL = vi.fn(() => `blob:test-${++sequence}`)
      static revokeObjectURL = vi.fn()
    },
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  for (const api of [publicReviewThreadsApi, reviewThreadsApi]) {
    vi.mocked(api.detail)
      .mockReset()
      .mockImplementation(async () => thread())
    vi.mocked(api.query)
      .mockReset()
      .mockImplementation(async () => pager([thread()]))
    vi.mocked(api.messages)
      .mockReset()
      .mockImplementation(async () => pager([message()]))
    vi.mocked(api.reply).mockReset().mockResolvedValue(message())
    vi.mocked(api.replyImage).mockReset().mockResolvedValue(message())
    vi.mocked(api.image)
      .mockReset()
      .mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    vi.mocked(api.status).mockReset().mockResolvedValue(thread())
  }
  vi.mocked(publicReviewThreadsApi.create).mockReset().mockResolvedValue(thread())
  vi.mocked(publicReviewThreadsApi.createImage).mockReset().mockResolvedValue(thread())
  vi.mocked(reviewThreadsApi.assignment)
    .mockReset()
    .mockImplementation(async (_version, id) => ({
      threadId: id,
      assignmentVersion: 0,
      updatedAt: null,
      assignee: null,
    }))
  vi.mocked(reviewThreadsApi.assignees).mockReset().mockResolvedValue(pager([]))
  vi.mocked(reviewThreadsApi.assign).mockReset()
  i18n.global.locale.value = 'zh'
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh })
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
})
it('requires valid visitor identity, effective opt-in and an explicitly completed or abandoned invitation', async () => {
  const { state, target, identity } = setup(null)
  await flushPromises()
  expect(publicReviewThreadsApi.query).not.toHaveBeenCalled()
  target.value = publicScope()
  identity.value = { ...context(), session: null }
  await flushPromises()
  expect(state.authenticationRequired.value).toBe(true)
  state.text.value = 'Draft'
  await state.send()
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
  identity.value = { ...context(), allowComment: undefined }
  await flushPromises()
  expect(state.readable.value).toBe(false)
  expect(state.text.value).toBe('')
  target.value = { ...publicScope(), pendingInvitation: true } as ReviewThreadScope
  identity.value = context()
  await flushPromises()
  expect(state.readable.value).toBe(false)
  target.value = publicScope()
  await flushPromises()
  expect(state.readable.value).toBe(true)
})
it('intersects PM project EDIT and ordinary query/save, never creates a PM top-level thread', async () => {
  const { state, target, grants } = setup(memberScope())
  await flushPromises()
  state.text.value = 'No top-level'
  state.selectImage(file())
  expect(state.imageFile.value).toBeUndefined()
  await state.send()
  expect(reviewThreadsApi.reply).not.toHaveBeenCalled()
  expect(publicReviewThreadsApi.createImage).not.toHaveBeenCalled()
  state.choose(state.threads.value[0])
  await flushPromises()
  state.text.value = 'Internal'
  state.visibility.value = 'internal'
  grants.value = [p.version.query]
  await state.send()
  expect(reviewThreadsApi.reply).not.toHaveBeenCalled()
  grants.value = [p.version.query, p.version.save]
  await flushPromises()
  await state.send()
  expect(reviewThreadsApi.reply).toHaveBeenCalledWith(
    'v1',
    't1',
    expect.objectContaining({ visibility: 'internal', text: 'Internal' }),
    expect.anything(),
  )
  target.value = {
    ...memberScope(),
    project: { ...project, capabilities: { ...project.capabilities, edit: false } },
  } as ReviewThreadScope
  await flushPromises()
  expect(state.readable.value).toBe(false)
  expect(state.text.value).toBe('')
})
it('preserves same-target draft through expiry, identity drawer handoff and CSRF rotation, but never submits on return', async () => {
  const { state, identity, open } = setup()
  await flushPromises()
  state.text.value = 'Keep me'
  identity.value = undefined
  await flushPromises()
  expect(state.text.value).toBe('Keep me')
  expect(state.authenticationRequired.value).toBe(true)
  open.value = false
  open.value = true
  identity.value = { ...context(), csrfToken: 'new-csrf' }
  await flushPromises()
  expect(state.text.value).toBe('Keep me')
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
  await state.send()
  expect(publicReviewThreadsApi.create).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ text: 'Keep me' }),
    'new-csrf',
    expect.any(AbortSignal),
  )
  expect(state.text.value).toBe('')
})
it.each(['share', 'grant', 'revision', 'page', 'identity'] as const)(
  'clears draft and request receipt on changed %s target',
  async (action) => {
    const { state, target, identity } = setup()
    await flushPromises()
    state.text.value = 'Private draft'
    const value = publicScope() as Extract<ReviewThreadScope, { kind: 'public' }>
    if (action === 'share') value.share.token = 'other'
    if (action === 'grant') value.share.accessKey = 'rotated'
    if (action === 'revision') {
      value.page.revisionId = 'r2'
      value.share.revisionId = 'r2'
    }
    if (action === 'page') value.page.pageId = 'other'
    if (action === 'identity')
      identity.value = { ...context(), session: { ...context().session!, guestId: 'other' } }
    else target.value = value
    await flushPromises()
    expect(state.text.value).toBe('')
  },
)
it('reuses the exact request key on an ambiguous manual retry, and changes it only when semantic text changes', async () => {
  const { state } = setup()
  await flushPromises()
  state.text.value = 'Retry text'
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValue(new ApiError('network', 0))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1]
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  expect(state.text.value).toBe('Retry text')
  await state.load()
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[1]![1]).toEqual(first)
  state.text.value = 'Changed'
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[2]![1].clientRequestId).not.toBe(
    first.clientRequestId,
  )
})
it('uses the original CAS/key after an unknown status result even if explicit refresh sees the new version', async () => {
  const { state } = setup(memberScope())
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  vi.mocked(reviewThreadsApi.status).mockRejectedValue(new ApiError('network', 0))
  await state.status('resolved')
  const first = vi.mocked(reviewThreadsApi.status).mock.calls[0]![2]
  vi.mocked(reviewThreadsApi.query).mockResolvedValue(
    pager([{ ...thread(), configVersion: 3, state: 'resolved' }]),
  )
  await state.load()
  await state.status('resolved')
  expect(vi.mocked(reviewThreadsApi.status).mock.calls[1]![2]).toEqual(first)
})
it('refreshes a CAS conflict without a write retry and keeps the reply draft', async () => {
  const { state } = setup(memberScope())
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  state.text.value = 'Keep after conflict'
  vi.mocked(reviewThreadsApi.status).mockRejectedValueOnce(new ApiError('conflict', 409))
  await state.status('resolved')
  expect(reviewThreadsApi.status).toHaveBeenCalledOnce()
  expect(state.notice.value).toBe(protoLocales.zh.feedbackConflict)
  expect(state.text.value).toBe('Keep after conflict')
})
it('retains the draft for SESSION_REQUIRED but clears it for invalid share/page or comments disabled', async () => {
  const { state, identity } = setup()
  await flushPromises()
  state.text.value = 'Session draft'
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValueOnce(
    new ApiError('hidden', 403, 'PROTOTYPE_HUB_REVIEW_SESSION_REQUIRED'),
  )
  await state.send()
  expect(state.text.value).toBe('Session draft')
  expect(state.authenticationRequired.value).toBe(true)
  identity.value = { ...context(), csrfToken: 'reload' }
  await flushPromises()
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValueOnce(
    new ApiError('hidden', 404, 'PROTOTYPE_HUB_REVIEW_PAGE_INVALID'),
  )
  await state.send()
  expect(state.text.value).toBe('')
})
it('cannot resolve a visitor thread or render contradictory internal data in public', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  await state.status('resolved')
  expect(publicReviewThreadsApi.status).not.toHaveBeenCalled()
  vi.mocked(publicReviewThreadsApi.messages).mockResolvedValueOnce(
    pager([{ ...message(), visibility: 'internal', text: 'Secret note' }]),
  )
  await state.load()
  expect(state.messages.value).toEqual([])
  expect(state.text.value).toBe('')
  expect(state.error.value).toBe(protoLocales.zh.feedbackUnavailable)
})
it('uses separate bounded server pages and ignores late page/write results after target change', async () => {
  const { state, target } = setup()
  await flushPromises()
  const pending = deferred<ReturnType<typeof pager<ReviewThread>>>()
  vi.mocked(publicReviewThreadsApi.query).mockReturnValueOnce(pending.promise)
  const loading = state.load()
  const signal = vi.mocked(publicReviewThreadsApi.query).mock.calls.at(-1)![3]!
  target.value = undefined
  expect(signal.aborted).toBe(true)
  pending.resolve(pager([thread()], 99))
  await loading
  expect(state.threads.value).toEqual([])
  target.value = publicScope()
  await flushPromises()
  state.text.value = 'Late body'
  const result = deferred<ReviewThread>()
  vi.mocked(publicReviewThreadsApi.create).mockReturnValueOnce(result.promise)
  const writing = state.send()
  target.value = undefined
  result.resolve(thread())
  await writing
  expect(state.text.value).toBe('')
  expect(state.selected.value).toBeUndefined()
})
it('renders plain text safely, shows internal labels only in PM data, and exposes right-aligned server pagers', async () => {
  const { state } = setup(memberScope())
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  state.messages.value = [
    {
      ...message(),
      text: '<script>alert(1)</script>',
      visibility: 'internal',
      authorType: 'member',
      verificationLevel: null,
    },
  ]
  state.messagesTotal.value = 42
  state.total.value = 41
  const wrapper = mount(ReviewThreadsDrawer, {
    props: { open: true, page, state },
    global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
  })
  wrappers.push(wrapper)
  expect(wrapper.find('script').exists()).toBe(false)
  expect(wrapper.text()).toContain('<script>alert(1)</script>')
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackInternal)
  expect(wrapper.findAll('.feedback-pagination')).toHaveLength(1)
  await wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.feedbackBackToList)!
    .trigger('click')
  expect(wrapper.findAll('.feedback-pagination')).toHaveLength(1)
  expect(wrapper.find('.feedback-threads').exists()).toBe(true)
})

it('sends bounded independent thread/message page indices and status filters to the server', async () => {
  const { state } = setup()
  await flushPromises()
  state.page(10002)
  await flushPromises()
  expect(publicReviewThreadsApi.query).toHaveBeenLastCalledWith(
    expect.anything(),
    { revisionId: 'r1', pageId: 'page', pageIndex: 10000, pageSize: 20 },
    'csrf',
    expect.any(AbortSignal),
  )
  state.changeFilter('resolved')
  await flushPromises()
  expect(publicReviewThreadsApi.query).toHaveBeenLastCalledWith(
    expect.anything(),
    { revisionId: 'r1', pageId: 'page', pageIndex: 0, pageSize: 20, state: 'resolved' },
    'csrf',
    expect.any(AbortSignal),
  )
  state.choose(state.threads.value[0])
  await flushPromises()
  state.messagePage(3)
  await flushPromises()
  expect(publicReviewThreadsApi.messages).toHaveBeenLastCalledWith(
    expect.anything(),
    't1',
    { revisionId: 'r1', pageId: 'page', pageIndex: 2, pageSize: 20 },
    'csrf',
    expect.any(AbortSignal),
  )
})
it('checks real expiry again at the write boundary even without a view tick', async () => {
  const { state, identity } = setup()
  await flushPromises()
  state.text.value = 'Expired draft'
  vi.spyOn(Date, 'now').mockReturnValue(identity.value!.session!.expiresAt + 1)
  await state.send()
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
  expect(state.text.value).toBe('Expired draft')
  vi.restoreAllMocks()
})
it.each(['', '  \n\t ', '\u2003', 'x'.repeat(4001)])(
  'rejects blank or oversized text without sending (%s)',
  async (input) => {
    const { state } = setup()
    await flushPromises()
    state.text.value = input
    await state.send()
    expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
    expect(state.notice.value).toBe(protoLocales.zh.feedbackTextRequired)
  },
)

it('explains a disabled policy without sending the visitor into an unnecessary identity flow', async () => {
  const { state, identity } = setup()
  identity.value = { ...context(), session: null, allowComment: false }
  await flushPromises()
  const wrapper = mount(ReviewThreadsDrawer, {
    props: { open: true, page, state },
    global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
  })
  wrappers.push(wrapper)
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackDisabled)
  expect(
    wrapper.findAll('button').some((button) => button.text() === protoLocales.zh.reviewIdentity),
  ).toBe(false)
})

async function filterResolved(wrapper: VueWrapper) {
  const query = wrapper.findComponent(ProQuery)
  query.findComponent(QueryValue).findComponent(Select).vm.$emit('update:value', 'resolved')
  await flushPromises()
  await query.get('button.ant-btn-primary').trigger('click')
}
function feedbackDrawer(state: ReturnType<typeof useReviewThreads>, realDrawer = false) {
  const wrapper = mount(ReviewThreadsDrawer, {
    attachTo: document.body,
    props: { open: true, page, state },
    global: {
      plugins: [i18n],
      stubs: {
        QueryHistory: true,
        ...(realDrawer
          ? {}
          : { ADrawer: { name: 'FeedbackDrawerStub', template: '<div><slot /></div>' } }),
        AModal: {
          props: ['open'],
          template: '<div v-if="open" role="alertdialog"><slot /></div>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
function feedbackButton(wrapper: VueWrapper, label: string) {
  const button = wrapper
    .findAll('button')
    .find((item) => item.text().replace(/\s/g, '') === label.replace(/\s/g, ''))
  expect(button, `Missing feedback action: ${label}`).toBeDefined()
  return button!
}

it('keeps a route-bound reply draft and File until switching feedback is explicitly confirmed', async () => {
  const second = { ...thread(), id: 't2', summary: 'Second feedback' }
  vi.mocked(publicReviewThreadsApi.query).mockResolvedValue(pager([thread(), second]))
  vi.mocked(publicReviewThreadsApi.detail).mockImplementation(async (_grant, id) =>
    id === second.id ? second : thread(),
  )
  vi.mocked(publicReviewThreadsApi.messages).mockImplementation(async (_grant, id) =>
    pager([{ ...message(), threadId: id }]),
  )
  const { state, threadId } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Do not lose this draft'
  const image = file()
  state.selectImage(image)
  const wrapper = feedbackDrawer(state)
  await flushPromises()
  expect(wrapper.find('.feedback-threads').exists()).toBe(false)
  await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
  expect(wrapper.get('.feedback-task-heading').element).toBe(document.activeElement)
  expect(state.text.value).toBe('Do not lose this draft')
  await feedbackButton(wrapper, second.summary).trigger('click')
  await flushPromises()
  expect(state.text.value).toBe('Do not lose this draft')
  expect(state.imageFile.value).toBe(image)
  expect(threadId.value).toBe('t1')
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(true)
  await feedbackButton(wrapper, '取消').trigger('click')
  expect(threadId.value).toBe('t1')
  expect(state.imageFile.value).toBe(image)
  await feedbackButton(wrapper, second.summary).trigger('click')
  await feedbackButton(wrapper, protoLocales.zh.feedbackLeaveConfirm).trigger('click')
  await flushPromises()
  expect(threadId.value).toBe('t2')
  expect(state.selected.value?.id).toBe('t2')
  expect(state.text.value).toBe('')
  expect(state.imageFile.value).toBeUndefined()
})

it('returns visually, keeps an unknown reply key and File, and resumes the same task without confirmation', async () => {
  const { state, threadId } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Unknown reply'
  const image = file()
  state.selectImage(image)
  vi.mocked(publicReviewThreadsApi.replyImage).mockRejectedValueOnce(new ApiError('network', 0))
  await state.send()
  const original = vi.mocked(publicReviewThreadsApi.replyImage).mock.calls[0]!
  const wrapper = feedbackDrawer(state)
  await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
  await feedbackButton(wrapper, protoLocales.zh.feedbackNew).trigger('click')
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(true)
  await feedbackButton(wrapper, '取消').trigger('click')
  await feedbackButton(wrapper, thread().summary).trigger('click')
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
  expect(state.text.value).toBe('Unknown reply')
  expect(state.imageFile.value).toBe(image)
  expect(threadId.value).toBe('t1')
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.replyImage).mock.calls[1]!.slice(0, 4)).toEqual(
    original.slice(0, 4),
  )
})

it('preserves a new-thread anchor across list return and cancellation before choosing an existing thread', async () => {
  const { state } = setup()
  await flushPromises()
  state.selectAnchor(anchorDraft)
  state.text.value = 'New draft with a position'
  const wrapper = feedbackDrawer(state)
  await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
  await feedbackButton(wrapper, thread().summary).trigger('click')
  await feedbackButton(wrapper, '取消').trigger('click')
  await feedbackButton(wrapper, protoLocales.zh.feedbackContinue).trigger('click')
  expect(state.anchor.value).toEqual(anchorDraft)
  expect(state.text.value).toBe('New draft with a position')
  expect(state.selectedId.value).toBeUndefined()
  expect(wrapper.find('textarea').exists()).toBe(true)
})

it.each(['filter', 'page'] as const)(
  'guards a new unknown image/anchor draft before a destructive list %s change',
  async (change) => {
    vi.mocked(publicReviewThreadsApi.query).mockResolvedValue(pager([thread()], 41))
    const { state } = setup()
    await flushPromises()
    state.text.value = 'New draft with an unknown receipt'
    const image = file()
    state.selectImage(image)
    state.selectAnchor(anchorDraft)
    vi.mocked(publicReviewThreadsApi.createImage).mockRejectedValue(new ApiError('network', 0))
    await state.send()
    const original = vi.mocked(publicReviewThreadsApi.createImage).mock.calls[0]!
    const wrapper = feedbackDrawer(state)
    await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
    const query = async () => {
      if (change === 'filter') await filterResolved(wrapper)
      else await wrapper.get('.ant-pagination-next button').trigger('click')
    }
    await query()
    await flushPromises()
    expect(state.text.value).toBe('New draft with an unknown receipt')
    expect(state.imageFile.value).toBe(image)
    expect(state.anchor.value).toEqual(anchorDraft)
    expect(state.hasPendingRequest.value).toBe(true)
    expect(state.filter.value).toBe('')
    expect(state.pageIndex.value).toBe(0)
    await feedbackButton(wrapper, '取消').trigger('click')
    await feedbackButton(wrapper, protoLocales.zh.feedbackContinue).trigger('click')
    await state.send()
    expect(vi.mocked(publicReviewThreadsApi.createImage).mock.calls[1]!.slice(0, 3)).toEqual(
      original.slice(0, 3),
    )
    await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
    await query()
    await feedbackButton(wrapper, protoLocales.zh.feedbackLeaveConfirm).trigger('click')
    await flushPromises()
    expect(state.text.value).toBe('')
    expect(state.imageFile.value).toBeUndefined()
    expect(state.anchor.value).toBeUndefined()
    expect(state.hasPendingRequest.value).toBe(false)
    expect(state.filter.value).toBe('')
    if (change === 'filter')
      expect(vi.mocked(publicReviewThreadsApi.query).mock.calls.at(-1)?.[1]).toMatchObject({
        terms: [{ column: 'state', termType: 'eq', value: 'resolved' }],
      })
    expect(state.pageIndex.value).toBe(change === 'page' ? 1 : 0)
    expect(publicReviewThreadsApi.createImage).toHaveBeenCalledTimes(2)
  },
)

it('keeps located-thread drafts and receipt keys through safe list filtering and paging without confirmation', async () => {
  vi.mocked(publicReviewThreadsApi.query).mockResolvedValue(pager([thread()], 41))
  const { state, threadId } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Keep the selected thread reply'
  const image = file()
  state.selectImage(image)
  vi.mocked(publicReviewThreadsApi.replyImage).mockRejectedValueOnce(new ApiError('network', 0))
  await state.send()
  const wrapper = feedbackDrawer(state)
  await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
  await filterResolved(wrapper)
  await flushPromises()
  await wrapper.get('.ant-pagination-next button').trigger('click')
  await flushPromises()
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
  expect(state.filter.value).toBe('')
  expect(vi.mocked(publicReviewThreadsApi.query).mock.calls.at(-1)?.[1]).toMatchObject({
    terms: [{ column: 'state', termType: 'eq', value: 'resolved' }],
  })
  expect(state.pageIndex.value).toBe(1)
  expect(threadId.value).toBe('t1')
  expect(state.text.value).toBe('Keep the selected thread reply')
  expect(state.imageFile.value).toBe(image)
  expect(state.hasPendingRequest.value).toBe(true)
})

it('cancels a new-draft filter confirmation on immediate Escape without closing the real drawer', async () => {
  const { state } = setup()
  await flushPromises()
  const wrapper = feedbackDrawer(state, true)
  await flushPromises()
  state.text.value = 'Keep this new draft'
  const image = file()
  state.selectImage(image)
  await flushPromises()
  const area = new DOMWrapper(document.querySelector('.review-threads')!)
  const click = async (label: string) => {
    const button = area
      .findAll('button')
      .find((item) => item.text().replace(/\s/g, '') === label.replace(/\s/g, ''))
    expect(button).toBeDefined()
    await button!.trigger('click')
  }
  await click(protoLocales.zh.feedbackBackToList)
  const filter = area.get('.pro-query button.ant-btn-primary')
  ;(filter.element as HTMLElement).focus()
  await filterResolved(wrapper)
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()
  // The modal is visible before its entrance has moved focus out of the list.
  await filter.trigger('keydown', { key: 'Escape', code: 'Escape', keyCode: 27 })
  await flushPromises()
  expect(wrapper.emitted('close')).toBeUndefined()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  expect(area.get('.feedback-task-heading').element).toBe(document.activeElement)
  expect(state.filter.value).toBe('')
  expect(state.text.value).toBe('Keep this new draft')
  expect(state.imageFile.value).toBe(image)
  await click(protoLocales.zh.feedbackContinue)
  expect(area.get('textarea').element.value).toBe('Keep this new draft')
  expect(area.get('textarea').element).toBe(document.activeElement)
  await area.get('textarea').trigger('keydown', { key: 'Escape', code: 'Escape', keyCode: 27 })
  expect(wrapper.emitted('close')).toHaveLength(1)
})

it('guards assignment editing and unknown writes independently of the reply draft and blocks busy target changes', async () => {
  const second = { ...thread(), id: 't2', summary: 'Second feedback' }
  vi.mocked(reviewThreadsApi.query).mockResolvedValue(pager([thread(), second]))
  vi.mocked(reviewThreadsApi.assignees).mockResolvedValue(pager([{ userId: 'u2', name: 'Editor' }]))
  const { state, threadId } = setup(memberScope(), true, 't1')
  await flushPromises()
  const wrapper = feedbackDrawer(state)
  state.assignment.edit()
  await flushPromises()
  await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
  await feedbackButton(wrapper, second.summary).trigger('click')
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(true)
  await feedbackButton(wrapper, '取消').trigger('click')
  state.assignment.selection.value = 'u2'
  const pending = deferred<Awaited<ReturnType<typeof reviewThreadsApi.assign>>>()
  vi.mocked(reviewThreadsApi.assign).mockReturnValueOnce(pending.promise)
  state.assignment.save()
  await flushPromises()
  expect(feedbackButton(wrapper, second.summary).attributes('disabled')).toBeDefined()
  expect(threadId.value).toBe('t1')
  // A lost response leaves the original assignment request explicitly retryable.
  pending.resolve({ threadId: 't1', assignmentVersion: 1, updatedAt: 2, assignee: null })
  await flushPromises()
  state.assignment.edit()
  await flushPromises()
  state.assignment.selection.value = 'u2'
  vi.mocked(reviewThreadsApi.assign).mockRejectedValueOnce(new ApiError('network', 0))
  state.assignment.save()
  await flushPromises()
  const original = vi.mocked(reviewThreadsApi.assign).mock.calls[1]![2]
  await feedbackButton(wrapper, second.summary).trigger('click')
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(true)
  await feedbackButton(wrapper, '取消').trigger('click')
  await feedbackButton(wrapper, protoLocales.zh.feedbackContinue).trigger('click')
  expect(state.assignment.unknown.value).toBe(true)
  vi.mocked(reviewThreadsApi.assign).mockResolvedValueOnce({
    threadId: 't1',
    assignmentVersion: 2,
    updatedAt: 3,
    assignee: { userId: 'u2', name: 'Editor', available: true },
  })
  state.assignment.retry()
  await flushPromises()
  expect(vi.mocked(reviewThreadsApi.assign).mock.calls[2]![2]).toBe(original)
  expect(state.assignment.unknown.value).toBe(false)
  expect(threadId.value).toBe('t1')
})

it('does not refocus the task heading on refresh or typing, and hides the list while a direct-link detail is active', async () => {
  const { state } = setup(memberScope(), true, 't1')
  await flushPromises()
  const wrapper = feedbackDrawer(state)
  await flushPromises()
  expect(wrapper.find('.feedback-threads').exists()).toBe(false)
  const focus = vi.spyOn(wrapper.get('.feedback-task-heading').element as HTMLElement, 'focus')
  const input = wrapper.get('textarea')
  await input.setValue('Still typing')
  ;(input.element as HTMLElement).focus()
  wrapper.findComponent({ name: 'FeedbackDrawerStub' }).vm.$emit('afterOpenChange', true)
  await flushPromises()
  expect(document.activeElement).toBe(input.element)
  await state.load()
  await flushPromises()
  expect(focus).not.toHaveBeenCalled()
  expect(state.text.value).toBe('Still typing')
  await feedbackButton(wrapper, protoLocales.zh.feedbackBackToList).trigger('click')
  expect(wrapper.find('textarea').exists()).toBe(false)
  await feedbackButton(wrapper, protoLocales.zh.feedbackContinue).trigger('click')
  expect(wrapper.get('.feedback-task-heading').element).toBe(document.activeElement)
  expect(wrapper.get('textarea').element.value).toBe('Still typing')
})

it.each(['public', 'member'] as const)(
  'restores reply composer focus after a %s send reload removes the focused button',
  async (kind) => {
    const { state } = setup(kind === 'public' ? publicScope() : memberScope(), true, 't1')
    await flushPromises()
    const wrapper = feedbackDrawer(state)
    await flushPromises()
    await wrapper.get('textarea').setValue('Keyboard reply')
    const send = feedbackButton(wrapper, protoLocales.zh.feedbackSubmit)
    ;(send.element as HTMLElement).focus()
    await send.trigger('click')
    await flushPromises()
    expect(state.text.value).toBe('')
    expect(document.activeElement).toBe(wrapper.get('textarea').element)
  },
)

it.each(['closed', 'page'] as const)(
  'does not restore reply composer focus when its drawer target is %s before send completes',
  async (change) => {
    const result = deferred<ReviewMessage>()
    vi.mocked(publicReviewThreadsApi.reply).mockReturnValueOnce(result.promise)
    const { state } = setup(publicScope(), true, 't1')
    await flushPromises()
    const wrapper = feedbackDrawer(state)
    await flushPromises()
    await wrapper.get('textarea').setValue('Delayed reply')
    const send = feedbackButton(wrapper, protoLocales.zh.feedbackSubmit)
    ;(send.element as HTMLElement).focus()
    await send.trigger('click')
    await wrapper.setProps(
      change === 'closed' ? { open: false } : { page: { ...page, pageId: 'another-page' } },
    )
    result.resolve(message())
    await flushPromises()
    expect(document.activeElement).toBe(document.body)
  },
)

it('does not restore reply composer focus over a control the user focused while sending', async () => {
  const result = deferred<ReviewMessage>()
  vi.mocked(publicReviewThreadsApi.reply).mockReturnValueOnce(result.promise)
  const { state } = setup(publicScope(), true, 't1')
  await flushPromises()
  const wrapper = feedbackDrawer(state)
  await flushPromises()
  await wrapper.get('textarea').setValue('Delayed reply')
  const send = feedbackButton(wrapper, protoLocales.zh.feedbackSubmit)
  ;(send.element as HTMLElement).focus()
  await send.trigger('click')
  const other = document.createElement('button')
  document.body.appendChild(other)
  try {
    other.focus()
    result.resolve(message())
    await flushPromises()
    expect(document.activeElement).toBe(other)
  } finally {
    other.remove()
  }
})

it('uses the existing cryptographic fallback on LAN HTTP and retains its key on an explicit unknown-result retry', async () => {
  const getRandomValues = crypto.getRandomValues.bind(crypto)
  vi.stubGlobal('crypto', { randomUUID: undefined, getRandomValues })
  const { state } = setup()
  await flushPromises()
  state.text.value = 'LAN draft'
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValue(new ApiError('network', 0))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1]
  expect(first.clientRequestId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  )
  expect(first.clientRequestId).toMatch(/^[\x21-\x7e]{1,128}$/)
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[1]![1]).toEqual(first)
})

it('keeps a direct detail outside the paged/filtered list without changing server totals or losing its reply draft', async () => {
  const id = 'a'.repeat(43)
  vi.mocked(publicReviewThreadsApi.query).mockResolvedValue(pager([], 42))
  vi.mocked(publicReviewThreadsApi.detail).mockResolvedValue({ ...thread(), id })
  vi.mocked(publicReviewThreadsApi.messages).mockResolvedValue(
    pager([{ ...message(), threadId: id }]),
  )
  const { state } = setup(publicScope(), true, id)
  await flushPromises()
  expect(state.selected.value?.id).toBe(id)
  expect(state.threads.value).toEqual([])
  expect(state.total.value).toBe(42)
  state.text.value = 'Same-target reply'
  state.page(2)
  await flushPromises()
  state.changeFilter('resolved')
  await flushPromises()
  expect(state.selected.value).toMatchObject({ id, state: 'open' })
  expect(state.text.value).toBe('Same-target reply')
  expect(state.total.value).toBe(42)
  expect(publicReviewThreadsApi.query).toHaveBeenLastCalledWith(
    expect.anything(),
    { revisionId: 'r1', pageId: 'page', pageIndex: 0, pageSize: 20, state: 'resolved' },
    'csrf',
    expect.any(AbortSignal),
  )
  expect(publicReviewThreadsApi.detail).toHaveBeenLastCalledWith(
    expect.anything(),
    id,
    { revisionId: 'r1', pageId: 'page' },
    'csrf',
    expect.any(AbortSignal),
  )
})

it('does not look up a target before identity/invitation completion and resumes the same target only afterwards', async () => {
  const id = 'a'.repeat(43)
  vi.mocked(publicReviewThreadsApi.detail).mockResolvedValue({ ...thread(), id })
  vi.mocked(publicReviewThreadsApi.messages).mockResolvedValue(pager([]))
  const value = publicScope() as Extract<ReviewThreadScope, { kind: 'public' }>
  value.pendingInvitation = true
  const { state, identity, target } = setup(value, true, id)
  identity.value = { ...context(), session: null }
  await flushPromises()
  expect(publicReviewThreadsApi.detail).not.toHaveBeenCalled()
  expect(publicReviewThreadsApi.messages).not.toHaveBeenCalled()
  identity.value = context()
  await flushPromises()
  expect(publicReviewThreadsApi.detail).not.toHaveBeenCalled()
  target.value = publicScope()
  await flushPromises()
  expect(state.selected.value?.id).toBe(id)
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
})

it('never queries a PM detail when project EDIT or version query permission is absent', async () => {
  const { state, grants, target, open } = setup(memberScope(), false, 'a'.repeat(43))
  grants.value = []
  open.value = true
  await flushPromises()
  state.text.value = 'Not authorized'
  expect(reviewThreadsApi.detail).not.toHaveBeenCalled()
  expect(reviewThreadsApi.messages).not.toHaveBeenCalled()
  target.value = {
    ...memberScope(),
    project: { ...project, capabilities: { ...project.capabilities, edit: false } },
  } as ReviewThreadScope
  grants.value = [p.version.query]
  await state.load()
  expect(reviewThreadsApi.detail).not.toHaveBeenCalled()
})

it('keeps malformed or missing deep targets in an error state, never silently enabling top-level creation', async () => {
  const { state, threadId } = setup(publicScope(), true, null)
  await flushPromises()
  expect(state.error.value).toBe(protoLocales.zh.feedbackInvalidTarget)
  expect(publicReviewThreadsApi.query).not.toHaveBeenCalled()
  expect(publicReviewThreadsApi.detail).not.toHaveBeenCalled()
  state.text.value = 'Must not create'
  await state.send()
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
  threadId.value = 'a'.repeat(43)
  vi.mocked(publicReviewThreadsApi.detail).mockRejectedValue(new ApiError('hidden', 404))
  await state.load()
  expect(state.selected.value).toBeUndefined()
  expect(state.selectedId.value).toBe(threadId.value)
  expect(state.writable.value).toBe(false)
  await state.send()
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
  expect(publicReviewThreadsApi.messages).not.toHaveBeenCalled()
})

it.each(['id', 'revisionId', 'pageId'] as const)(
  'rejects contradictory detail %s before messages/render/send',
  async (key) => {
    const id = 'a'.repeat(43)
    vi.mocked(publicReviewThreadsApi.detail).mockResolvedValue({
      ...thread(),
      id,
      [key]: 'foreign',
    })
    const { state } = setup(publicScope(), true, id)
    await flushPromises()
    expect(state.selected.value).toBeUndefined()
    expect(state.messages.value).toEqual([])
    expect(state.writable.value).toBe(false)
    expect(publicReviewThreadsApi.messages).not.toHaveBeenCalled()
    await state.send()
    expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
  },
)

it('preserves a direct-target reply through SESSION_REQUIRED and CSRF reauthentication without automatic submission', async () => {
  const id = 'a'.repeat(43)
  vi.mocked(publicReviewThreadsApi.detail).mockResolvedValue({ ...thread(), id })
  vi.mocked(publicReviewThreadsApi.messages).mockResolvedValue(pager([]))
  const { state, identity, open } = setup(publicScope(), true, id)
  await flushPromises()
  state.text.value = 'Keep target draft'
  vi.mocked(publicReviewThreadsApi.detail).mockRejectedValueOnce(
    new ApiError('hidden', 403, 'PROTOTYPE_HUB_REVIEW_SESSION_REQUIRED'),
  )
  await state.load()
  expect(state.authenticationRequired.value).toBe(true)
  expect(state.text.value).toBe('Keep target draft')
  open.value = false
  identity.value = { ...context(), csrfToken: 'fresh' }
  open.value = true
  await flushPromises()
  expect(state.selected.value?.id).toBe(id)
  expect(state.text.value).toBe('Keep target draft')
  expect(publicReviewThreadsApi.reply).not.toHaveBeenCalled()
})

it.each(['target', 'actor', 'scope', 'close'] as const)(
  'aborts late direct details on changed %s without installing old data',
  async (change) => {
    const id = 'a'.repeat(43)
    const pending = deferred<ReviewThread>()
    vi.mocked(publicReviewThreadsApi.detail).mockReturnValueOnce(pending.promise)
    const { state, threadId, identity, target, open } = setup(publicScope(), true, id)
    await flushPromises()
    const signal = vi.mocked(publicReviewThreadsApi.detail).mock.calls[0]![4]!
    state.text.value = 'Old target draft'
    if (change === 'target') threadId.value = 'b'.repeat(43)
    if (change === 'actor')
      identity.value = { ...context(), session: { ...context().session!, guestId: 'other' } }
    if (change === 'scope') target.value = undefined
    if (change === 'close') open.value = false
    expect(signal.aborted).toBe(true)
    pending.resolve({ ...thread(), id, summary: 'Late old detail' })
    await flushPromises()
    expect(state.selected.value?.summary).not.toBe('Late old detail')
    expect(state.messages.value).toEqual([])
    if (change !== 'close') expect(state.text.value).toBe('')
  },
)

it.each(['image/png', 'image/jpeg'] as const)(
  'creates a public thread and its first %s message with one explicit upload and protected lazy reading',
  async (contentType) => {
    const { state } = setup()
    await flushPromises()
    const selected = file(contentType),
      saved = {
        ...message(),
        image: { contentType, size: 3, width: 1, height: 1 },
      }
    vi.mocked(publicReviewThreadsApi.messages).mockResolvedValue(pager([saved]))
    vi.mocked(publicReviewThreadsApi.image).mockResolvedValue(
      new Blob(['png'], { type: contentType }),
    )
    state.selectImage(selected)
    expect(state.imageFile.value).toBe(selected)
    expect(state.imagePreview.value).toBe('blob:test-1')
    await state.send()
    expect(publicReviewThreadsApi.createImage).not.toHaveBeenCalled()
    expect(state.notice.value).toBe(protoLocales.zh.feedbackTextRequired)
    state.text.value = 'First image caption'
    await state.send()
    expect(publicReviewThreadsApi.createImage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ token: 'open', accessKey: 'grant', revisionId: 'r1' }),
      expect.objectContaining({ revisionId: 'r1', pageId: 'page', text: 'First image caption' }),
      selected,
      'csrf',
      expect.any(AbortSignal),
    )
    expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
    expect(publicReviewThreadsApi.replyImage).not.toHaveBeenCalled()
    expect(state.selectedId.value).toBe('t1')
    expect(state.messages.value).toEqual([saved])
    expect(state.imageFile.value).toBeUndefined()
    expect(state.text.value).toBe('')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1')
    expect(publicReviewThreadsApi.image).not.toHaveBeenCalled()
    await state.viewImage(saved)
    expect(publicReviewThreadsApi.image).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      't1',
      'm1',
      { revisionId: 'r1', pageId: 'page' },
      'csrf',
      expect.any(AbortSignal),
    )
    expect(state.imageView.value?.url).toMatch(/^blob:/)
  },
)
it('retains a new-thread image and exact receipt for manual unknown retry, with new keys for explicitly changed content', async () => {
  const { state } = setup()
  await flushPromises()
  const selected = file()
  state.selectImage(selected)
  state.text.value = 'New thread retry'
  vi.mocked(publicReviewThreadsApi.createImage).mockRejectedValue(new ApiError('network', 0))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.createImage).mock.calls[0]![1]
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  expect(state.imageFile.value).toBe(selected)
  expect(state.selectedId.value).toBeUndefined()
  await state.load()
  expect(publicReviewThreadsApi.createImage).toHaveBeenCalledTimes(1)
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.createImage).mock.calls[1]![1]).toEqual(first)
  expect(vi.mocked(publicReviewThreadsApi.createImage).mock.calls[1]![2]).toBe(selected)
  state.selectImage(file('image/png', 'different'))
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.createImage).mock.calls[2]![1].clientRequestId).not.toBe(
    first.clientRequestId,
  )
  state.selectImage()
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValue(new ApiError('network', 0))
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1].clientRequestId).not.toBe(
    vi.mocked(publicReviewThreadsApi.createImage).mock.calls[2]![1].clientRequestId,
  )
  expect(state.text.value).toBe('New thread retry')
})
it('preserves the new-thread image and key across same-actor expiry and fresh OTP without automatically creating', async () => {
  const { state, identity, open } = setup()
  await flushPromises()
  const selected = file()
  state.selectImage(selected)
  state.text.value = 'First image after OTP'
  identity.value = { ...context(), session: null }
  await state.send()
  expect(publicReviewThreadsApi.createImage).not.toHaveBeenCalled()
  identity.value = context()
  await flushPromises()
  vi.mocked(publicReviewThreadsApi.createImage).mockRejectedValueOnce(
    new ApiError('expired', 403, 'PROTOTYPE_HUB_REVIEW_SESSION_REQUIRED'),
  )
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.createImage).mock.calls[0]![1]
  expect(state.authenticationRequired.value).toBe(true)
  expect(state.text.value).toBe('First image after OTP')
  expect(state.imageFile.value).toBe(selected)
  open.value = false
  identity.value = { ...context(), session: null }
  await flushPromises()
  expect(state.imagePreview.value).toBe('')
  expect(URL.revokeObjectURL).toHaveBeenCalled()
  identity.value = { ...context(), csrfToken: 'fresh-csrf' }
  open.value = true
  await flushPromises()
  expect(state.imageFile.value).toBe(selected)
  expect(publicReviewThreadsApi.createImage).toHaveBeenCalledTimes(1)
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.createImage).mock.calls[1]![1]).toEqual(first)
  expect(vi.mocked(publicReviewThreadsApi.createImage).mock.calls[1]![2]).toBe(selected)
  expect(vi.mocked(publicReviewThreadsApi.createImage).mock.calls[1]![3]).toBe('fresh-csrf')
})
it.each(['grant', 'page', 'actor', 'unmount'] as const)(
  'clears a new-thread File on %s and rejects the late creation result',
  async (change) => {
    const { state, target, identity, wrapper } = setup()
    await flushPromises()
    state.text.value = 'Old target image'
    state.selectImage(file())
    const result = deferred<ReviewThread>()
    vi.mocked(publicReviewThreadsApi.createImage).mockReturnValueOnce(result.promise)
    const writing = state.send(),
      signal = vi.mocked(publicReviewThreadsApi.createImage).mock.calls[0]![4]!
    if (change === 'unmount') wrapper.unmount()
    else if (change === 'actor')
      identity.value = { ...context(), session: { ...context().session!, guestId: 'other' } }
    else {
      const value = publicScope() as Extract<ReviewThreadScope, { kind: 'public' }>
      if (change === 'grant') value.share.accessKey = 'new-grant'
      else value.page.pageId = 'other-page'
      target.value = value
    }
    expect(signal.aborted).toBe(true)
    expect(state.imageFile.value).toBeUndefined()
    expect(state.imagePreview.value).toBe('')
    expect(URL.revokeObjectURL).toHaveBeenCalled()
    result.resolve({ ...thread(), id: 'late-thread' })
    await writing
    await flushPromises()
    expect(state.selectedId.value).not.toBe('late-thread')
    expect(publicReviewThreadsApi.image).not.toHaveBeenCalled()
  },
)
it('keeps new-thread validation errors and receipt conflicts as explicit actions with the image draft intact', async () => {
  const { state } = setup()
  await flushPromises()
  const selected = file()
  state.selectImage(selected)
  state.text.value = 'Needs correction'
  vi.mocked(publicReviewThreadsApi.createImage).mockRejectedValueOnce(
    new ApiError('invalid image', 400, 'PROTOTYPE_HUB_REVIEW_IMAGE_INVALID'),
  )
  await state.send()
  expect(state.notice.value).toBe(protoLocales.zh.feedbackImageInvalid)
  expect(state.imageFile.value).toBe(selected)
  vi.mocked(publicReviewThreadsApi.createImage).mockRejectedValueOnce(new ApiError('changed', 409))
  await state.send()
  expect(state.imageFile.value).toBe(selected)
  expect(state.text.value).toBe('Needs correction')
  expect(state.notice.value).toBe(protoLocales.zh.feedbackConflict)
  expect(publicReviewThreadsApi.createImage).toHaveBeenCalledTimes(2)
})
it('shows labelled single-image selection and removal for a new public draft before identity, without posting', async () => {
  const { state, identity } = setup()
  identity.value = { ...context(), session: null }
  await flushPromises()
  const wrapper = mount(ReviewThreadsDrawer, {
    props: { open: true, page, state },
    global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
  })
  wrappers.push(wrapper)
  const input = wrapper.get<HTMLInputElement>('#review-feedback-image'),
    selected = file()
  expect(input.attributes('accept')).toBe('image/png,image/jpeg')
  expect(input.attributes('multiple')).toBeUndefined()
  expect(wrapper.get('label[for="review-feedback-image"]').text()).toBe(
    protoLocales.zh.feedbackImageSelect,
  )
  Object.defineProperty(input.element, 'files', { value: [selected] })
  await input.trigger('change')
  expect(state.imageFile.value).toBe(selected)
  expect(wrapper.text()).not.toContain(selected.name)
  expect(
    wrapper.get(`img[alt="${protoLocales.zh.feedbackImageDraftAlt}"]`).attributes('src'),
  ).toMatch(/^blob:/)
  await wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.feedbackImageRemove)!
    .trigger('click')
  expect(state.imageFile.value).toBeUndefined()
  expect(URL.revokeObjectURL).toHaveBeenCalled()
  expect(publicReviewThreadsApi.createImage).not.toHaveBeenCalled()
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
})
it('only selects one hinted PNG/JPEG and uploads nothing until a text reply is sent', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  for (const invalid of [
    file('image/svg+xml'),
    file('image/png', ''),
    new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' }),
  ]) {
    state.selectImage(invalid)
    expect(state.imageFile.value).toBeUndefined()
    expect(state.notice.value).toBe(protoLocales.zh.feedbackImageInvalid)
  }
  const selected = file()
  state.selectImage(selected)
  expect(state.imageFile.value).toBe(selected)
  expect(state.imagePreview.value).toBe('blob:test-1')
  expect(publicReviewThreadsApi.replyImage).not.toHaveBeenCalled()
  await state.send()
  expect(publicReviewThreadsApi.replyImage).not.toHaveBeenCalled()
  expect(state.notice.value).toBe(protoLocales.zh.feedbackTextRequired)
  state.text.value = 'Screenshot context'
  await state.send()
  expect(publicReviewThreadsApi.replyImage).toHaveBeenCalledWith(
    expect.anything(),
    't1',
    expect.objectContaining({ text: 'Screenshot context' }),
    selected,
    'csrf',
    expect.any(AbortSignal),
  )
  expect(publicReviewThreadsApi.reply).not.toHaveBeenCalled()
  expect(state.imageFile.value).toBeUndefined()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1')
})

it('keeps the same File and key on unknown manual retry, and changes the key for replaced bytes or text-only replies', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  state.text.value = 'Caption'
  const original = file()
  state.selectImage(original)
  vi.mocked(publicReviewThreadsApi.replyImage).mockRejectedValue(new ApiError('network', 0))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.replyImage).mock.calls[0]![2]
  await state.load()
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.replyImage).mock.calls[1]![2]).toEqual(first)
  expect(vi.mocked(publicReviewThreadsApi.replyImage).mock.calls[1]![3]).toBe(original)
  state.selectImage(file('image/png', 'different bytes'))
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.replyImage).mock.calls[2]![2].clientRequestId).not.toBe(
    first.clientRequestId,
  )
  state.selectImage()
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.reply).mock.calls[0]![2].clientRequestId).not.toBe(
    first.clientRequestId,
  )
})

it('preserves the local File through same-actor expiry/OTP handoff without upload and revokes its preview while hidden', async () => {
  const { state, identity, open } = setup(publicScope(), true, 't1')
  await flushPromises()
  const selected = file()
  state.text.value = 'OTP caption'
  state.selectImage(selected)
  identity.value = { ...context(), session: null }
  open.value = false
  await flushPromises()
  expect(state.imageFile.value).toBe(selected)
  expect(state.imagePreview.value).toBe('')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1')
  open.value = true
  identity.value = { ...context(), csrfToken: 'new-csrf' }
  await flushPromises()
  expect(state.imageFile.value).toBe(selected)
  expect(publicReviewThreadsApi.replyImage).not.toHaveBeenCalled()
  await state.send()
  expect(publicReviewThreadsApi.replyImage).toHaveBeenCalledWith(
    expect.anything(),
    't1',
    expect.objectContaining({ text: 'OTP caption' }),
    selected,
    'new-csrf',
    expect.any(AbortSignal),
  )
})

it.each(['scope', 'actor', 'thread'] as const)(
  'clears File and revokes Blob previews when %s changes',
  async (kind) => {
    const { state, target, identity, threadId } = setup(publicScope(), true, 't1')
    await flushPromises()
    state.text.value = 'Private caption'
    state.selectImage(file())
    if (kind === 'scope') target.value = undefined
    else if (kind === 'actor')
      identity.value = { ...context(), session: { ...context().session!, guestId: 'other' } }
    else threadId.value = 'other'
    await flushPromises()
    expect(state.imageFile.value).toBeUndefined()
    expect(state.imagePreview.value).toBe('')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1')
    expect(publicReviewThreadsApi.replyImage).not.toHaveBeenCalled()
  },
)

it('keeps image validation failures and 409 conflicts as explicit manual actions while retaining the draft', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  const selected = file()
  state.selectImage(selected)
  state.text.value = 'Caption'
  vi.mocked(publicReviewThreadsApi.replyImage).mockRejectedValueOnce(
    new ApiError('invalid', 400, 'PROTOTYPE_HUB_REVIEW_IMAGE_INVALID'),
  )
  await state.send()
  expect(state.notice.value).toBe(protoLocales.zh.feedbackImageInvalid)
  expect(state.imageFile.value).toBe(selected)
  vi.mocked(publicReviewThreadsApi.replyImage).mockRejectedValueOnce(new ApiError('changed', 409))
  await state.send()
  expect(publicReviewThreadsApi.replyImage).toHaveBeenCalledTimes(2)
  expect(state.imageFile.value).toBe(selected)
  expect(state.text.value).toBe('Caption')
  expect(state.notice.value).toBe(protoLocales.zh.feedbackConflict)
})

it('PM image replies use the same explicit visibility and query/save project intersection', async () => {
  const { state, grants } = setup(memberScope())
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  const selected = file('image/jpeg', 'jpeg')
  state.selectImage(selected)
  state.text.value = 'Private caption'
  state.visibility.value = 'internal'
  grants.value = [p.version.query]
  await flushPromises()
  await state.send()
  expect(reviewThreadsApi.replyImage).not.toHaveBeenCalled()
  grants.value = [p.version.query, p.version.save]
  await flushPromises()
  await state.send()
  expect(reviewThreadsApi.replyImage).toHaveBeenCalledWith(
    'v1',
    't1',
    expect.objectContaining({ visibility: 'internal', text: 'Private caption' }),
    selected,
    expect.objectContaining({ silent: true }),
  )
})

it('fetches image content only on explicit view and revokes it on replacement, hide and unmount', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  const row = {
    ...message(),
    image: { contentType: 'image/png' as const, size: 3, width: 1, height: 1 },
  }
  state.messages.value = [row]
  expect(publicReviewThreadsApi.image).not.toHaveBeenCalled()
  await state.viewImage(row)
  expect(publicReviewThreadsApi.image).toHaveBeenCalledWith(
    expect.anything(),
    't1',
    'm1',
    { revisionId: 'r1', pageId: 'page' },
    'csrf',
    expect.any(AbortSignal),
  )
  expect(state.imageView.value?.url).toBe('blob:test-1')
  await state.viewImage(row)
  expect(state.imageView.value).toBeUndefined()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1')
  await state.viewImage(row)
  state.selectImage(file())
  wrappers[0]!.unmount()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-2')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-3')
})

it('rejects contradictory MIME/metadata and missing content without replacing the thread or showing an image', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  const row = {
    ...message(),
    image: { contentType: 'image/png' as const, size: 3, width: 1, height: 1 },
  }
  state.messages.value = [row]
  vi.mocked(publicReviewThreadsApi.image).mockResolvedValueOnce(
    new Blob(['svg'], { type: 'image/svg+xml' }),
  )
  await state.viewImage(row)
  expect(state.imageView.value?.error).toBe(protoLocales.zh.feedbackImageUnavailable)
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  vi.mocked(publicReviewThreadsApi.image).mockRejectedValueOnce(
    new ApiError('missing', 404, 'PROTOTYPE_HUB_REVIEW_IMAGE_UNAVAILABLE'),
  )
  await state.viewImage(row)
  expect(state.imageView.value?.error).toBe(protoLocales.zh.feedbackImageUnavailable)
  expect(state.selected.value?.id).toBe('t1')
})

it.each(['actor', 'scope', 'close'] as const)(
  'aborts an image read on %s and never installs late bytes',
  async (change) => {
    const { state, open, target, identity } = setup()
    await flushPromises()
    state.choose(state.threads.value[0])
    await flushPromises()
    const row = {
      ...message(),
      image: { contentType: 'image/png' as const, size: 3, width: 1, height: 1 },
    }
    state.messages.value = [row]
    const pending = deferred<Blob>()
    vi.mocked(publicReviewThreadsApi.image).mockReturnValueOnce(pending.promise)
    const viewing = state.viewImage(row)
    const signal = vi.mocked(publicReviewThreadsApi.image).mock.calls[0]![5]!
    if (change === 'close') open.value = false
    else if (change === 'scope') target.value = undefined
    else identity.value = { ...context(), session: { ...context().session!, guestId: 'other' } }
    expect(signal.aborted).toBe(true)
    pending.resolve(new Blob(['png'], { type: 'image/png' }))
    await viewing
    expect(state.imageView.value).toBeUndefined()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  },
)

it('renders labelled selection, a removable local preview and explicit saved-image viewing without exposing the filename', async () => {
  const { state } = setup()
  await flushPromises()
  state.choose(state.threads.value[0])
  await flushPromises()
  const row = {
    ...message(),
    image: { contentType: 'image/png' as const, size: 3, width: 1, height: 1 },
  }
  state.messages.value = [row]
  const wrapper = mount(ReviewThreadsDrawer, {
    props: { open: true, page, state },
    global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
  })
  wrappers.push(wrapper)
  const input = wrapper.get<HTMLInputElement>('#review-feedback-image')
  expect(wrapper.get('label[for="review-feedback-image"]').text()).toBe(
    protoLocales.zh.feedbackImageSelect,
  )
  expect(input.attributes('accept')).toBe('image/png,image/jpeg')
  const selected = file()
  Object.defineProperty(input.element, 'files', { value: [selected] })
  await input.trigger('change')
  expect(state.imageFile.value).toBe(selected)
  expect(
    wrapper.get(`img[alt="${protoLocales.zh.feedbackImageDraftAlt}"]`).attributes('src'),
  ).toMatch(/^blob:/)
  expect(wrapper.text()).not.toContain(selected.name)
  expect(publicReviewThreadsApi.replyImage).not.toHaveBeenCalled()
  expect(publicReviewThreadsApi.image).not.toHaveBeenCalled()
  const remove = wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.feedbackImageRemove)!
  await remove.trigger('click')
  expect(wrapper.find(`img[alt="${protoLocales.zh.feedbackImageDraftAlt}"]`).exists()).toBe(false)
  expect(URL.revokeObjectURL).toHaveBeenCalled()
  const view = wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.feedbackImageView)!
  await view.trigger('click')
  await flushPromises()
  expect(publicReviewThreadsApi.image).toHaveBeenCalledTimes(1)
  expect(wrapper.get(`img[alt="${protoLocales.zh.feedbackImageAlt}"]`).attributes('src')).toMatch(
    /^blob:/,
  )
  await wrapper.get(`img[alt="${protoLocales.zh.feedbackImageAlt}"]`).trigger('error')
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackImageUnavailable)
  expect(wrapper.find(`img[alt="${protoLocales.zh.feedbackImageAlt}"]`).exists()).toBe(false)
})

const anchorDraft: ReviewAnchor = {
  space: 'root-document-css-px-v1',
  shape: 'ellipse',
  x: 5,
  y: 7,
  width: 25,
  height: 30,
  documentWidth: 800,
  documentHeight: 1200,
  viewportWidth: 800,
  viewportHeight: 600,
}
it('keeps the complete create anchor, File, text and key across unknown result and same-actor OTP, then selects the committed thread', async () => {
  const { state, identity } = setup()
  await flushPromises()
  const image = file()
  state.text.value = 'Anchored first image'
  state.selectImage(image)
  state.selectAnchor(anchorDraft)
  vi.mocked(publicReviewThreadsApi.createImage).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.createImage).mock.calls[0]!
  expect(first[1]).toMatchObject({ anchor: anchorDraft, text: 'Anchored first image' })
  expect(first[2]).toBe(image)
  identity.value = undefined
  await flushPromises()
  expect(state.anchor.value).toEqual(anchorDraft)
  identity.value = context()
  await flushPromises()
  await state.send()
  const second = vi.mocked(publicReviewThreadsApi.createImage).mock.calls[1]!
  expect(second[1]).toEqual(first[1])
  expect(second[2]).toBe(first[2])
  expect(state.anchor.value).toBeUndefined()
  expect(state.selectedId.value).toBe('t1')
})
it('uses a new key on explicit geometry edits and clears anchor with actor/page scope changes, without altering reply/assignment', async () => {
  const { state, identity, target } = setup()
  await flushPromises()
  state.text.value = 'Position snapshot'
  state.selectAnchor(anchorDraft)
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValue(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1]
  state.selectAnchor({ ...anchorDraft, x: 6 })
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[1]![1].clientRequestId).not.toBe(
    first.clientRequestId,
  )
  identity.value = { ...context(), session: { ...context().session!, guestId: 'other' } }
  await flushPromises()
  expect(state.anchor.value).toBeUndefined()
  state.selectAnchor(anchorDraft)
  target.value = { ...publicScope(), page: { ...page, pageId: 'other' } }
  await flushPromises()
  expect(state.anchor.value).toBeUndefined()
  expect(reviewThreadsApi.assign).not.toHaveBeenCalled()
  const member = setup(memberScope()).state
  await flushPromises()
  member.selectAnchor(anchorDraft)
  expect(member.anchor.value).toBeUndefined()
})

it.each([undefined, false, true])(
  'uses server canReopen=%s for public explicit reopen without blocking a reply',
  async (canReopen) => {
    const { state } = setup()
    const resolved = {
      ...thread(),
      state: 'resolved' as const,
      canReopen,
      accessMode: canReopen === true ? ('own' as const) : ('associated' as const),
    }
    vi.mocked(publicReviewThreadsApi.query).mockResolvedValue(pager([resolved]))
    vi.mocked(publicReviewThreadsApi.detail).mockResolvedValue(resolved)
    await state.load()
    state.choose(state.threads.value[0])
    await flushPromises()
    await state.status('open')
    expect(publicReviewThreadsApi.status).toHaveBeenCalledTimes(canReopen === true ? 1 : 0)
    state.text.value = 'Reply with my actual identity'
    await state.send()
    expect(publicReviewThreadsApi.reply).toHaveBeenCalledTimes(1)
  },
)

it('retains an unknown write warning through refresh, close and same-actor identity recovery', async () => {
  const { state, open, identity } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Possibly committed reply'
  vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(new TypeError('connection lost'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.reply).mock.calls[0]![2]
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  await state.load()
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  open.value = false
  identity.value = { ...context(), session: null }
  await flushPromises()
  identity.value = { ...context(), csrfToken: 'renewed' }
  open.value = true
  await flushPromises()
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  expect(state.text.value).toBe('Possibly committed reply')
  expect(publicReviewThreadsApi.reply).toHaveBeenCalledTimes(1)
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.reply).mock.calls[1]![2]).toEqual(first)
})

it('marks a cancelled in-flight close as unknown and rejects its late success', async () => {
  const { state, open } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Reply before close'
  const deferredReply = deferred<ReviewMessage>()
  vi.mocked(publicReviewThreadsApi.reply).mockReturnValueOnce(deferredReply.promise)
  const writing = state.send()
  const first = vi.mocked(publicReviewThreadsApi.reply).mock.calls[0]!
  expect(state.busy.value).toBe(true)
  open.value = false
  await flushPromises()
  expect(first[4]!.aborted).toBe(true)
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  open.value = true
  await flushPromises()
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  expect(state.text.value).toBe('Reply before close')
  deferredReply.resolve(message())
  await writing
  expect(state.text.value).toBe('Reply before close')
  expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.reply).mock.calls[1]![2]).toEqual(first[2])
})

it.each([
  [400, undefined],
  [403, 'PROTOTYPE_HUB_REVIEW_SESSION_REQUIRED'],
  [403, 'PROTOTYPE_HUB_REVIEW_COMMENTS_DISABLED'],
  [404, 'PROTOTYPE_HUB_REVIEW_THREAD_UNAVAILABLE'],
  [409, undefined],
  [413, undefined],
  [429, undefined],
] as const)(
  'does not label a received %s/%s rejection as an unknown write',
  async (status, code) => {
    const { state, open, identity } = setup(publicScope(), true, 't1')
    await flushPromises()
    state.text.value = 'Rejected reply'
    vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(
      new ApiError('rejected', status, code),
    )
    await state.send()
    expect(state.unknown.value).toBe(false)
    expect(state.notice.value).not.toBe(protoLocales.zh.feedbackResultUnknown)
    open.value = false
    identity.value = { ...context(), csrfToken: 'renewed' }
    open.value = true
    await flushPromises()
    expect(state.unknown.value).toBe(false)
    expect(state.notice.value).not.toBe(protoLocales.zh.feedbackResultUnknown)
    expect(publicReviewThreadsApi.reply).toHaveBeenCalledTimes(1)
  },
)

it('explicitly retries the original reply snapshot without clearing newer text, File or visibility edits', async () => {
  const { state, open } = setup(memberScope(), true, 't1')
  await flushPromises()
  const originalImage = file(),
    newerImage = file('image/png', 'new image')
  state.text.value = 'Original internal reply'
  state.visibility.value = 'internal'
  state.selectImage(originalImage)
  vi.mocked(reviewThreadsApi.replyImage).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(reviewThreadsApi.replyImage).mock.calls[0]!
  state.text.value = 'A newer public draft'
  state.visibility.value = 'public'
  state.selectImage(newerImage)
  open.value = false
  open.value = true
  await flushPromises()
  expect(state.unknown.value).toBe(true)
  await state.retry()
  const second = vi.mocked(reviewThreadsApi.replyImage).mock.calls[1]!
  expect(second[2]).toEqual(first[2])
  expect(second[3]).toBe(originalImage)
  expect(state.text.value).toBe('A newer public draft')
  expect(state.imageFile.value).toBe(newerImage)
  expect(state.visibility.value).toBe('public')
  expect(state.unknown.value).toBe(false)
  await state.send()
  expect(vi.mocked(reviewThreadsApi.replyImage).mock.calls[2]![2].clientRequestId).not.toBe(
    first[2].clientRequestId,
  )
  expect(state.text.value).toBe('')
})

it('retries the original status CAS even when refresh changed the thread state and later text was edited', async () => {
  const { state } = setup(memberScope(), true, 't1')
  await flushPromises()
  vi.mocked(reviewThreadsApi.status).mockRejectedValueOnce(new TypeError('unknown'))
  await state.status('resolved')
  const first = vi.mocked(reviewThreadsApi.status).mock.calls[0]![2]
  vi.mocked(reviewThreadsApi.detail).mockResolvedValue({
    ...thread(),
    state: 'resolved',
    configVersion: 3,
  })
  await state.load()
  state.text.value = 'Unsent later reply'
  await state.retry()
  expect(vi.mocked(reviewThreadsApi.status).mock.calls[1]![2]).toEqual(first)
  expect(state.text.value).toBe('Unsent later reply')
  expect(state.unknown.value).toBe(false)
})

it('does not navigate a successful original create retry over a later create draft', async () => {
  const { state } = setup()
  await flushPromises()
  state.text.value = 'Original question'
  state.selectAnchor(anchorDraft)
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1]
  state.text.value = 'Later question'
  await state.retry()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[1]![1]).toEqual(first)
  expect(state.selectedId.value).toBeUndefined()
  expect(state.text.value).toBe('Later question')
  expect(state.anchor.value).toEqual(anchorDraft)
  expect(state.unknown.value).toBe(false)
})

it('keeps the unknown original anchor available while a later anchor draft is edited', async () => {
  const { state } = setup()
  await flushPromises()
  state.text.value = 'Original anchored question'
  state.selectAnchor(anchorDraft)
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1]
  state.selectAnchor({ ...anchorDraft, x: 6 })
  expect(state.unknown.value).toBe(true)
  await state.retry()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[1]![1]).toEqual(first)
  expect(state.anchor.value?.x).toBe(6)
  expect(state.text.value).toBe('Original anchored question')
  expect(state.selectedId.value).toBeUndefined()
})

it('offers original public status recovery after refresh hides the already-applied reopen action', async () => {
  const { state } = setup(publicScope(), true, 't1')
  vi.mocked(publicReviewThreadsApi.detail).mockResolvedValue({
    ...thread(),
    state: 'resolved',
    canReopen: true,
  })
  await state.load()
  vi.mocked(publicReviewThreadsApi.status).mockRejectedValueOnce(new TypeError('unknown'))
  await state.status('open')
  const first = vi.mocked(publicReviewThreadsApi.status).mock.calls[0]![2]
  vi.mocked(publicReviewThreadsApi.detail).mockResolvedValue({
    ...thread(),
    state: 'open',
    configVersion: 3,
    canReopen: false,
  })
  await state.load()
  await state.retry()
  expect(vi.mocked(publicReviewThreadsApi.status).mock.calls[1]![2]).toEqual(first)
  expect(state.unknown.value).toBe(false)
})

it('keeps an explicit original-operation recovery action visible after later image edits without automatic writes', async () => {
  const { state } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Original reply'
  vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.reply).mock.calls[0]![2]
  const wrapper = feedbackDrawer(state)
  state.text.value = 'Later unsent draft'
  state.selectImage(file())
  await flushPromises()
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackResultUnknown)
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackRetryOriginalHint)
  expect(publicReviewThreadsApi.reply).toHaveBeenCalledTimes(1)
  await feedbackButton(wrapper, protoLocales.zh.feedbackRetryOriginal).trigger('click')
  await flushPromises()
  expect(vi.mocked(publicReviewThreadsApi.reply).mock.calls[1]![2]).toEqual(first)
  expect(state.text.value).toBe('Later unsent draft')
  expect(state.imageFile.value).toBeDefined()
  expect(wrapper.text()).not.toContain(protoLocales.zh.feedbackRetryOriginalHint)
})

it('shows a current invalid-image warning beside the retained unknown result instead of hiding either state', async () => {
  const { state } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Possibly committed reply'
  vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const wrapper = feedbackDrawer(state)
  state.selectImage(file('text/plain'))
  await flushPromises()
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackResultUnknown)
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackImageInvalid)
  expect(wrapper.text()).toContain(protoLocales.zh.feedbackRetryOriginal)
  expect(state.unknown.value).toBe(true)
})

it.each([
  [403, 'PROTOTYPE_HUB_REVIEW_SESSION_REQUIRED'],
  [429, undefined],
] as const)(
  'keeps the first unknown snapshot when its original retry is rejected by %s/%s',
  async (status, code) => {
    const { state, open, identity } = setup(publicScope(), true, 't1')
    await flushPromises()
    state.text.value = 'Original possibly committed reply'
    vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(new TypeError('unknown'))
    await state.send()
    const original = vi.mocked(publicReviewThreadsApi.reply).mock.calls[0]![2]
    state.text.value = 'Later unsent reply'
    vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(
      new ApiError('rejected retry', status, code),
    )
    await state.retry()
    expect(state.unknown.value).toBe(true)
    expect(state.text.value).toBe('Later unsent reply')
    open.value = false
    identity.value = { ...context(), session: null }
    identity.value = { ...context(), csrfToken: 'renewed' }
    open.value = true
    await flushPromises()
    expect(state.unknown.value).toBe(true)
    expect(state.notice.value).toBe(protoLocales.zh.feedbackResultUnknown)
    expect(publicReviewThreadsApi.reply).toHaveBeenCalledTimes(2)
    await state.retry()
    expect(vi.mocked(publicReviewThreadsApi.reply).mock.calls[2]![2]).toEqual(original)
    expect(state.text.value).toBe('Later unsent reply')
    expect(state.unknown.value).toBe(false)
  },
)

it('returns focus to the task heading if original recovery needs identity and its replacement action is disabled', async () => {
  const { state } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Possibly committed reply'
  vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const wrapper = feedbackDrawer(state)
  await flushPromises()
  const retry = feedbackButton(wrapper, protoLocales.zh.feedbackRetryOriginal)
  ;(retry.element as HTMLElement).focus()
  vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(
    new ApiError('expired', 403, 'PROTOTYPE_HUB_REVIEW_SESSION_REQUIRED'),
  )
  await retry.trigger('click')
  await flushPromises()
  expect(state.unknown.value).toBe(true)
  expect(state.authenticationRequired.value).toBe(true)
  expect(wrapper.get('.feedback-task-heading').element).toBe(document.activeElement)
  expect(
    feedbackButton(wrapper, protoLocales.zh.feedbackRetryOriginal).attributes('disabled'),
  ).toBeDefined()
})

it('clears the actual dispatched draft after a same-semantic normal retry with different surrounding whitespace', async () => {
  const { state } = setup(publicScope(), true, 't1')
  await flushPromises()
  state.text.value = 'Same semantic reply'
  vi.mocked(publicReviewThreadsApi.reply).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.reply).mock.calls[0]![2]
  state.text.value = '  Same semantic reply  '
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.reply).mock.calls[1]![2]).toEqual(first)
  expect(state.text.value).toBe('')
  expect(state.unknown.value).toBe(false)
  await state.send()
  expect(publicReviewThreadsApi.reply).toHaveBeenCalledTimes(2)
})

it('clears and selects a same-semantic normal create retry after the same anchor is captured as a new object', async () => {
  const { state } = setup()
  await flushPromises()
  state.text.value = 'Same position question'
  state.selectAnchor(anchorDraft)
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1]
  state.selectAnchor({ ...anchorDraft })
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[1]![1]).toEqual(first)
  expect(state.text.value).toBe('')
  expect(state.anchor.value).toBeUndefined()
  expect(state.selectedId.value).toBe('t1')
})

it('emits afterClose only when the drawer exit completes in its closed state', async () => {
  const { state } = setup(memberScope(), true, 't1')
  await flushPromises()
  const wrapper = feedbackDrawer(state)
  const drawer = wrapper.findComponent({ name: 'FeedbackDrawerStub' })
  drawer.vm.$emit('afterOpenChange', true)
  expect(wrapper.emitted('afterClose')).toBeUndefined()
  drawer.vm.$emit('afterOpenChange', false)
  expect(wrapper.emitted('afterClose')).toBeUndefined()
  await wrapper.setProps({ open: false })
  drawer.vm.$emit('afterOpenChange', false)
  expect(wrapper.emitted('afterClose')).toHaveLength(1)
})

const elementDraft: ReviewElementTarget = {
  space: 'frame-element-v1',
  frames: [{ elementId: 'embeddedPage', resourcePath: 'nested/child.html' }],
  elementId: 'submitAction',
  tagName: 'button',
  textHint: 'Send request',
  viewportWidth: 800,
  viewportHeight: 600,
}
it('replaces geometry with an isolated element snapshot and removes only position from the draft', async () => {
  const { state } = setup()
  await flushPromises()
  const image = file()
  state.text.value = 'Keep this question'
  state.selectImage(image)
  state.selectAnchor(anchorDraft)
  const source = structuredClone(elementDraft)
  state.selectElementTarget(source)
  source.frames[0]!.resourcePath = 'changed.html'
  expect(state.anchor.value).toBeUndefined()
  expect(state.elementTarget.value).toEqual(elementDraft)
  state.selectElementTarget({ ...elementDraft, elementId: '' })
  expect(state.elementTarget.value).toEqual(elementDraft)
  state.selectElementTarget()
  expect(state.elementTarget.value).toBeUndefined()
  expect(state.text.value).toBe('Keep this question')
  expect(state.imageFile.value).toBe(image)
  state.selectElementTarget(elementDraft)
  state.selectAnchor(anchorDraft)
  expect(state.elementTarget.value).toBeUndefined()
  expect(state.anchor.value).toEqual(anchorDraft)
})
it.each([false, true])(
  'keeps an unknown element %s-image create payload and key independent of the later draft',
  async (withImage) => {
    const { state, identity } = setup()
    await flushPromises()
    state.text.value = 'Original element question'
    const image = withImage ? file() : undefined
    if (image) state.selectImage(image)
    state.selectElementTarget(elementDraft)
    const api = withImage ? publicReviewThreadsApi.createImage : publicReviewThreadsApi.create
    vi.mocked(api).mockRejectedValueOnce(new TypeError('unknown'))
    await state.send()
    const first = vi.mocked(api).mock.calls[0]![1]
    expect(first.elementTarget).toEqual(elementDraft)
    expect(first).not.toHaveProperty('anchor')
    identity.value = undefined
    await flushPromises()
    expect(state.elementTarget.value).toEqual(elementDraft)
    identity.value = context()
    await flushPromises()
    state.selectElementTarget({ ...elementDraft, elementId: 'laterAction' })
    state.text.value = 'Later question'
    await state.retry()
    expect(vi.mocked(api).mock.calls[1]![1]).toEqual(first)
    expect(vi.mocked(api).mock.calls[1]![1].elementTarget).not.toBe(first.elementTarget)
    expect(state.elementTarget.value?.elementId).toBe('laterAction')
    expect(state.text.value).toBe('Later question')
    expect(state.imageFile.value).toBe(image)
    expect(state.selectedId.value).toBeUndefined()
  },
)
it('clears element positions on actor/page changes and never adds them to member top-level drafts', async () => {
  const { state, target, identity } = setup()
  await flushPromises()
  state.selectElementTarget(elementDraft)
  identity.value = { ...context(), session: { ...context().session!, guestId: 'other' } }
  await flushPromises()
  expect(state.elementTarget.value).toBeUndefined()
  state.selectElementTarget(elementDraft)
  target.value = { ...publicScope(), page: { ...page, pageId: 'other' } }
  await flushPromises()
  expect(state.elementTarget.value).toBeUndefined()
  const member = setup(memberScope()).state
  await flushPromises()
  member.selectElementTarget(elementDraft)
  expect(member.elementTarget.value).toBeUndefined()
})
it('offers element capture, replacement and removal while keeping the draft on capture cancellation', async () => {
  const { state } = setup()
  await flushPromises()
  state.text.value = 'Draft question'
  const wrapper = mount(ReviewThreadsDrawer, {
    props: { open: true, page, state },
    global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
  })
  wrappers.push(wrapper)
  expect(wrapper.find('.feedback-task-summary').exists()).toBe(false)
  expect(wrapper.get('label[for="review-feedback-text"]').text()).toBe(protoLocales.zh.feedbackNew)
  const button = () =>
    wrapper
      .findAll('button')
      .find(
        (b) =>
          b.text() === protoLocales.zh.elementSelect || b.text() === protoLocales.zh.elementReplace,
      )!
  await button().trigger('click')
  expect(wrapper.emitted('captureElement')).toHaveLength(1)
  state.selectElementTarget(elementDraft)
  await flushPromises()
  expect(button().text()).toBe(protoLocales.zh.elementReplace)
  await button().trigger('click')
  // Starting or cancelling runtime capture emits no replacement target to this state.
  expect(state.elementTarget.value).toEqual(elementDraft)
  expect(state.text.value).toBe('Draft question')
  const remove = wrapper.findAll('button').find((b) => b.text() === protoLocales.zh.anchorRemove)!
  await remove.trigger('click')
  expect(state.elementTarget.value).toBeUndefined()
  expect(state.text.value).toBe('Draft question')
})
it.each([publicScope, memberScope])(
  'locates a stored element in existing visitor/member detail without exposing capture editing',
  async (scope) => {
    const stored = { ...thread(), elementTarget: structuredClone(elementDraft) }
    for (const api of [publicReviewThreadsApi, reviewThreadsApi])
      vi.mocked(api.detail).mockResolvedValue(stored)
    const { state } = setup(scope())
    await flushPromises()
    state.choose(state.threads.value[0])
    await flushPromises()
    const wrapper = mount(ReviewThreadsDrawer, {
      props: { open: true, page, state },
      global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
    })
    wrappers.push(wrapper)
    const locate = wrapper
      .findAll('button')
      .find((b) => b.text() === protoLocales.zh.elementLocate)!
    expect(locate).toBeDefined()
    await locate.trigger('click')
    expect(wrapper.emitted('locateElement')?.[0]).toEqual([stored.elementTarget])
    expect(
      wrapper.findAll('button').some((button) => button.text() === protoLocales.zh.elementSelect),
    ).toBe(false)
  },
)

it('reuses a create key for an equivalent reselected element despite incoming property order', async () => {
  const { state } = setup()
  await flushPromises()
  state.text.value = 'Same element'
  state.selectElementTarget(elementDraft)
  vi.mocked(publicReviewThreadsApi.create).mockRejectedValueOnce(new TypeError('unknown'))
  await state.send()
  const first = vi.mocked(publicReviewThreadsApi.create).mock.calls[0]![1]
  state.selectElementTarget({
    viewportHeight: 600,
    textHint: 'Send request',
    tagName: 'button',
    frames: [{ resourcePath: 'nested/child.html', elementId: 'embeddedPage' }],
    space: 'frame-element-v1',
    viewportWidth: 800,
    elementId: 'submitAction',
  })
  await state.send()
  expect(vi.mocked(publicReviewThreadsApi.create).mock.calls[1]![1]).toEqual(first)
  expect(state.elementTarget.value).toBeUndefined()
  expect(state.selectedId.value).toBe('t1')
})

it('shows an identity origin failure without calling an unknown feedback policy disabled or allowing a write', async () => {
  const { state, identity } = setup()
  identity.value = undefined
  await flushPromises()
  state.text.value = 'Local draft retained for the visitor'
  const wrapper = mount(ReviewThreadsDrawer, {
    props: { open: true, page, state, identityFailure: protoLocales.zh.reviewOriginDenied },
    global: { plugins: [i18n], stubs: { ADrawer: { template: '<div><slot /></div>' } } },
  })
  wrappers.push(wrapper)
  expect(wrapper.text()).toContain(protoLocales.zh.reviewOriginDenied)
  expect(wrapper.text()).not.toContain(protoLocales.zh.feedbackDisabled)
  const submit = wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.feedbackSubmit)!
  expect(submit.attributes('disabled')).toBeDefined()
  expect(state.readable.value).toBe(false)
  expect(state.writable.value).toBe(false)
  await state.send()
  expect(publicReviewThreadsApi.create).not.toHaveBeenCalled()
  expect(state.text.value).toBe('Local draft retained for the visitor')
})
it('distinguishes a feedback origin failure from a disabled comments policy', async () => {
  vi.mocked(publicReviewThreadsApi.query).mockRejectedValueOnce(
    new ApiError('untrusted request headers', 403, 'PROTOTYPE_HUB_REVIEW_ORIGIN_DENIED'),
  )
  const { state } = setup()
  await flushPromises()
  expect(state.error.value).toBe(protoLocales.zh.reviewOriginDenied)
  expect(state.error.value).not.toBe(protoLocales.zh.feedbackDisabled)
  expect(state.error.value).not.toContain('headers')
})
