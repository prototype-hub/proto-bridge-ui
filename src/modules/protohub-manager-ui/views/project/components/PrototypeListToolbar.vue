<script setup lang="ts">
import { computed, type PropType } from 'vue'
import { Button as AButton, Select as ASelect } from 'ant-design-vue'
import { ReloadOutlined } from '@ant-design/icons-vue'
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
    <pro-query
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
