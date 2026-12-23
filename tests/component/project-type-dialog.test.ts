import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { Select } from 'ant-design-vue'
import ProjectDialog from '@/modules/protohub-manager-ui/views/project/components/ProjectDialog.vue'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { extensions } from '@/app/modules/extensions'
import { permissionKey } from '@/shared/auth/provider'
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
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:cover-draft')
      static revokeObjectURL = vi.fn()
    },
  )
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  extensions.projectTypes.splice(0, extensions.projectTypes.length, ...initial)
  vi.unstubAllGlobals()
})
function render(editing = false, can: (key: string) => boolean = () => true) {
  const wrapper = mount(ProjectDialog, {
    props: {
      open: true,
      editing,
      form: { name: 'Project', ...(editing ? { projectType: 'example' } : {}) },
    },
    global: {
      plugins: [i18n],
      provide: { [permissionKey]: { can } },
      stubs: {
        FormModal: {
          emits: ['submit'],
          template: `<div><slot /><button data-test="save" @click="$emit('submit')">save</button></div>`,
        },
        AFormItem: { template: '<div><slot /></div>' },
        ProjectCover: { template: '<span data-test="existing-cover" />' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
it('requires an explicit available type on a new project and submits the selected type', async () => {
  const wrapper = render()
  await flushPromises()
  await wrapper.get('[data-test="save"]').trigger('click')
  expect(wrapper.emitted('save')).toBeUndefined()
  const select = wrapper.getComponent(Select)
  expect(select.props('options')).toEqual([
    { value: 'prototype', label: protoLocales.zh.projectTypePrototype },
    { value: 'example', label: 'Example' },
  ])
  select.vm.$emit('update:value', 'example')
  await flushPromises()
  await wrapper.get('[data-test="save"]').trigger('click')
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
  await wrapper.get('[data-test="save"]').trigger('click')
  expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({ projectType: 'example' })
})

it('keeps a selected cover local until save, validates its type and releases its preview on close', async () => {
  const wrapper = render(true)
  const input = wrapper.get('input[type="file"]')
  const file = new File(['png'], 'cover.png', { type: 'image/png' })
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  await input.trigger('change')
  expect(wrapper.get('.cover-draft-preview').attributes('src')).toBe('blob:cover-draft')
  expect(wrapper.emitted('save')).toBeUndefined()
  await wrapper.get('[data-test="save"]').trigger('click')
  expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({ coverFile: file })
  Object.defineProperty(input.element, 'files', {
    configurable: true,
    value: [new File(['svg'], 'unsafe.svg', { type: 'image/svg+xml' })],
  })
  await input.trigger('change')
  expect(wrapper.get('[role="alert"]').text()).toBe(protoLocales.zh.coverInvalid)
  expect(wrapper.find('.cover-draft-preview').exists()).toBe(true)
  await wrapper.setProps({ open: false })
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-draft')
})

it('marks cover removal for saving without writing while the editor is open', async () => {
  const wrapper = render(true)
  await wrapper.setProps({
    open: false,
    form: { name: 'Project', projectType: 'example', cover: 'https://images.example/cover.png' },
  })
  await wrapper.setProps({ open: true })
  const remove = wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.coverRemove)!
  await remove.trigger('click')
  expect(wrapper.find('[data-test="existing-cover"]').exists()).toBe(false)
  expect(wrapper.emitted('save')).toBeUndefined()
  await wrapper.get('[data-test="save"]').trigger('click')
  expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({ removeCover: true })
})

it('preserves explicit removal after an unconfirmed first cover upload when the initial cover was empty', async () => {
  const wrapper = render(true)
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', {
    value: [new File(['png'], 'cover.png', { type: 'image/png' })],
  })
  await input.trigger('change')
  await wrapper.get('[data-test="save"]').trigger('click')
  const remove = wrapper
    .findAll('button')
    .find((button) => button.text() === protoLocales.zh.coverRemove)!
  await remove.trigger('click')
  await wrapper.get('[data-test="save"]').trigger('click')
  expect(wrapper.emitted('save')?.[1]?.[0]).toMatchObject({ removeCover: true })
  expect(wrapper.emitted('save')?.[1]?.[0]).not.toHaveProperty('coverFile')
})
