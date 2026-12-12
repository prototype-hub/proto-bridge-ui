<script setup lang="ts">
import { computed, useId } from 'vue'
import ProQuery from '@/shared/components/ProQuery.vue'
import type { Query, QueryField } from '@/shared/api/types'
import { Button as AButton, Select as ASelect } from 'ant-design-vue'
import { ReloadOutlined } from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import type { ProjectListQuery, PrototypeListSort } from '@/modules/protohub-manager-ui/types'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { booleanQueryRestore, queryBooleanValue } from '@/shared/utils/query-model'
type Filters = Pick<ProjectListQuery, 'archived' | 'groupName' | 'tag' | 'favoriteOnly'>
defineProps<{
  keyword: string
  sort: PrototypeListSort
  filters: Filters
  loading: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  'update:keyword': [value: string]
  search: [query: Query]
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
const choices = ['eq', 'not', 'in', 'nin']
const textOperators = ['like', 'nlike', ...choices, 'isnull', 'notnull']
const fields = computed<QueryField[]>(() => [
  { key: 'name', label: 'proto.projectNameSearch', operators: textOperators },
  {
    key: 'archived',
    label: 'proto.projectState',
    type: 'select',
    operators: choices,
    options: [
      { value: 'false', label: t('proto.organizationActive') },
      { value: 'true', label: t('proto.organizationArchived') },
    ],
    prepareValue: queryBooleanValue,
    restore: booleanQueryRestore('archived'),
  },
  {
    key: 'favoriteOnly',
    label: 'proto.favorites',
    type: 'select',
    operators: choices,
    options: [
      { value: 'true', label: t('proto.favorites') },
      { value: 'false', label: t('proto.notFavorites') },
    ],
    prepareValue: queryBooleanValue,
    restore: booleanQueryRestore('favoriteOnly'),
  },
  ...(['group', 'tag'] as const).map((kind) => ({
    key: kind === 'group' ? 'groupName' : 'tag',
    label: kind === 'group' ? 'proto.projectGroup' : 'proto.projectTags',
    type: 'select' as const,
    operators: kind === 'group' ? [...choices, 'isnull', 'notnull'] : choices,
    loadOptions: async ({ search, signal }: { search: string; signal: AbortSignal }) =>
      (
        await projectsApi.organizationOptions(
          { kind, keyword: search, pageIndex: 0, pageSize: 50 },
          { signal, silent: true },
        )
      ).data.map((value) => ({ value, label: value })),
  })),
])
</script>
<template>
  <div class="project-list-toolbar panel">
    <pro-query
      class="project-filters"
      target="prototype-projects"
      :fields="fields"
      :default-terms="[
        {
          terms: [
            { column: 'name', termType: 'like' },
            { type: 'and', column: 'archived', termType: 'eq', value: 'false' },
          ],
        },
      ]"
      :disabled="disabled"
      :loading="loading"
      @search="emit('search', $event)"
    />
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
        :title="t('common.refresh')"
        @click="emit('refresh')"
        ><template #icon><reload-outlined aria-hidden="true" /></template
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
