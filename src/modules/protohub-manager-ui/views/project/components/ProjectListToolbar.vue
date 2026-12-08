<script setup lang="ts">
import { computed, useId } from 'vue'
import ProQuery from '@/shared/components/ProQuery.vue'
import type { Query, QueryField } from '@/shared/api/types'
import { Button as AButton, Select as ASelect } from 'ant-design-vue'
import { ReloadOutlined } from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import type { ProjectListQuery, PrototypeListSort } from '@/modules/protohub-manager-ui/types'
import ProjectLabelSelect from './ProjectLabelSelect.vue'
type Filters = Pick<ProjectListQuery, 'archived' | 'groupName' | 'tag' | 'favoriteOnly'>
const props = defineProps<{
  keyword: string
  sort: PrototypeListSort
  filters: Filters
  loading: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  'update:keyword': [value: string]
  search: []
  reset: []
  refresh: []
  sort: [value: PrototypeListSort]
  filter: [patch: Partial<Filters>]
}>()
const { t } = useI18n()
const sortId = useId()
const sorts = computed(() => [
  { value: 'createTime:desc', label: t('proto.newestFirst') },
  { value: 'createTime:asc', label: t('proto.oldestFirst') },
  { value: 'name:asc', label: t('proto.nameAscending') },
  { value: 'name:desc', label: t('proto.nameDescending') },
])
const states = computed(() => [
  { value: 'active', label: t('proto.organizationActive') },
  { value: 'archived', label: t('proto.organizationArchived') },
  { value: 'all', label: t('proto.organizationAll') },
])
const fields = computed<QueryField[]>(() => [
  { key: 'name', label: 'proto.projectNameSearch', termType: 'like', operators: ['like'] },
  {
    key: 'archived',
    label: 'proto.projectState',
    type: 'select',
    termType: 'eq',
    operators: ['eq'],
    options: states.value,
  },
  {
    key: 'favoriteOnly',
    label: 'proto.favorites',
    type: 'select',
    termType: 'eq',
    operators: ['eq'],
    options: [
      { value: 'all', label: t('common.all') },
      { value: 'yes', label: t('proto.favorites') },
    ],
  },
  { key: 'groupName', label: 'proto.projectGroup', termType: 'eq', operators: ['eq'] },
  { key: 'tag', label: 'proto.projectTags', termType: 'eq', operators: ['eq'] },
])
let resetting = false
function update(values: Record<string, unknown>) {
  if (!Object.keys(values).length) return
  emit('update:keyword', String(values.name ?? '').slice(0, 128))
  const patch: Partial<Filters> = {}
  const archived = values.archived === 'all' ? null : values.archived === 'archived'
  const favoriteOnly = values.favoriteOnly === 'yes'
  const groupName = typeof values.groupName === 'string' ? values.groupName : undefined
  const tag = typeof values.tag === 'string' && values.tag ? values.tag : undefined
  if (archived !== props.filters.archived) patch.archived = archived
  if (favoriteOnly !== !!props.filters.favoriteOnly) patch.favoriteOnly = favoriteOnly
  if (groupName !== props.filters.groupName) patch.groupName = groupName
  if (tag !== props.filters.tag) patch.tag = tag
  if (Object.keys(patch).length) emit('filter', patch)
}
function reset() {
  resetting = true
  emit('reset')
}
function search(_query: Query) {
  if (resetting) {
    resetting = false
    return
  }
  emit('search')
}
</script>
<template>
  <div class="project-list-toolbar panel">
    <pro-query
      class="project-filters"
      fixed
      :fields="fields"
      :values="{
        name: keyword,
        archived: filters.archived === null ? 'all' : filters.archived ? 'archived' : 'active',
        favoriteOnly: filters.favoriteOnly ? 'yes' : 'all',
        groupName: filters.groupName,
        tag: filters.tag,
      }"
      :disabled="disabled"
      :loading="loading"
      @update:values="update"
      @reset="reset"
      @search="search"
    >
      <template #field-groupName="{ change }"
        ><project-label-select
          :disabled="disabled"
          kind="group"
          :value="filters.groupName ?? undefined"
          :label="t('proto.allGroups')"
          @change="change"
      /></template>
      <template #field-tag="{ change }"
        ><project-label-select
          :disabled="disabled"
          kind="tag"
          :value="filters.tag ?? undefined"
          :label="t('proto.allTags')"
          @change="change"
      /></template>
    </pro-query>
    <div class="project-list-order">
      <label class="sr-only" :for="sortId">{{ t('proto.listSort') }}</label>
      <a-select
        :id="sortId"
        :disabled="disabled"
        :value="sort"
        :aria-label="t('proto.listSort')"
        :options="sorts"
        @change="emit('sort', $event as PrototypeListSort)"
      />
      <a-button
        :disabled="disabled"
        :loading="loading"
        :aria-label="t('common.refresh')"
        @click="emit('refresh')"
        ><template #icon><reload-outlined /></template
      ></a-button>
    </div>
  </div>
</template>
<style scoped>
.project-list-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
  padding: var(--space-3);
  min-width: 0;
}
.project-filters {
  flex: 1 1 580px;
  min-width: 0;
}
.project-list-order {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.project-list-order :deep(.ant-select) {
  width: 160px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
