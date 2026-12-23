import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { extensions, type ProjectContentType } from '@/app/modules/extensions'
import { createMemoryHistory, createRouter } from 'vue-router'
import { projectTestPinia } from '../fixtures/project-session'
import { usePrototypeList } from '@/modules/protohub-manager-ui/views/project/hooks/usePrototypeList'
import { useProjectDetail } from '@/modules/protohub-manager-ui/views/project/hooks/useProjectDetail'
import { request } from '@/shared/api/client'
import type { PageResult, RequestOptions } from '@/shared/api/types'
import type { PrototypeListQuery, Project, Version } from '@/modules/protohub-manager-ui/types'
import { permissionKey } from '@/shared/auth/provider'
import { ownerProjectAccess } from '../fixtures/project-access'

vi.mock('@/shared/api/client', () => ({
  request: { get: vi.fn(), post: vi.fn(), put: vi.fn(), remove: vi.fn() },
}))
vi.mock('@/shared/api/public-client', () => ({ publicRequest: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/shared/utils/feedback', () => ({ saved: vi.fn(), deleted: vi.fn() }))

const wrappers: VueWrapper[] = []
const pageResult = <T>(data: T[], total = data.length): PageResult<T> => ({
  data,
  total,
  pageIndex: 0,
  pageSize: 20,
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
function renderList(
  fetcher: (query: PrototypeListQuery, options: RequestOptions) => Promise<PageResult<string>>,
  canLoad: () => boolean = () => true,
) {
  let list!: ReturnType<typeof usePrototypeList<string>>
  const wrapper = mount(
    defineComponent({
      setup() {
        list = usePrototypeList(fetcher, undefined, canLoad)
        return () => h('div')
      },
    }),
  )
  wrappers.push(wrapper)
  return { list, wrapper }
}
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.resetAllMocks()
})
it('keeps mounted project state and query unchanged while organization recovery protects reloads', async () => {
  let allowed = true
  const fetcher = vi.fn(async () => pageResult(['project'], 30))
  const { list } = renderList(fetcher, () => allowed)
  await list.resource.load()
  allowed = false
  list.keyword.value = 'draft search'
  await list.search()
  await list.reset()
  await list.changeSort('name:asc')
  await list.page(2, 10)
  await list.resource.load()
  expect(fetcher).toHaveBeenCalledOnce()
  expect(list.resource.data.value).toEqual(['project'])
  expect(list.pagination).toMatchObject({ current: 1, pageSize: 20, total: 30 })
  expect(list.sort.value).toBe('createTime:desc')
  expect(list.keyword.value).toBe('draft search')
  allowed = true
  await list.resource.load()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('keeps a cloned recursive query through paging and sorting without flattening it to a keyword', async () => {
  const fetcher = vi.fn(async () => pageResult(['match'], 45))
  const { list } = renderList(fetcher)
  const query = {
    terms: [
      { terms: [{ column: 'name', termType: 'eq', value: 'one' }] },
      { type: 'or' as const, terms: [{ column: 'name', termType: 'eq', value: 'two' }] },
    ],
  }
  await list.search(query)
  query.terms[0]!.terms[0]!.value = 'changed draft'
  await list.page(2, 20)
  await list.changeSort('name:asc')
  for (const [input] of fetcher.mock.calls as unknown as [PrototypeListQuery][]) {
    expect(input.keyword).toBeUndefined()
    expect(input.terms).toEqual([
      { terms: [{ column: 'name', termType: 'eq', value: 'one' }] },
      { type: 'or', terms: [{ column: 'name', termType: 'eq', value: 'two' }] },
    ])
  }
  list.resetScope()
  await list.resource.load()
  expect((fetcher.mock.calls.at(-1) as unknown as [PrototypeListQuery])[0].terms).toBeUndefined()
})

it('submits trimmed literal names only on search, resetting page and preserving the selected sort', async () => {
  const fetcher = vi.fn<
    (query: PrototypeListQuery, options: RequestOptions) => Promise<PageResult<string>>
  >(async () => pageResult(['first'], 45))
  const { list } = renderList(fetcher)
  await list.resource.load()
  expect(fetcher.mock.calls[0][0]).toMatchObject({
    pageIndex: 0,
    pageSize: 20,
    sortBy: 'createTime',
    sortOrder: 'desc',
  })
  list.keyword.value = '  100%_\\中文  '
  expect(fetcher).toHaveBeenCalledTimes(1)
  await list.page(3, 20)
  await list.changeSort('name:asc')
  expect(list.pagination.current).toBe(1)
  await list.page(2, 20)
  await list.search()
  expect(fetcher.mock.calls.at(-1)?.[0]).toEqual({
    pageIndex: 0,
    pageSize: 20,
    keyword: '100%_\\中文',
    sortBy: 'name',
    sortOrder: 'asc',
  })
  await list.page(2, 50)
  expect(list.pagination.current).toBe(1)
  await list.resource.load()
  expect(fetcher.mock.calls.at(-1)?.[0]).toMatchObject({ keyword: '100%_\\中文', pageSize: 50 })
  await list.reset()
  expect(list.keyword.value).toBe('')
  expect(fetcher.mock.calls.at(-1)?.[0].keyword).toBeUndefined()
})

it('aborts earlier queries and clears rows/count immediately while ignoring a late response', async () => {
  const old = deferred<PageResult<string>>()
  const fetcher = vi
    .fn<(query: PrototypeListQuery, options: RequestOptions) => Promise<PageResult<string>>>()
    .mockResolvedValueOnce(pageResult(['visible'], 41))
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(pageResult(['new'], 1))
  const { list } = renderList(fetcher)
  await list.resource.load()
  const loading = list.page(2, 20)
  const signal = fetcher.mock.calls[1][1].signal as AbortSignal
  expect(list.resource.data.value).toEqual([])
  expect(list.pagination.total).toBe(0)
  list.keyword.value = 'new'
  await list.search()
  expect(signal.aborted).toBe(true)
  old.resolve(pageResult(['private old'], 95))
  await loading
  expect(list.resource.data.value).toEqual(['new'])
  expect(list.pagination.total).toBe(1)
  expect(list.pagination.current).toBe(1)
})

it('clamps a deleted final page and requeries once while retaining its keyword and stable sort', async () => {
  const fetcher = vi
    .fn<(query: PrototypeListQuery, options: RequestOptions) => Promise<PageResult<string>>>()
    .mockResolvedValueOnce(pageResult(['last'], 21))
    .mockResolvedValueOnce(pageResult([], 20))
    .mockResolvedValueOnce(pageResult(['remaining'], 20))
  const { list } = renderList(fetcher)
  list.keyword.value = 'match'
  await list.search()
  await list.page(2, 20)
  expect(fetcher.mock.calls.slice(-2).map(([query]) => query.pageIndex)).toEqual([1, 0])
  expect(fetcher.mock.calls.at(-1)?.[0]).toMatchObject({
    keyword: 'match',
    sortBy: 'createTime',
    sortOrder: 'desc',
  })
  expect(list.pagination.current).toBe(1)
  expect(list.pagination.total).toBe(20)
  expect(list.resource.data.value).toEqual(['remaining'])
})

it('keeps failed refreshes empty and aborts in-flight data when its owner unmounts', async () => {
  const failure = deferred<PageResult<string>>()
  const pending = deferred<PageResult<string>>()
  const fetcher = vi
    .fn<(query: PrototypeListQuery, options: RequestOptions) => Promise<PageResult<string>>>()
    .mockResolvedValueOnce(pageResult(['old'], 5))
    .mockReturnValueOnce(failure.promise)
    .mockReturnValueOnce(pending.promise)
  const { list, wrapper } = renderList(fetcher)
  await list.resource.load()
  const refreshing = list.resource.load()
  expect(list.resource.loading.value).toBe(true)
  expect(list.resource.data.value).toEqual(['old'])
  expect(list.pagination.total).toBe(5)
  failure.reject(new Error('Denied'))
  await refreshing
  expect(list.resource.error.value).toBe('Denied')
  expect(list.resource.data.value).toEqual([])
  expect(list.pagination.total).toBe(0)
  const loading = list.resource.load()
  const signal = fetcher.mock.calls.at(-1)![1].signal as AbortSignal
  wrapper.unmount()
  expect(signal.aborted).toBe(true)
  pending.resolve(pageResult(['late'], 5))
  await loading
  expect(list.resource.data.value).toEqual([])
  expect(list.pagination.total).toBe(0)
})

it('clears and aborts a retained refresh immediately when its actor or parent scope resets', async () => {
  const pending = deferred<PageResult<string>>()
  const fetcher = vi
    .fn<(query: PrototypeListQuery, options: RequestOptions) => Promise<PageResult<string>>>()
    .mockResolvedValueOnce(pageResult(['old'], 5))
    .mockReturnValueOnce(pending.promise)
  const { list } = renderList(fetcher)
  await list.resource.load()
  const refreshing = list.resource.load()
  const signal = fetcher.mock.calls[1][1].signal as AbortSignal
  expect(list.resource.data.value).toEqual(['old'])
  list.resetScope()
  expect(signal.aborted).toBe(true)
  expect(list.resource.loading.value).toBe(false)
  expect(list.resource.data.value).toEqual([])
  expect(list.pagination.total).toBe(0)
  pending.resolve(pageResult(['private old'], 95))
  await refreshing
  expect(list.resource.data.value).toEqual([])
  expect(list.pagination.total).toBe(0)
})

it('retains same-project content during refresh, blocks stale row actions and clears it on failure', async () => {
  const project: Project = {
    id: 'p1',
    name: 'Original',
    createdBy: 'owner',
    createdAt: 1,
    updatedAt: 1,
    ...ownerProjectAccess,
  }
  const version = { id: 'v1', projectId: 'p1' } as Version
  vi.mocked(request.get).mockResolvedValue({ success: true, status: 200, result: project })
  vi.mocked(request.post).mockResolvedValue({
    success: true,
    status: 200,
    result: pageResult([version]),
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/projects/:id', component: { render: () => h('div') } }],
  })
  await router.push('/projects/p1')
  let state!: ReturnType<typeof useProjectDetail>
  wrappers.push(
    mount(
      defineComponent({
        setup() {
          state = useProjectDetail()
          return () => h('div')
        },
      }),
      {
        global: {
          plugins: [router, projectTestPinia()],
          provide: { [permissionKey]: { can: () => true } },
        },
      },
    ),
  )
  await flushPromises()
  const pending = deferred<{ success: boolean; status: number; result: Project }>()
  vi.mocked(request.get).mockReturnValueOnce(pending.promise)
  const refreshing = state.resource.load()
  expect(state.resource.data.value.project?.name).toBe('Original')
  expect(state.resource.data.value.versions).toEqual([version])
  state.upload(version)
  expect(state.uploadOpen.value).toBe(false)
  pending.resolve({ success: true, status: 200, result: { ...project, name: 'Updated' } })
  await refreshing
  expect(state.resource.data.value.project?.name).toBe('Updated')
  vi.mocked(request.get).mockRejectedValueOnce(new Error('Denied'))
  await state.resource.load()
  expect(state.resource.data.value.project).toBeUndefined()
  expect(state.resource.data.value.versions).toEqual([])
  expect(state.pagination.total).toBe(0)
})

it('isolates a late paged version response after changing parent project and resets all list controls', async () => {
  const project = (id: string): Project => ({
    id,
    name: id,
    createdBy: 'owner',
    createdAt: 1,
    updatedAt: 1,
    ...ownerProjectAccess,
  })
  const pending = deferred<{ success: boolean; status: number; result: PageResult<Version> }>()
  vi.mocked(request.get).mockImplementation(async (url) => ({
    success: true,
    status: 200,
    result: url.endsWith('_usage')
      ? { projectId: 'p2', versions: {} }
      : project(url.split('/').at(-1)!),
  }))
  vi.mocked(request.post)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue({
      success: true,
      status: 200,
      result: pageResult([{ id: 'v2', projectId: 'p2' } as Version]),
    })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/projects/:id', component: { render: () => h('div') } }],
  })
  await router.push('/projects/p1')
  let state!: ReturnType<typeof useProjectDetail>
  wrappers.push(
    mount(
      defineComponent({
        setup() {
          state = useProjectDetail()
          return () => h('div')
        },
      }),
      {
        global: {
          plugins: [router, projectTestPinia()],
          provide: { [permissionKey]: { can: () => true } },
        },
      },
    ),
  )
  await flushPromises()
  const signal = vi.mocked(request.post).mock.calls[0][2]!.signal as AbortSignal
  state.search.value = 'old draft'
  state.pagination.current = 3
  state.sort.value = 'name:desc'
  state.membersOpen.value = true
  await router.push('/projects/p2')
  expect(signal.aborted).toBe(true)
  expect(state.resource.data.value.project).toBeUndefined()
  expect(state.pagination.total).toBe(0)
  expect(state.membersOpen.value).toBe(false)
  await flushPromises()
  expect(state.search.value).toBe('')
  expect(state.sort.value).toBe('createTime:desc')
  pending.resolve({
    success: true,
    status: 200,
    result: pageResult([{ id: 'v1', projectId: 'p1' } as Version], 99),
  })
  await flushPromises()
  expect(state.resource.data.value.project?.id).toBe('p2')
  expect(state.resource.data.value.versions.map((version) => version.id)).toEqual(['v2'])
  expect(state.pagination.total).toBe(1)
})

it('scopes extension pages, creation and stale responses to the active folder and grant', async () => {
  const folders = [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B', parentId: 'a' },
  ]
  const file = { id: 'file', projectId: 'p1' } as Version
  const pending = deferred<{ folders: typeof folders; files: PageResult<Version> }>()
  const query = vi
    .fn<NonNullable<ProjectContentType['directory']>['query']>()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue({ folders, files: pageResult([file]) })
  const type = {
    value: 'library',
    labelKey: 'library',
    memberViewer: {},
    publicViewer: {},
    directory: { panel: {}, fileAction: {}, query },
  }
  extensions.projectTypes.push(type)
  try {
    const read = ref(true)
    const write = ref(true)
    const prototypeRead = ref(true)
    vi.mocked(request.get).mockImplementation(async (url) => ({
      success: true,
      status: 200,
      result: url.endsWith('_usage')
        ? { versions: { canCreate: true } }
        : { id: 'p1', projectType: type.value, ...ownerProjectAccess },
    }))
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/projects/:id', component: { render: () => h('div') } }],
    })
    await router.push('/projects/p1?folder=a&focus=keep')
    let state!: ReturnType<typeof useProjectDetail>
    wrappers.push(
      mount(
        {
          setup() {
            state = useProjectDetail()
            return () => h('div')
          },
        },
        {
          global: {
            plugins: [router, projectTestPinia()],
            provide: {
              [permissionKey]: {
                can: (key: string) => {
                  if (key === 'prototype-hub-library-version:query') return read.value
                  if (key === 'prototype-hub-version:query') return prototypeRead.value
                  return !key.endsWith(':save') || write.value
                },
              },
            },
          },
        },
      ),
    )
    await flushPromises()
    expect(query.mock.calls[0].slice(0, 2)).toEqual(['p1', 'a'])
    state.pagination.current = 3
    state.search.value = 'old'
    await state.openFolder('b')
    await flushPromises()
    expect(query.mock.calls[0][3].signal?.aborted).toBe(true)
    expect(router.currentRoute.value.query).toEqual({ folder: 'b', focus: 'keep' })
    expect(query.mock.calls[1][2]).toMatchObject({ pageIndex: 0, keyword: undefined })
    pending.resolve({ folders: [], files: pageResult([]) })
    await flushPromises()
    expect(state.resource.data.value.versions).toEqual([file])
    state.upload(undefined, true)
    expect(state.uploadContext.value).toMatchObject({ folder: folders[1], importing: true })
    expect(state.uploadOpen.value).toBe(true)
    state.membersOpen.value = true
    write.value = false
    expect(state.uploadOpen.value).toBe(false)
    expect(state.membersOpen.value).toBe(false)
    prototypeRead.value = false
    await flushPromises()
    expect(state.resource.data.value.versions).toEqual([file])
    expect(state.folders.value).toEqual(folders)
    expect(query).toHaveBeenCalledTimes(2)
    await state.openFolder()
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ focus: 'keep' })
    expect(query.mock.calls.at(-1)![1]).toBeUndefined()
    read.value = false
    expect(state.folders.value).toEqual([])
    expect(state.resource.data.value.versions).toEqual([])
    await flushPromises()
    expect(query).toHaveBeenCalledTimes(3)
    expect(request.post).not.toHaveBeenCalled()
  } finally {
    extensions.projectTypes.splice(extensions.projectTypes.indexOf(type), 1)
  }
})
