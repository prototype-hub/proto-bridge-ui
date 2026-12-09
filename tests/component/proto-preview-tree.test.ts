import { afterEach, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import PageTree from '@/modules/protohub-manager-ui/components/PageTree.vue'

const wrappers: ReturnType<typeof mount>[] = []
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()))
const i18n = createI18n({
  legacy: false,
  locale: 'en',
  messages: {
    en: {
      common: { empty: 'No pages' },
      proto: { searchPages: 'Find page', noPageMatches: 'No matches; current page retained' },
    },
  },
})

it('toggles an initially expanded folder by its title while preserving nested page selection and source order', async () => {
  const wrapper = mount(PageTree, {
    props: {
      pages: [
        {
          name: '业务目录',
          folder: true,
          children: [
            { name: '总览', path: 'z.html', children: [{ name: '子页', path: 'child.html' }] },
            { name: '详情', path: 'a.html' },
          ],
        },
      ],
      selected: 'z.html',
    },
    global: { plugins: [i18n] },
  })
  wrappers.push(wrapper)
  const folder = wrapper.get('button.tree-folder')
  expect(wrapper.find('.pro-query').exists()).toBe(false)
  expect(folder.attributes('aria-expanded')).toBe('true')
  expect(wrapper.findAll('.tree-page').map((node) => node.text())).toEqual(['总览', '子页', '详情'])
  await folder.trigger('click')
  expect(folder.attributes('aria-expanded')).toBe('false')
  await expect
    .poll(() => wrapper.find('.tree-page').exists() && wrapper.find('.tree-page').isVisible())
    .toBe(false)
  expect(wrapper.emitted('select')).toBeUndefined()
  await folder.trigger('click')
  await wrapper.findAll('.tree-page')[1].trigger('click')
  expect(wrapper.emitted('select')).toEqual([['child.html']])
  expect(wrapper.findAll('.anticon-folder')).toHaveLength(1)
  expect(wrapper.findAll('.anticon-file')).toHaveLength(3)
})

it('keeps duplicate page links as distinct selectable labels and does not turn empty folders into pages', async () => {
  const wrapper = mount(PageTree, {
    props: {
      pages: [
        { name: '原页面', path: 'same.html' },
        { name: '别名页面', path: 'same.html' },
        { name: '空目录', folder: true, path: 'same.html' },
      ],
      selected: 'same.html',
    },
    global: { plugins: [i18n] },
  })
  wrappers.push(wrapper)
  await wrapper.findAll('.tree-page')[1].trigger('click')
  expect(wrapper.emitted('select')).toEqual([
    ['same.html', undefined, { name: '别名页面', path: 'same.html' }],
  ])
  expect(wrapper.get('.ant-tree-node-selected .tree-page').text()).toBe('别名页面')
  await wrapper.setProps({ selected: 'other.html' })
  expect(wrapper.find('.ant-tree-node-selected').exists()).toBe(false)
  await wrapper.get('button.tree-folder').trigger('click')
  expect(wrapper.emitted('select')).toHaveLength(1)
})

it('submits a case-sensitive SQL query over names and paths, retains the active page and opens its ancestors on route selection', async () => {
  const wrapper = mount(PageTree, {
    props: {
      pages: [
        {
          name: 'Group',
          folder: true,
          children: [
            { name: 'Home', path: 'home.html', pageId: 'home' },
            { name: 'Details', path: 'nested/DETAIL.html', pageId: 'detail' },
          ],
        },
      ],
      selected: 'home.html',
      selectedId: 'home',
    },
    global: { plugins: [i18n] },
  })
  wrappers.push(wrapper)
  const input = wrapper.get('input[type="search"]')
  await input.setValue('nested/DETAIL')
  await input.trigger('keydown', { key: 'Enter', keyCode: 13 })
  expect(wrapper.findAll('.tree-page').map((node) => node.text())).toEqual(['Home', 'Details'])
  await input.setValue('.*')
  await input.trigger('keydown', { key: 'Enter', keyCode: 13 })
  expect(wrapper.text()).toContain('No matches')
  expect(wrapper.findAll('.tree-page').map((node) => node.text())).toEqual(['Home'])
  await input.setValue('')
  await input.trigger('keydown', { key: 'Enter', keyCode: 13 })
  await wrapper.get('button.tree-folder').trigger('click')
  expect(wrapper.get('button.tree-folder').attributes('aria-expanded')).toBe('false')
  await wrapper.setProps({ selected: 'nested/DETAIL.html', selectedId: 'detail' })
  expect(wrapper.get('button.tree-folder').attributes('aria-expanded')).toBe('true')
  expect(wrapper.get('.ant-tree-node-selected .tree-page').text()).toBe('Details')
})

it('keeps filtered folder state and aria expansion synchronized while allowing the user to collapse matches', async () => {
  const wrapper = mount(PageTree, {
    props: {
      pages: [
        {
          name: 'Group',
          folder: true,
          children: [{ name: 'Details', path: 'detail.html', pageId: 'detail' }],
        },
      ],
    },
    // Real transition callbacks settle Ant Tree's motion state when filtering immediately after collapse.
    global: { plugins: [i18n], stubs: { transition: false } },
  })
  wrappers.push(wrapper)
  const folder = wrapper.get('button.tree-folder')
  await folder.trigger('click')
  expect(folder.attributes('aria-expanded')).toBe('false')
  await wrapper.get('input[type="search"]').setValue('Details')
  await wrapper.get('input[type="search"]').trigger('keydown', { key: 'Enter', keyCode: 13 })
  expect(folder.attributes('aria-expanded')).toBe('true')
  await expect.poll(() => wrapper.get('.tree-page').isVisible()).toBe(true)
  await folder.trigger('click')
  expect(folder.attributes('aria-expanded')).toBe('false')
  await expect
    .poll(() => wrapper.find('.tree-page').exists() && wrapper.find('.tree-page').isVisible())
    .toBe(false)
  await folder.trigger('click')
  expect(folder.attributes('aria-expanded')).toBe('true')
  await expect.poll(() => wrapper.get('.tree-page').isVisible()).toBe(true)
  await wrapper.get('input[type="search"]').setValue('')
  await wrapper.get('input[type="search"]').trigger('keydown', { key: 'Enter', keyCode: 13 })
  expect(folder.attributes('aria-expanded')).toBe('false')
})

it('keeps a stable page selected until its parent accepts navigation and allows the same canceled target again', async () => {
  const wrapper = mount(PageTree, {
    props: {
      pages: [
        { name: 'Home', path: 'home.html', pageId: 'home' },
        { name: 'Detail', path: 'detail.html', pageId: 'detail' },
      ],
      selected: 'home.html',
      selectedId: 'home',
    },
    global: { plugins: [i18n] },
  })
  wrappers.push(wrapper)
  await wrapper.findAll('.tree-page')[1].trigger('click')
  expect(wrapper.get('.ant-tree-node-selected .tree-page').text()).toBe('Home')
  await wrapper.findAll('.tree-page')[1].trigger('click')
  expect(wrapper.emitted('select')).toEqual([
    ['detail.html', 'detail'],
    ['detail.html', 'detail'],
  ])
  await wrapper.setProps({ selected: 'detail.html', selectedId: 'detail' })
  expect(wrapper.get('.ant-tree-node-selected .tree-page').text()).toBe('Detail')
})
