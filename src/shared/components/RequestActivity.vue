<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { pendingRequests } from '@/shared/api/request-activity'
const { t } = useI18n()
const visible = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => pendingRequests.value > 0,
  (busy) => {
    clearTimeout(timer)
    if (!busy) visible.value = false
    else timer = setTimeout(() => (visible.value = true), 200)
  },
  { immediate: true, flush: 'sync' },
)
onBeforeUnmount(() => clearTimeout(timer))
</script>
<template>
  <teleport to="body">
    <div v-if="visible" class="request-activity" role="status" aria-live="polite">
      <span class="request-activity-label">{{ t('common.loading') }}</span>
    </div>
  </teleport>
</template>
<style scoped>
.request-activity {
  position: fixed;
  inset: 0 0 auto;
  z-index: 10000;
  height: 2px;
  overflow: hidden;
  pointer-events: none;
}
.request-activity::after {
  position: absolute;
  inset: 0;
  background: var(--color-primary);
  content: '';
  animation: request-progress 1.2s ease-in-out infinite;
}
.request-activity-label {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@keyframes request-progress {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(100%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .request-activity::after {
    animation: none;
  }
}
</style>
