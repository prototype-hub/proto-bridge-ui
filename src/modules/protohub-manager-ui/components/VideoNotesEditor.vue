<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Button as AButton,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Textarea as ATextarea,
  Select as ASelect,
} from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import { secureId } from '@/shared/utils/secure-id'
import type { PrototypePage } from '../types'
import type { VideoDraft, VideoPoint } from '../types/video-notes'
import { formatVideoTime, orderedPoints, parseVideoTime } from '../utils/video-notes'
const props = defineProps<{
  draft: VideoDraft
  pages: PrototypePage[]
  durationMs?: number
  currentTime: number
  disabled: boolean
}>()
const emit = defineEmits<{ 'update:draft': [draft: VideoDraft]; save: [] }>()
const { t } = useI18n()
const active = ref<string>(),
  timeInputs = ref<Record<string, string>>({})
const points = computed(() => orderedPoints(props.draft.points))
const options = computed(() =>
  props.pages.map((page) => ({ value: page.pageId!, label: `${page.name} · ${page.path}` })),
)
function update(fields: Partial<VideoDraft>) {
  emit('update:draft', { ...props.draft, ...fields })
}
function point(id: string, fields: Partial<VideoPoint>) {
  update({
    points: props.draft.points.map((value) => (value.id === id ? { ...value, ...fields } : value)),
  })
}
function add() {
  const id = secureId()
  update({
    points: [
      ...props.draft.points,
      {
        id,
        timeMs: Math.max(0, Math.min(props.currentTime, (props.durationMs || 1) - 1)),
        title: '',
        notes: '',
      },
    ],
  })
  active.value = id
}
function time(id: string, value: string) {
  timeInputs.value[id] = value
  point(id, { timeMs: parseVideoTime(value) ?? -1 })
}
function useCurrent(id: string) {
  const milliseconds = Math.max(0, Math.min(props.currentTime, (props.durationMs || 1) - 1))
  timeInputs.value[id] = formatVideoTime(milliseconds)
  point(id, { timeMs: milliseconds })
}
function remove(id: string) {
  update({ points: props.draft.points.filter((value) => value.id !== id) })
  active.value = undefined
}
</script>
<template>
  <a-form layout="vertical" :disabled="disabled" @finish="emit('save')">
    <a-form-item :label="t('proto.videoTitle')" :required="true">
      <a-input
        id="video-title"
        name="video-title"
        autocomplete="off"
        :value="draft.title"
        :maxlength="120"
        :aria-label="t('proto.videoTitle')"
        @update:value="update({ title: $event })"
      />
    </a-form-item>
    <a-form-item :label="t('proto.videoDescription')">
      <a-textarea
        name="video-description"
        autocomplete="off"
        :value="draft.description"
        :maxlength="4000"
        :rows="3"
        :aria-label="t('proto.videoDescription')"
        @update:value="update({ description: $event })"
      />
    </a-form-item>
    <template v-if="durationMs">
      <div class="video-point-heading">
        <h3>{{ t('proto.videoPoints') }}</h3>
        <a-button :disabled="disabled || draft.points.length >= 100" @click="add">{{
          t('proto.videoAddPoint')
        }}</a-button>
      </div>
      <p v-if="!points.length">{{ t('proto.videoNoPoints') }}</p>
      <div v-for="item in points" :key="item.id" class="video-point-edit">
        <a-button
          type="link"
          :disabled="disabled"
          :aria-expanded="active === item.id"
          @click="active = active === item.id ? undefined : item.id"
          >{{ item.timeMs >= 0 ? formatVideoTime(item.timeMs) : t('proto.videoTimeInvalid') }} ·
          {{ item.title || t('proto.videoNewPoint') }}</a-button
        >
        <div v-if="active === item.id" class="video-point-fields">
          <a-form-item
            :label="t('proto.videoPointTime')"
            :required="true"
            :validate-status="item.timeMs < 0 || item.timeMs >= durationMs ? 'error' : undefined"
            :help="
              item.timeMs < 0 || item.timeMs >= durationMs ? t('proto.videoTimeInvalid') : undefined
            "
          >
            <a-input
              :value="timeInputs[item.id] ?? formatVideoTime(item.timeMs)"
              :name="`point-time-${item.id}`"
              autocomplete="off"
              :aria-label="t('proto.videoPointTime')"
              placeholder="00:00:12.500"
              @update:value="time(item.id, $event)"
            />
            <a-button type="link" :disabled="disabled" @click="useCurrent(item.id)">{{
              t('proto.videoUseCurrent')
            }}</a-button>
          </a-form-item>
          <a-form-item :label="t('proto.videoPointTitle')" :required="true"
            ><a-input
              :value="item.title"
              :name="`point-title-${item.id}`"
              autocomplete="off"
              :maxlength="120"
              :aria-label="t('proto.videoPointTitle')"
              @update:value="point(item.id, { title: $event })"
          /></a-form-item>
          <a-form-item :label="t('proto.videoPointNotes')"
            ><a-textarea
              :value="item.notes"
              :name="`point-notes-${item.id}`"
              autocomplete="off"
              :maxlength="4000"
              :rows="3"
              :aria-label="t('proto.videoPointNotes')"
              @update:value="point(item.id, { notes: $event })"
          /></a-form-item>
          <a-form-item :label="t('proto.videoPointPage')"
            ><a-select
              :value="item.pageId"
              allow-clear
              show-search
              option-filter-prop="label"
              :options="options"
              :aria-label="t('proto.videoPointPage')"
              @update:value="
                point(item.id, { pageId: typeof $event === 'string' ? $event : undefined })
              "
          /></a-form-item>
          <a-button danger :disabled="disabled" @click="remove(item.id)">{{
            t('proto.videoRemovePoint')
          }}</a-button>
        </div>
      </div>
    </template>
  </a-form>
</template>
<style scoped>
.video-point-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
h3 {
  margin: 0;
  font-size: 16px;
}
.video-point-edit {
  border-bottom: 1px solid var(--color-border);
  padding-block: var(--space-2);
}
.video-point-edit > .ant-btn {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: start;
  overflow-wrap: anywhere;
}
.video-point-fields {
  padding: var(--space-3) 0;
}
textarea {
  resize: none;
}
</style>
