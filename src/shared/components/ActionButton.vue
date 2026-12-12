<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { Button as AButton, Popconfirm as APopconfirm, Tooltip as ATooltip } from 'ant-design-vue'
import { usePermissions } from '@/shared/auth/provider'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  label: string
  icon: Component
  permission?: string | string[]
  tooltip?: string
  confirm?: string
  disabled?: boolean
  loading?: boolean
  danger?: boolean
}>()
const emit = defineEmits<{ action: []; click: [event: MouseEvent] }>()
const permissions = usePermissions()
const allowed = computed(() => !props.permission || permissions.can(props.permission))
const blocked = computed(() => !!props.disabled || !!props.loading)
const open = ref(false)

function act() {
  if (allowed.value && !blocked.value) emit('action')
}
function click(event: MouseEvent) {
  if (!allowed.value || blocked.value) return
  emit('click', event)
  if (!props.confirm) act()
}
watch([allowed, blocked], ([permitted, disabled]) => {
  if (!permitted || disabled) open.value = false
})
</script>

<template>
  <a-tooltip
    v-if="allowed"
    :title="tooltip || label"
    :trigger="['hover', 'focus']"
    :open="open ? false : undefined"
  >
    <span class="action-button-trigger">
      <a-popconfirm
        v-model:open="open"
        :title="confirm"
        :overlay-style="{ width: 'max-content', maxWidth: 'min(420px, calc(100vw - 24px))' }"
        :disabled="!confirm || blocked"
        @confirm="act"
      >
        <a-button
          v-bind="$attrs"
          class="action-button"
          type="text"
          :aria-label="label"
          :danger="danger"
          :disabled="blocked"
          :loading="loading"
          @click="click"
        >
          <template #icon><component :is="icon" aria-hidden="true" /></template>
        </a-button>
      </a-popconfirm>
    </span>
  </a-tooltip>
</template>

<style scoped>
.action-button-trigger {
  display: inline-flex;
  width: 32px;
  height: 32px;
  white-space: nowrap;
}
.action-button {
  width: 32px;
  min-width: 32px;
  height: 32px;
  padding: 0;
  white-space: nowrap;
}
@media (pointer: coarse) {
  .action-button-trigger,
  .action-button {
    width: 44px;
    min-width: 44px;
    height: 44px;
  }
}
</style>
