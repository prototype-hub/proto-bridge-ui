import { afterEach, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { Input, Select, Button } from 'ant-design-vue'
import { h } from 'vue'
import ProQuery from '@/shared/components/ProQuery.vue'
import HelpTooltip from '@/shared/components/HelpTooltip.vue'
import { i18n } from '@/shared/i18n'
const wrappers: VueWrapper[] = []
afterEach(() => wrappers.splice(0).forEach((w) => w.unmount()))
function fixed(props: Record<string, unknown> = {}, slots = {}) {
  const w = mount(ProQuery, {
    props: {
      fixed: true,
      target: 'fixed-test',
      fields: [{ key: 'name', label: 'common.name', termType: 'eq', operators: ['eq'] }],
      ...props,
    },
    slots,
    global: { plugins: [i18n], stubs: { QueryHistory: true } },
  })
  wrappers.push(w)
  return w
}
it('keeps constrained field and operator immutable while emitting literal values, and clears all terms on reset', async () => {
  const w = fixed({ values: { name: '100%_*' } })
  await flushPromises()
  expect(w.findAllComponents(Select).every((s) => s.props('disabled'))).toBe(true)
  w.findComponent(Input).vm.$emit('update:value', 'quoted % value')
  await flushPromises()
  expect(w.emitted('update:values')?.at(-1)).toEqual([{ name: 'quoted % value' }])
  await w.findAllComponents(Button)[0]!.trigger('click')
  expect(w.emitted('search')?.at(-1)).toEqual([
    { terms: [{ column: 'name', termType: 'eq', value: 'quoted % value', type: 'and' }] },
  ])
  expect(w.emitted('reset')).toBeUndefined()
  await w.findAllComponents(Button)[1]!.trigger('click')
  expect(w.emitted('reset')).toEqual([[]])
  expect(w.emitted('update:values')?.at(-1)).toEqual([{}])
  expect(w.emitted('search')?.at(-1)).toEqual([{ terms: [] }])
})
it('preserves numeric zero, controlled values and request/permission locks', async () => {
  const w = fixed({
    fields: [
      {
        key: 'state',
        label: 'common.name',
        type: 'select',
        termType: 'eq',
        operators: ['eq'],
        options: [{ label: 'Zero', value: 0 }],
      },
    ],
    values: { state: 0 },
    disabled: true,
    loading: true,
  })
  await flushPromises()
  expect(w.findAllComponents(Select).at(-1)?.props('value')).toBe(0)
  expect(w.findAllComponents(Button).every((b) => b.props('disabled'))).toBe(true)
  await w.setProps({ disabled: false, loading: false, values: { state: 0 } })
  await w.findAllComponents(Button)[0]!.trigger('click')
  expect(w.emitted('search')?.at(-1)?.[0]).toMatchObject({ terms: [{ value: 0 }] })
})
it('reuses a business value picker slot without altering advanced query defaults', async () => {
  const w = fixed(
    {},
    {
      'field-name': ({ change }: { change: (value: unknown) => void }) =>
        h('button', { class: 'custom-picker', onClick: () => change('selected') }, 'pick'),
    },
  )
  await w.get('.custom-picker').trigger('click')
  await flushPromises()
  expect(w.emitted('update:values')?.at(-1)).toEqual([{ name: 'selected' }])
  await w.setProps({ fixed: false })
  await flushPromises()
  expect(w.find('.query-conditions').exists()).toBe(true)
  expect(w.find('.query-toggle').exists()).toBe(true)
})
it('keeps help keyboard accessible and dismisses with Escape', async () => {
  const w = mount(HelpTooltip, {
    props: { label: 'Search matching help', text: 'Literal substring' },
    global: { plugins: [i18n], stubs: { QueryHistory: true } },
  })
  wrappers.push(w)
  const button = w.get('button')
  expect(button.attributes('aria-label')).toBe('Search matching help')
  await button.trigger('click')
  await button.trigger('keydown', { key: 'Escape' })
  await flushPromises()
  expect(w.findComponent({ name: 'ATooltip' }).props('open')).toBe(false)
})

it('distinguishes Reset before clearing values and the compatible empty-query search, including an ordinary empty Search', async () => {
  const events: string[] = []
  const w = fixed({
    values: {},
    onReset: () => events.push('reset'),
    'onUpdate:values': () => events.push('values'),
    onSearch: () => events.push('search'),
  })
  await w.findAllComponents(Button)[0]!.trigger('click')
  expect(events).toEqual(['search'])
  expect(w.emitted('reset')).toBeUndefined()
  events.length = 0
  await w.findAllComponents(Button)[1]!.trigger('click')
  expect(events).toEqual(['reset', 'values', 'search'])
  expect(w.emitted('search')?.at(-1)).toEqual([{ terms: [] }])
})
