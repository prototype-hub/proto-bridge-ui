import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { Pagination, Select } from 'ant-design-vue'
import ProQuery from '@/shared/components/ProQuery.vue'
import SearchView from '@/modules/protohub-manager-ui/views/search/index.vue'
import { useSession } from '@/app/stores/session'
import { prototypeSearchApi } from '@/modules/protohub-manager-ui/api/search'
import { i18n } from '@/shared/i18n'
import { localeMessages } from '@/modules/authentication-manager-ui/locale-messages'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import type { PrototypeSearchPage } from '@/modules/protohub-manager-ui/types/search'
vi.mock('@/shared/api/query-history', () => ({
  queryHistory: vi.fn(async () => []),
  saveQueryHistory: vi.fn(),
  removeQueryHistory: vi.fn(),
}))
vi.mock('@/modules/protohub-manager-ui/api/search', () => ({
  prototypeSearchApi: { query: vi.fn() },
}))
const wrappers: VueWrapper[] = []
const result = (title = 'Previously submitted material'): PrototypeSearchPage => ({
  total: 60,
  pageIndex: 0,
  pageSize: 20,
  data: [
    {
      type: 'MATERIAL',
      sourceId: 'm1',
      projectId: 'p1',
      projectName: 'Project',
      versionId: 'v1',
      versionName: 'Version',
      revisionId: 'r1',
      revisionCreatedAt: 1,
      pageId: null,
      pagePath: null,
      threadId: null,
      title,
      snippet: 'old material keyword',
      matchField: 'title',
      visibility: null,
      materialType: 'document',
      updatedAt: 1,
    },
  ],
})
beforeEach(() => {
  vi.clearAllMocks()
  i18n.global.locale.value = 'zh'
  i18n.global.mergeLocaleMessage('zh', { ...localeMessages.zh, proto: protoLocales.zh })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }))
  vi.mocked(prototypeSearchApi.query).mockImplementation(async (query) => {
    const page = result()
    page.pageIndex = query.pageIndex
    page.pageSize = query.pageSize
    page.data[0]!.type = query.type
    page.data[0]!.pageId = query.type === 'MATERIAL' ? null : 'home'
    return page
  })
})
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount())
  vi.unstubAllGlobals()
})
async function setup() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const session = useSession()
  session.user = { id: 'u1', name: 'User', username: 'user' }
  session.permissions = new Set(['prototype-hub-version:query'])
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { name: 'PrototypeHub-search', path: '/search', component: { template: '<div />' } },
      {
        name: 'PrototypeHub-preview-window',
        path: '/preview/:projectId/:versionId',
        component: { template: '<div />' },
      },
    ],
  })
  await router.push('/search')
  const wrapper = mount(SearchView, { global: { plugins: [router, pinia, i18n] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}
function button(wrapper: VueWrapper, label: string) {
  return wrapper.findAll('button').find((b) => b.text().replace(/\s/g, '') === label)!
}
async function materialSearch(wrapper: VueWrapper) {
  wrapper.findComponent(Select).vm.$emit('update:value', 'MATERIAL')
  await flushPromises()
  await wrapper.get('input.query-value').setValue('old material keyword')
  await button(wrapper, '搜索').trigger('click')
  await flushPromises()
}
it('reset clears the submitted keyword, validation, page and results without searching the old keyword under the default type', async () => {
  const wrapper = await setup()
  await materialSearch(wrapper)
  expect(wrapper.text()).toContain('Previously submitted material')
  wrapper.findComponent(Pagination).vm.$emit('change', 3, 20)
  await flushPromises()
  expect(prototypeSearchApi.query).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'MATERIAL', pageIndex: 2 }),
    expect.anything(),
  )
  const calls = vi.mocked(prototypeSearchApi.query).mock.calls.length
  await button(wrapper, '重置').trigger('click')
  await flushPromises()
  expect((wrapper.get('input.query-value').element as HTMLInputElement).value).toBe('')
  expect(wrapper.find('.search-invalid').exists()).toBe(false)
  expect(wrapper.find('.search-submitted').exists()).toBe(false)
  expect(wrapper.find('.search-result-list').exists()).toBe(false)
  expect(wrapper.find('.search-pagination').exists()).toBe(false)
  expect(wrapper.text()).toContain(protoLocales.zh.searchStart)
  expect(wrapper.findComponent(Select).props('value')).toBe('MATERIAL')
  expect(prototypeSearchApi.query).toHaveBeenCalledTimes(calls)
  await wrapper.get('input.query-value').setValue('new copy keyword')
  await button(wrapper, '搜索').trigger('click')
  await flushPromises()
  expect(prototypeSearchApi.query).toHaveBeenLastCalledWith(
    expect.objectContaining({
      type: 'MATERIAL',
      terms: [{ column: 'fileName', termType: 'like', value: '%new copy keyword%' }],
      pageIndex: 0,
    }),
    expect.anything(),
  )
})
it('blocks editing during a pending read and aborts it when the search page unmounts', async () => {
  let finish!: (value: PrototypeSearchPage) => void
  vi.mocked(prototypeSearchApi.query).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const wrapper = await setup()
  await materialSearch(wrapper)
  const signal = vi.mocked(prototypeSearchApi.query).mock.calls[0]![1]!.signal!
  expect(wrapper.findComponent(ProQuery).props('loading')).toBe(true)
  expect(button(wrapper, '重置').attributes('disabled')).toBeDefined()
  wrapper.unmount()
  expect(signal.aborted).toBe(true)
  expect(prototypeSearchApi.query).toHaveBeenCalledTimes(1)
  finish(result('Late old result'))
  await flushPromises()
})
it('ordinary empty Search still validates and does not become Reset', async () => {
  const wrapper = await setup()
  await materialSearch(wrapper)
  const calls = vi.mocked(prototypeSearchApi.query).mock.calls.length
  await wrapper.get('input.query-value').setValue('')
  await button(wrapper, '搜索').trigger('click')
  await flushPromises()
  expect(wrapper.get('.search-invalid').text()).toBe(protoLocales.zh.searchInvalidQuery)
  expect(wrapper.text()).toContain('Previously submitted material')
  expect(wrapper.find('.search-result-list').exists()).toBe(true)
  expect(wrapper.findComponent(Select).props('value')).toBe('MATERIAL')
  expect(prototypeSearchApi.query).toHaveBeenCalledTimes(calls)
})

it('keeps grouped source conditions intact when the page submits the shared query editor', async () => {
  const wrapper = await setup()
  const terms = [
    {
      terms: [
        { column: 'text', termType: 'like', value: '%Privacy%' },
        { type: 'or', column: 'businessTerm', termType: 'eq', value: 'Privacy' },
      ],
    },
    { type: 'and', terms: [{ column: 'pagePath', termType: 'like', value: '%Home%' }] },
  ]
  wrapper.findComponent(ProQuery).vm.$emit('search', { terms })
  await flushPromises()
  expect(prototypeSearchApi.query).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'COPY', terms, pageIndex: 0 }),
    expect.anything(),
  )
  expect(wrapper.findComponent(Select).props('options')).toEqual([
    { value: 'COPY', label: protoLocales.zh.searchCOPY },
    { value: 'MATERIAL', label: protoLocales.zh.searchMATERIAL },
    { value: 'FEEDBACK', label: protoLocales.zh.searchFEEDBACK },
  ])
})
