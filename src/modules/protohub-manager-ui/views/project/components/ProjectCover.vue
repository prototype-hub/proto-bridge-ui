<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Modal as AModal, Button as AButton } from 'ant-design-vue'
import { FolderOpenOutlined } from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import {
  safeProjectCover,
  projectCoverResource,
} from '@/modules/protohub-manager-ui/utils/project-organization'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { useSession } from '@/app/stores/session'
const props = defineProps<{ value?: string; name: string }>()
const { t } = useI18n()
const session = useSession()
const safe = computed(() => safeProjectCover(props.value))
const source = ref('')
const failed = ref(false),
  open = ref(false),
  trigger = ref<HTMLButtonElement>()
// Private covers use the API credential; legacy URLs load directly and never receive it.
watch(
  [trigger, () => props.value, () => session.user?.id],
  async (_value, _previous, cleanup) => {
    const controller = new AbortController()
    let observer: IntersectionObserver | undefined
    let objectUrl = ''
    cleanup(() => {
      observer?.disconnect()
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    })
    failed.value = false
    open.value = false
    source.value = ''
    const resource = projectCoverResource(props.value)
    if (!resource) {
      source.value = safe.value || ''
      return
    }
    const target = trigger.value
    if (!session.user?.id || !target) return
    // Native image lazy loading cannot defer the authenticated request that produces its blob.
    if (typeof IntersectionObserver !== 'undefined') {
      const visible = await new Promise<boolean>((resolve) => {
        controller.signal.addEventListener('abort', () => resolve(false), { once: true })
        observer = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              observer?.disconnect()
              resolve(true)
            }
          },
          { rootMargin: '200px' },
        )
        observer.observe(target)
      })
      if (!visible || controller.signal.aborted) return
    }
    try {
      const blob = await projectsApi.coverImage(resource.projectId, resource.imageId, {
        signal: controller.signal,
        silent: true,
      })
      if (controller.signal.aborted) return
      if (!['image/png', 'image/jpeg'].includes(blob.type)) throw new Error('Invalid cover')
      source.value = objectUrl = URL.createObjectURL(blob)
    } catch {
      if (!controller.signal.aborted) failed.value = true
    }
  },
  { immediate: true },
)
async function restoreFocus() {
  await nextTick()
  trigger.value?.focus()
}
</script>
<template>
  <span class="project-cover-wrap" @click.stop @keydown.stop>
    <button
      ref="trigger"
      type="button"
      class="project-cover"
      :disabled="!source"
      :aria-label="source ? t('proto.coverPreview', { name }) : t('proto.coverUnavailable')"
      @click="open = true"
    >
      <img
        v-if="source && !failed"
        referrerpolicy="no-referrer"
        :src="source"
        alt=""
        width="64"
        height="48"
        loading="lazy"
        @error="failed = true"
      />
      <folder-open-outlined v-else aria-hidden="true" />
    </button>
    <span v-if="failed" class="sr-only" role="status">{{ t('proto.coverFailed') }}</span>
    <a-modal
      :open="open"
      :title="t('proto.coverPreview', { name })"
      :footer="null"
      :mask-closable="false"
      :width="800"
      @cancel="open = false"
      @after-close="restoreFocus"
    >
      <img
        v-if="source && !failed"
        class="project-cover-preview"
        referrerpolicy="no-referrer"
        :src="source"
        :alt="name"
        width="720"
        height="480"
        @error="failed = true"
      />
      <p v-else role="status">{{ t('proto.coverFailed') }}</p>
      <a-button @click="open = false">{{ t('proto.coverClose') }}</a-button>
    </a-modal>
  </span>
</template>
<style scoped>
.project-cover-wrap {
  display: inline-flex;
  flex: 0 0 auto;
}
.project-cover {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 48px;
  padding: 0;
  overflow: hidden;
  color: var(--color-primary);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  cursor: zoom-in;
}
.project-cover:disabled {
  cursor: default;
}
.project-cover:hover {
  border-color: var(--color-primary);
}
.project-cover:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.project-cover img {
  width: 64px;
  height: 48px;
  object-fit: cover;
}
.project-cover-preview {
  display: block;
  width: 100%;
  height: auto;
  max-height: 65vh;
  object-fit: contain;
  margin-bottom: var(--space-3);
}
</style>
