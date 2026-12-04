import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { Select } from 'ant-design-vue'
import ProjectDialog from '@/modules/protohub-manager-ui/views/project/components/ProjectDialog.vue'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { extensions } from '@/app/modules/extensions'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn(), onBeforeRouteUpdate: vi.fn() }))
vi.mock('@/modules/protohub-manager-ui/api', () => ({ projectsApi: { types: vi.fn() } }))
const initial = [...extensions.projectTypes]
const wrappers: VueWrapper[] = []
beforeEach(() => {
  vi.clearAllMocks()
  extensions.projectTypes.splice(0, extensions.projectTypes.length, {
    value: 'example',
    labelKey: 'example.label',
    memberViewer: {},
    publicViewer: {},
    importFile: {
      accept: '.example',
      hintKey: 'example.hint',
      errorKey: 'example.error',
      validate: () => true,
    },
  })
  vi.mocked(projectsApi.types).mockResolvedValue([
    { value: 'prototype', labelKey: 'proto.projectTypePrototype', available: true },
    { value: 'example', labelKey: 'example.label', available: true },
    { value: 'server-only', labelKey: 'missing', available: true },
  ])
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh, example: { label: 'Example' } })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }))
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  extensions.projectTypes.splice(0, extensions.projectTypes.length, ...initial)
  vi.unstubAllGlobals()
})
function render(editing = false) {
  const wrapper = mount(ProjectDialog, {
    props: {
      open: true,
      editing,
      form: { name: 'Project', ...(editing ? { projectType: 'example' } : {}) },
    },
    global: {
      plugins: [i18n],
      stubs: {
        FormModal: {
          emits: ['submit'],
          template: `<div><slot /><button @click="$emit('submit')">save</button></div>`,
        },
        AFormItem: { template: '<div><slot /></div>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
it('requires an explicit available type on a new project and submits the selected type', async () => {
  const wrapper = render()
  await flushPromises()
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('save')).toBeUndefined()
  const select = wrapper.getComponent(Select)
  expect(select.props('options')).toEqual([
    { value: 'prototype', label: protoLocales.zh.projectTypePrototype },
    { value: 'example', label: 'Example' },
  ])
  select.vm.$emit('update:value', 'example')
  await flushPromises()
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
    projectType: 'example',
    name: 'Project',
  })
})
it('locks the existing type during metadata editing without querying the creation catalog', async () => {
  const wrapper = render(true)
  await flushPromises()
  expect(wrapper.findComponent(Select).exists()).toBe(false)
  expect(wrapper.find('input[disabled]').exists()).toBe(true)
  expect(projectsApi.types).not.toHaveBeenCalled()
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({ projectType: 'example' })
})
