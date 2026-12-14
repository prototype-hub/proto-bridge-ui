<script setup lang="ts">
import { computed, ref, watch, type PropType } from 'vue'
import { Button as AButton } from 'ant-design-vue'
import { DoubleRightOutlined } from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import QueryHistory from './QueryHistory.vue'
import QueryConditions from './QueryConditions.vue'
import QueryRow from './QueryRow.vue'
import {
  cloneQueryTerms,
  createQueryGroups,
  defaultOperator,
  editableQueryTerms,
  normalizeQueryTerms,
} from '@/shared/utils/query-model'
import type { Query, QueryDraft, QueryDraftTerm, QueryField } from '@/shared/api/types'
const props = defineProps({
  fields: { type: Array as PropType<QueryField[]>, required: true },
  target: { type: String, default: '' },
  fixed: { type: Boolean, default: false },
  values: { type: Object as PropType<Record<string, unknown>>, default: undefined },
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  history: { type: Boolean, default: true },
  defaultTerms: { type: Array as PropType<QueryDraftTerm[]>, default: undefined },
  getPopupContainer: {
    type: Function as PropType<(trigger: HTMLElement) => HTMLElement>,
    default: undefined,
  },
})
const emit = defineEmits<{
  search: [query: Query]
  'update:values': [values: Record<string, unknown>]
  reset: []
}>()
const { t } = useI18n()
const expanded = ref(false)
const blocked = computed(() => props.disabled || props.loading)
const root = ref<HTMLElement>()
defineExpose({
  focus: () =>
    (
      root.value?.querySelector<HTMLInputElement>('input.query-value:not(:disabled)') ??
      root.value?.querySelector<HTMLInputElement>('input:not(:disabled)')
    )?.focus(),
  applyQuery,
})
const initialTerms = () =>
  props.defaultTerms ? cloneQueryTerms(props.defaultTerms) : createQueryGroups(props.fields)
