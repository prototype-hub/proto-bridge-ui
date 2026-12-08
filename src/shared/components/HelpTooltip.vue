<script setup lang="ts">
import { ref } from 'vue'
import { Tooltip as ATooltip } from 'ant-design-vue'
import { QuestionCircleOutlined } from '@ant-design/icons-vue'
defineProps<{ label: string; text?: string }>()
const open = ref(false)
</script>
<template>
  <a-tooltip v-model:open="open" :trigger="['hover', 'focus', 'click']">
    <template #title
      ><div class="help-tooltip-content">
        <slot>{{ text }}</slot>
      </div></template
    >
    <button
      type="button"
      class="help-tooltip"
      :aria-label="label"
      @click.stop
      @keydown.esc.stop="open = false"
    >
      <question-circle-outlined aria-hidden="true" />
    </button>
  </a-tooltip>
</template>
<style scoped>
.help-tooltip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm, 4px);
  background: transparent;
  color: var(--color-text-secondary);
  cursor: help;
  vertical-align: middle;
}
.help-tooltip:hover {
  color: var(--color-primary);
}
.help-tooltip:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.help-tooltip-content :deep(p:last-child) {
  margin-bottom: 0;
}
.help-tooltip-content :deep(.muted) {
  color: inherit;
}
</style>
