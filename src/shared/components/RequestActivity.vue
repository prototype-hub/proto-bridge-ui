<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { pendingRequests } from '@/shared/api/request-activity'
const { t } = useI18n()
</script>
<template>
  <div
    v-if="pendingRequests"
    class="request-activity"
    role="status"
    :aria-label="t('common.loading')"
  >
    <span class="request-activity-bar" />
  </div>
</template>
<style scoped>
.request-activity {
  position: fixed;
  inset: 0 0 auto;
  z-index: 3000;
  height: 3px;
  overflow: hidden;
  pointer-events: none;
  background: color-mix(in srgb, var(--color-primary) 18%, transparent);
}
.request-activity-bar {
  display: block;
  width: 35%;
  height: 100%;
  background: var(--color-primary);
  animation: request-progress 1.2s ease-in-out infinite;
}
@keyframes request-progress {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(390%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .request-activity-bar {
    width: 100%;
    animation: none;
  }
}
</style>
