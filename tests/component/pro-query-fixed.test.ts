import { afterEach, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { Input, Select, Button } from 'ant-design-vue'
import { h } from 'vue'
import ProQuery from '@/shared/components/ProQuery.vue'
import QueryConditions from '@/shared/components/QueryConditions.vue'
import QueryGroup from '@/shared/components/QueryGroup.vue'
import HelpTooltip from '@/shared/components/HelpTooltip.vue'
import { booleanQueryRestore, queryBooleanValue } from '@/shared/utils/query-model'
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

it('keeps public grouped search available without mounting member query history', async () => {
  const w = fixed({ fixed: false, history: false })
  expect(w.find('query-history-stub').exists()).toBe(false)
  w.findComponent(QueryConditions).vm.$emit('update:terms', [
    { terms: [{ column: 'name', termType: 'eq', value: 'one' }] },
    { type: 'or', terms: [{ column: 'name', termType: 'eq', value: 'two' }] },
  ])
  await flushPromises()
  const search = w.findAll('button').find((button) => button.classes().includes('ant-btn-primary'))!
  await search.trigger('click')
  expect(w.emitted('search')?.at(-1)?.[0]).toMatchObject({
    terms: [
      { terms: [{ column: 'name', termType: 'eq', value: 'one' }] },
      { type: 'or', terms: [{ column: 'name', termType: 'eq', value: 'two' }] },
    ],
  })
})

it('locks every nested grouped control while loading and keeps popups in the owning container', async () => {
  const popup = document.createElement('div')
  const getPopupContainer = () => popup
  const w = fixed({ fixed: false, history: false, getPopupContainer })
  await w.get('.query-toggle').trigger('click')
  w.findComponent(QueryConditions).vm.$emit('update:terms', [
    {
      terms: [
        { column: 'name', termType: 'eq', value: 'one' },
        { type: 'or', terms: [{ column: 'name', termType: 'eq', value: 'two' }] },
      ],
    },
    { type: 'or', terms: [{ column: 'name', termType: 'eq', value: 'three' }] },
  ])
  await w.setProps({ loading: true })
  expect(w.findAllComponents(Select).length).toBeGreaterThan(6)
  for (const select of w.findAllComponents(Select)) {
    expect(select.props('disabled')).toBe(true)
    expect(select.props('getPopupContainer')).toBe(getPopupContainer)
  }
  expect(w.findAllComponents(Input).every((input) => input.props('disabled'))).toBe(true)
  expect(w.findAllComponents(Button).every((button) => button.props('disabled'))).toBe(true)
  w.findComponent(QueryConditions).vm.$emit('search')
  expect(w.emitted('search')).toBeUndefined()
  await w.setProps({ loading: false })
  w.findComponent(QueryConditions).vm.$emit('search')
  expect(w.emitted('search')).toHaveLength(1)
})

it('lets users create a nested group without flattening its independent connector', async () => {
  const w = mount(QueryGroup, {
    props: {
      terms: [{ column: 'name', termType: 'eq', value: 'one' }],
      fields: [{ key: 'name', label: 'common.name', operators: ['eq'] }],
      path: [0],
      label: 'Group',
    },
    global: { plugins: [i18n] },
  })
  wrappers.push(w)
  await w.get('button[aria-label="system.queryNestedGroup"]').trigger('click')
  expect(w.emitted('update:terms')?.[0]?.[0]).toEqual([
    { column: 'name', termType: 'eq', value: 'one' },
    { type: 'or', terms: [{ column: 'name', termType: 'eq' }] },
  ])
})

it('shows the active-project default as a real condition and restores the same wire predicate on Reset', async () => {
  const w = fixed({
    fixed: false,
    history: false,
    fields: [
      {
        key: 'archived',
        label: 'common.status',
        type: 'select',
        operators: ['eq'],
        prepareValue: queryBooleanValue,
        restore: booleanQueryRestore('archived'),
        options: [
          { value: 'false', label: 'Active' },
          { value: 'true', label: 'Archived' },
        ],
      },
    ],
    defaultTerms: [{ column: 'archived', termType: 'eq', value: 'false' }],
  })
  expect(w.findComponent(QueryConditions).props('terms')).toEqual([
    { column: 'archived', termType: 'eq', value: 'false' },
  ])
  w.vm.applyQuery({ terms: [{ column: 'archived', termType: 'eq', value: true }] })
  await flushPromises()
  expect(w.findAllComponents(Select).some((select) => select.props('value') === 'true')).toBe(true)
  await w
    .findAll('button')
    .find((button) => button.text() === 'system.reset')!
    .trigger('click')
  expect(w.emitted('search')?.at(-1)?.[0]).toEqual({
    terms: [{ column: 'archived', termType: 'eq', value: false }],
  })
  expect(w.findComponent(QueryConditions).props('terms')).toEqual([
    { column: 'archived', termType: 'eq', value: 'false' },
  ])
})

it('restores an external transport query visibly and reuses the same nested wire tree', async () => {
  const w = fixed({ fixed: false, history: false })
  const query = {
    terms: [
      { terms: [{ column: 'name', termType: 'eq', value: 'one' }] },
      { type: 'or' as const, terms: [{ column: 'name', termType: 'eq', value: 'two' }] },
    ],
  }
  w.vm.applyQuery(query)
  await flushPromises()
  expect(w.get('.query-toggle').attributes('aria-expanded')).toBe('true')
  expect(w.emitted('search')?.at(-1)?.[0]).toEqual(query)
})
