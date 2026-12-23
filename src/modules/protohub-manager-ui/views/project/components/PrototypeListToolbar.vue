<script setup lang="ts">
import { computed, ref, type PropType } from 'vue'
import { Button as AButton, Select as ASelect, InputSearch as AInputSearch } from 'ant-design-vue'
import { FilterOutlined, ReloadOutlined } from '@ant-design/icons-vue'
import ProQuery from '@/shared/components/ProQuery.vue'
import type { Query, QueryField } from '@/shared/api/types'
import { useI18n } from 'vue-i18n'
import type { PrototypeListSort } from '@/modules/protohub-manager-ui/types'

const props = defineProps({
  files: { type: Boolean, default: false },
  keyword: { type: String, required: true },
  sort: { type: String as PropType<PrototypeListSort>, required: true },
  loading: { type: Boolean, default: false },
})
const emit = defineEmits<{
  'update:keyword': [value: string]
  search: [query?: Query]
  reset: []
  sort: [value: PrototypeListSort]
  refresh: []
}>()
const { t } = useI18n()
const advanced = ref(false)
function toggleFilters() {
  advanced.value = !advanced.value
  emit('reset')
}
const fields = computed<QueryField[]>(() => [
  { key: 'name', label: props.files ? 'proto.fileName' : 'common.name' },
])
const options = computed(() => [
  { value: 'createTime:desc', label: t('proto.newestFirst') },
  { value: 'createTime:asc', label: t('proto.oldestFirst') },
  { value: 'name:asc', label: t('proto.nameAscending') },
  { value: 'name:desc', label: t('proto.nameDescending') },
])
</script>
<template>
  <div class="prototype-list-toolbar panel" :class="{ 'file-toolbar': files }">
    <div v-if="files" class="file-search">
      <a-input-search
        v-if="!advanced"
        :value="keyword"
        :placeholder="t('proto.searchFolderFiles')"
        :aria-label="t('proto.searchFolderFiles')"
        :maxlength="128"
        allow-clear
        :loading="loading"
        @update:value="emit('update:keyword', $event)"
        @search="emit('search')"
      />
      <a-button
        :disabled="loading"
        :aria-pressed="advanced"
        :aria-label="t('system.moreQueryFilters')"
        :title="t('system.moreQueryFilters')"
        @click="toggleFilters"
      >
        <template #icon><filter-outlined /></template>
      </a-button>
    </div>
    <pro-query
      v-if="!files || advanced"
      class="prototype-list-filters"
      target="prototype-versions"
      :fields="fields"
      :loading="loading"
      @search="emit('search', $event)"
    />
    <div class="prototype-list-order">
      <a-select
        :value="sort"
        :aria-label="t('proto.listSort')"
        :options="options"
        @change="emit('sort', $event as PrototypeListSort)"
      />
      <a-button :loading="loading" :aria-label="t('common.refresh')" @click="emit('refresh')"
        ><template #icon><reload-outlined aria-hidden="true" /></template
        >{{ t('common.refresh') }}</a-button
      >
    </div>
  </div>
</template>
<style scoped>
.prototype-list-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
  min-width: 0;
}
.file-toolbar {
  padding-block: var(--space-3);
  justify-content: space-between;
}
.file-search {
  display: flex;
  gap: var(--space-2);
  flex: 1 1 240px;
  max-width: 420px;
}
.file-search [aria-pressed='true'] {
  color: var(--color-primary);
  border-color: currentColor;
}
.file-toolbar .prototype-list-filters {
  order: 1;
  flex-basis: 100%;
}
.prototype-list-filters {
  flex: 1 1 580px;
  min-width: 0;
}
.prototype-list-order {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}
.prototype-list-order :deep(.ant-select) {
  width: 160px;
}
.file-toolbar .prototype-list-order :deep(.ant-select) {
  width: 182px;
}
@media (width <= 575px) {
  .prototype-list-order {
    width: 100%;
  }
  .prototype-list-order :deep(.ant-btn) {
    margin-inline-start: auto;
  }
}
</style>