const terms = ref<QueryDraftTerm[]>(initialTerms())
const fixedValues = ref<Record<string, unknown>>({})
watch(
  () => props.values,
  (values) => {
    fixedValues.value = { ...values }
  },
  { immediate: true, deep: true },
)
const fixedTerms = computed<QueryDraftTerm[]>(() =>
  props.fields.map((field) => ({
    column: field.key,
    termType: defaultOperator(field),
    value: fixedValues.value[field.key],
    type: 'and',
  })),
)
function changeFixed(index: number, term: QueryDraftTerm) {
  const field = props.fields[index]
  if (!field) return
  fixedValues.value = { ...fixedValues.value, [field.key]: term.value }
  emit('update:values', { ...fixedValues.value })
}
// History and the visible editor share the same draft; only a search crosses into transport terms.
const currentQuery = computed<Query>(() => ({ terms: terms.value }))
function leaves(rows: QueryDraftTerm[]): QueryDraftTerm[] {
  return rows.flatMap((term) => (term.terms ? leaves(term.terms) : [term]))
}
function filled(term: QueryDraftTerm): boolean {
  if (!term.column) return false
  const operator =
    term.termType || defaultOperator(props.fields.find((field) => field.key === term.column))
  if (['isnull', 'notnull', 'empty', 'nempty'].includes(operator)) return true
  if (term.value == null || term.value === '') return false
  if (!Array.isArray(term.value)) return true
  return ['btw', 'nbtw'].includes(operator)
    ? term.value.length === 2 && term.value.every((value) => value != null && value !== '')
    : !!term.value.length
}
const hiddenCount = computed(
  () =>
    leaves(props.fixed ? fixedTerms.value : terms.value)
      .slice(1)
      .filter(filled).length,
)
function search() {
  if (blocked.value) return
  emit('search', {
    terms: normalizeQueryTerms(props.fixed ? fixedTerms.value : terms.value, props.fields, 'draft'),
  })
}
function reset() {
  if (blocked.value) return
  // Clear consumer-owned results before values change; retain the existing empty-query search event.
  emit('reset')
  if (props.fixed) {
    fixedValues.value = {}
    emit('update:values', {})
  }
  terms.value = initialTerms()
  expanded.value = false
  emit('search', {
    terms: props.defaultTerms ? normalizeQueryTerms(terms.value, props.fields, 'draft') : [],
  })
}
function apply(query: QueryDraft) {
  if (blocked.value) return
  terms.value = query.terms.length ? cloneQueryTerms(query.terms) : createQueryGroups(props.fields)
  expanded.value = true
  search()
}
function applyQuery(query: Query) {
  apply({ version: 1, terms: editableQueryTerms(query.terms || [], props.fields) })
}
</script>
<template>
  <section ref="root" class="pro-query" :aria-label="t('system.queryFilters')">
    <div v-if="fixed" class="query-fixed">
      <query-row
        v-for="(term, index) in fixedTerms"
        v-show="expanded || index === 0"
        :key="fields[index]!.key"
        :term="term"
        :fields="fields"
        :path="[0, index]"
        :disabled="blocked"
        :get-popup-container="getPopupContainer"
        compact
        fixed
        @change="changeFixed(index, $event)"
        @search="search"
        ><template v-if="$slots[`field-${term.column}`]" #value
          ><slot
            :name="`field-${term.column}`"
            :value="term.value"
            :change="(value: unknown) => changeFixed(index, { ...term, value })" /></template
      ></query-row>
      <div class="query-footer-actions">
        <a-button type="primary" :disabled="blocked" :loading="loading" @click="search">{{
          t('common.search')
        }}</a-button>
        <a-button :disabled="blocked" @click="reset">{{ t('system.reset') }}</a-button>
        <a-button
          v-if="fields.length > 1"
          type="link"
          class="query-toggle"
          :aria-expanded="expanded"
          :disabled="blocked"
          :aria-label="t(expanded ? 'system.collapseQueryFilters' : 'system.moreQueryFilters')"
          @click="expanded = !expanded"
        >
          <span class="query-toggle-label"
            >{{ t(expanded ? 'system.collapseQueryFilters' : 'system.moreQueryFilters') }}
            <span v-if="!expanded && hiddenCount" class="query-hidden-count">{{
              t('system.hiddenQueryConditions', { count: hiddenCount })
            }}</span> </span
          ><double-right-outlined :rotate="expanded ? -90 : 90" />
        </a-button>
      </div>
    </div>
    <div v-else class="query-layout" :class="{ 'query-layout-collapsed': !expanded }">
      <query-conditions
        v-model:terms="terms"
        :fields="fields"
        :expanded="expanded"
        :disabled="blocked"
        :get-popup-container="getPopupContainer"
        @search="search"
      />
      <div class="query-footer">
        <div class="query-footer-actions">
          <a-button :disabled="blocked" @click="reset">{{ t('system.reset') }}</a-button>
          <query-history
            v-if="history"
            :query="currentQuery"
            :fields="fields"
            :target="target"
            :disabled="blocked"
            :loading="loading"
            :get-popup-container="getPopupContainer"
            @search="search"
            @apply="apply"
          />
          <a-button v-else type="primary" :disabled="blocked" :loading="loading" @click="search">{{
            t('system.searchQuery')
          }}</a-button>
        </div>
        <a-button
          class="query-toggle"
          type="link"
          :aria-expanded="expanded"
          :disabled="blocked"
          :aria-label="t(expanded ? 'system.collapseQueryFilters' : 'system.moreQueryFilters')"
          @click="expanded = !expanded"
        >
          <span class="query-toggle-label">
            {{ t(expanded ? 'system.collapseQueryFilters' : 'system.moreQueryFilters') }}
            <span v-if="!expanded && hiddenCount" class="query-hidden-count">{{
              t('system.hiddenQueryConditions', { count: hiddenCount })
            }}</span>
          </span>
          <double-right-outlined :rotate="expanded ? -90 : 90" />
        </a-button>
      </div>
    </div>
  </section>
</template>
<style scoped>
.pro-query {
  width: 100%;
  container: query-panel / inline-size;
  min-width: 0;
  padding-bottom: var(--space-4);
}
.query-layout {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
.query-fixed {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
  container: query-group / inline-size;
}
.query-layout-collapsed {
  grid-template-columns: minmax(0, 580px) minmax(0, 1fr);
  align-items: start;
}
.query-footer,
.query-footer-actions {
  display: flex;
  align-items: flex-start;
  gap: var(--space-4);
  min-width: 0;
}
.query-footer {
  flex-wrap: wrap;
}
.query-footer-actions {
  flex-wrap: wrap;
}
.query-layout-collapsed .query-footer {
  justify-content: flex-end;
}
.query-layout-collapsed .query-toggle {
  margin-left: 0;
}
.query-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
  min-height: 32px;
  margin-left: auto;
  padding-right: 0;
  white-space: normal;
  height: auto;
}
.query-toggle-label {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
.query-toggle :deep(.anticon) {
  flex: none;
}
.query-hidden-count {
  color: var(--color-primary);
  font-weight: 500;
}
@container query-panel (max-width: 1099px) {
  .query-layout-collapsed {
    grid-template-columns: minmax(0, 1fr);
  }
  .query-layout-collapsed > :deep(.query-conditions) {
    max-width: 580px;
  }
  .query-layout-collapsed .query-footer {
    justify-content: normal;
  }
  .query-layout-collapsed .query-toggle {
    margin-left: auto;
  }
}
</style>
