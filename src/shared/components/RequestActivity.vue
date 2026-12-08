<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Spin as ASpin } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import { pendingRequests } from '@/shared/api/request-activity'
const { t } = useI18n()
const overlay = ref<HTMLElement>()
const background = new Map<HTMLElement, boolean>()
const ownWrites = new Set<HTMLElement>()
let observer: MutationObserver | undefined
let previousFocus: HTMLElement | undefined
function blockBackground() {
  for (const element of document.body.children) {
    if (!(element instanceof HTMLElement) || element === overlay.value) continue
    if (!background.has(element)) background.set(element, element.hasAttribute('inert'))
    if (!element.hasAttribute('inert')) {
      if (observer) ownWrites.add(element)
      element.setAttribute('inert', '')
    }
  }
}
function rememberOwnership(records: MutationRecord[]) {
  for (const record of records) {
    const element = record.target
    if (
      record.type !== 'attributes' ||
      !(element instanceof HTMLElement) ||
      !background.has(element)
    )
      continue
    if (ownWrites.delete(element)) continue
    background.set(element, element.hasAttribute('inert'))
  }
}
function release() {
  if (observer) rememberOwnership(observer.takeRecords())
  observer?.disconnect()
  observer = undefined
  ownWrites.clear()
  background.forEach((inert, element) => {
    element.toggleAttribute('inert', inert)
  })
  background.clear()
  if (
    !document.activeElement ||
    document.activeElement === document.body ||
    document.activeElement === overlay.value
  ) {
    const target =
      previousFocus?.isConnected && !previousFocus.closest('[inert]')
        ? previousFocus
        : [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')]
            .reverse()
            .find((dialog) => !dialog.closest('[inert], [hidden], [aria-hidden="true"]'))
            ?.querySelector<HTMLElement>(
              'button:not(:disabled), input:not(:disabled), [tabindex="0"], a[href]',
            )
    target?.focus({ preventScroll: true })
  }
  previousFocus = undefined
}
watch(
  () => !!pendingRequests.value,
  async (busy) => {
    if (!busy) {
      release()
      return
    }
    await nextTick()
    if (!pendingRequests.value || !overlay.value) return
    previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    blockBackground()
    // Track later dialogs and their own inert ownership without treating our writes as theirs.
    observer = new MutationObserver((records) => {
      rememberOwnership(records)
      blockBackground()
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert'],
    })
    overlay.value.focus({ preventScroll: true })
  },
  { immediate: true, flush: 'post' },
)
onBeforeUnmount(release)
</script>
<template>
  <teleport to="body">
    <div
      v-if="pendingRequests"
      ref="overlay"
      class="request-activity"
      role="status"
      :aria-label="t('common.loading')"
      aria-live="polite"
      tabindex="-1"
      @keydown.stop
      @keydown.tab.prevent
    >
      <a-spin size="large" />
      <span>{{ t('common.loading') }}</span>
    </div>
  </teleport>
</template>
<style scoped>
.request-activity {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  background: color-mix(in srgb, var(--color-surface) 78%, transparent);
  color: var(--color-text);
  cursor: wait;
  touch-action: none;
}
.request-activity:focus {
  outline: none;
}
@media (prefers-reduced-motion: reduce) {
  .request-activity :deep(.ant-spin-dot-spin),
  .request-activity :deep(.ant-spin-dot-item) {
    animation: none;
  }
}
</style>
