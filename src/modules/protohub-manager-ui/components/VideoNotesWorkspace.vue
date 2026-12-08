<script setup lang="ts">
import HelpTooltip from '@/shared/components/HelpTooltip.vue'
import { computed, nextTick, onMounted, onScopeDispose, ref, toRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import {
  Alert as AAlert,
  Button as AButton,
  Checkbox as ACheckbox,
  Drawer as ADrawer,
  Empty as AEmpty,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Progress as AProgress,
  Skeleton as ASkeleton,
} from 'ant-design-vue'
import { ArrowLeftOutlined } from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import { useSession } from '@/app/stores/session'
import { usePermissions } from '@/shared/auth/provider'
import { protoPermissions as p } from '../routes/permissions'
import { projectAllows } from '../utils/project-access'
import { formatVideoTime, orderedPoints, videoPages } from '../utils/video-notes'
import { useVideoNotes } from '../hooks/useVideoNotes'
import type { Project, PrototypePage, Revision } from '../types'
import VideoNotesPlayer from './VideoNotesPlayer.vue'
import VideoNotesEditor from './VideoNotesEditor.vue'
const props = defineProps<{
  revision: Revision
  project?: Project
  pages: PrototypePage[]
  allowed: boolean
}>()
const emit = defineEmits<{ close: []; page: [pageId: string] }>()
const { t } = useI18n(),
  session = useSession(),
  permissions = usePermissions()
const readable = computed(
  () => props.allowed && projectAllows(props.project, 'read') && permissions.can(p.version.query),
)
const editable = computed(
  () => readable.value && projectAllows(props.project, 'edit') && permissions.can(p.version.save),
)
const state = useVideoNotes(
  toRef(props, 'revision'),
  toRef(props, 'pages'),
  readable,
  editable,
  computed(() => session.user?.id || ''),
)
const heading = ref<HTMLElement>(),
  detailHeading = ref<HTMLElement>(),
  editorHeading = ref<HTMLElement>(),
  feedback = ref<HTMLElement>()
const player = ref<InstanceType<typeof VideoNotesPlayer>>(),
  picker = ref<HTMLInputElement>(),
  currentTime = ref(0)
const availablePages = computed(() => videoPages(props.pages))
const points = computed(() => orderedPoints(state.selected.value?.points || []))
const detail = computed(() => !!state.selected.value || !!state.mode.value)
function pageName(id: string) {
  return (
    availablePages.value.find((page) => page.pageId === id)?.name || t('proto.videoPageUnavailable')
  )
}
function choose(event: Event) {
  const input = event.target as HTMLInputElement
  state.choose(input.files?.[0])
  input.value = ''
}
async function close() {
  if (await state.canLeave()) emit('close')
}
async function back() {
  if (await state.select()) await nextTick(() => heading.value?.focus())
}
async function seek(time: number) {
  if (!state.mediaUrl.value) await state.loadMedia()
  await nextTick()
  player.value?.seek(time)
}
async function openPage(pageId: string) {
  if (
    !readable.value ||
    !availablePages.value.some((page) => page.pageId === pageId) ||
    !(await state.cancelEdit())
  )
    return
  emit('page', pageId)
}
async function save() {
  await state.save()
  if (state.writeError.value) await nextTick(() => feedback.value?.focus())
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (state.dirty.value || state.blocked.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onMounted(() => {
  heading.value?.focus()
  window.addEventListener('beforeunload', beforeUnload)
})
onScopeDispose(() => window.removeEventListener('beforeunload', beforeUnload))
onBeforeRouteLeave(() => state.canLeave())
onBeforeRouteUpdate(async (to, from) =>
  to.query.pageId !== from.query.pageId ? state.cancelEdit() : state.canLeave(),
)
watch([() => state.selected.value?.id, state.mode], async () => {
  if (state.mode.value) player.value?.pause()
  await nextTick()
  ;(state.mode.value ? editorHeading.value : detailHeading.value || heading.value)?.focus()
})
watch(
  () => state.selected.value?.id,
  () => {
    currentTime.value = 0
  },
)
defineExpose({ canLeave: state.canLeave, blocked: state.blocked })
</script>
<template>
  <a-drawer
    :open="true"
    width="min(1240px, 100vw)"
    :closable="true"
    :mask-closable="false"
    :keyboard="!state.busy.value"
    root-class-name="video-notes-drawer"
    @close="close"
  >
    <template #title
      ><div class="video-workspace-title">
        <a-button
          type="text"
          :aria-label="t('common.close')"
          :disabled="state.busy.value"
          @click="close"
          ><arrow-left-outlined aria-hidden="true"
        /></a-button>
        <h2 ref="heading" tabindex="-1">{{ t('proto.videoNotes') }}</h2>
      </div></template
    >
    <section
      class="video-notes"
      :class="{ 'has-detail': detail, 'has-editor': !!state.mode.value }"
    >
      <a-alert
        v-if="state.error.value"
        type="error"
        show-icon
        :message="state.error.value"
        role="alert"
        ><template #action
          ><a-button @click="state.load">{{ t('common.retry') }}</a-button></template
        ></a-alert
      >
      <p v-if="state.notice.value" class="video-notice" role="status">{{ state.notice.value }}</p>
      <div class="video-workspace-grid">
        <aside class="video-browser" :aria-label="t('proto.videoList')">
          <div class="video-section-header">
            <h3>{{ t('proto.videoList') }}</h3>
            <a-button
              v-if="editable"
              type="primary"
              :disabled="state.blocked.value"
              @click="state.edit('upload')"
              >{{ t('proto.videoUpload') }}</a-button
            >
          </div>
          <a-skeleton v-if="state.loading.value" active :paragraph="{ rows: 4 }" />
          <a-empty
            v-else-if="!state.error.value && !state.rows.value.length"
            :description="t('proto.videoEmpty')"
          />
          <ul v-else class="video-list">
            <li v-for="row in state.rows.value" :key="row.id">
              <a-button
                type="text"
                :class="{ selected: state.selected.value?.id === row.id }"
                :aria-current="state.selected.value?.id === row.id ? 'true' : undefined"
                :disabled="state.busy.value"
                @click="state.select(row)"
                ><strong>{{ row.title }}</strong
                ><span>{{ formatVideoTime(row.durationMs) }}</span></a-button
              >
            </li>
          </ul>
        </aside>
        <section v-if="detail" class="video-detail">
          <a-button class="video-back" :disabled="state.busy.value" @click="back"
            ><arrow-left-outlined aria-hidden="true" />{{ t('proto.videoBack') }}</a-button
          >
          <template v-if="state.selected.value">
            <div class="video-detail-header">
              <div>
                <h3 ref="detailHeading" tabindex="-1">{{ state.selected.value.title }}</h3>
                <p v-if="state.selected.value.description" class="video-description">
                  {{ state.selected.value.description }}
                </p>
              </div>
              <div v-if="editable && !state.mode.value" class="video-actions">
                <a-button :disabled="state.blocked.value" @click="state.edit('edit')">{{
                  t('proto.videoEdit')
                }}</a-button
                ><a-button danger :disabled="state.blocked.value" @click="state.remove()">{{
                  t('proto.videoDelete')
                }}</a-button>
              </div>
            </div>
            <div class="video-content-grid">
              <div class="video-media-column">
                <video-notes-player
                  ref="player"
                  :video="state.selected.value"
                  :src="state.mediaUrl.value"
                  :caption-src="state.captionUrl.value"
                  :loading="state.mediaLoading.value"
                  :error="state.mediaError.value"
                  @load="state.loadMedia"
                  @cancel="state.clearMedia"
                  @time="currentTime = $event"
                />
                <div class="video-downloads">
                  <a-button :loading="state.downloadBusy.value" @click="state.downloadOriginal()">{{
                    t('proto.videoDownload')
                  }}</a-button
                  ><a-button
                    v-if="state.selected.value.caption"
                    :disabled="state.downloadBusy.value"
                    @click="state.downloadOriginal(true)"
                    >{{ t('proto.videoDownloadCaption') }}</a-button
                  >
                </div>
                <section v-if="!state.mode.value" class="video-caption-section">
                  <div class="video-section-header">
                    <h4>{{ t('proto.videoCaption') }}</h4>
                    <a-button
                      v-if="editable"
                      :disabled="state.blocked.value"
                      @click="state.edit('caption')"
                      >{{
                        t(
                          state.selected.value.caption
                            ? 'proto.videoReplaceCaption'
                            : 'proto.videoAddCaption',
                        )
                      }}</a-button
                    >
                  </div>
                  <p>
                    {{
                      state.selected.value.caption
                        ? `${state.selected.value.caption.label} · ${state.selected.value.caption.language}`
                        : t('proto.videoNoCaption')
                    }}
                  </p>
                  <a-button
                    v-if="editable && state.selected.value.caption"
                    danger
                    :disabled="state.blocked.value"
                    @click="state.remove(true)"
                    >{{ t('proto.videoRemoveCaption') }}</a-button
                  >
                </section>
              </div>
              <section
                v-if="!state.mode.value"
                class="video-points"
                :aria-label="t('proto.videoPoints')"
              >
                <div class="video-section-header">
                  <h4>{{ t('proto.videoPoints') }}</h4>
                  <a-button
                    v-if="editable"
                    :disabled="state.blocked.value"
                    @click="state.edit('edit')"
                    >{{ t('proto.videoEditPoints') }}</a-button
                  >
                </div>
                <p v-if="!points.length">{{ t('proto.videoNoPoints') }}</p>
                <ol v-else class="video-point-list">
                  <li v-for="point in points" :key="point.id">
                    <a-button type="link" @click="seek(point.timeMs)"
                      ><time>{{ formatVideoTime(point.timeMs) }}</time
                      ><strong>{{ point.title }}</strong></a-button
                    >
                    <p v-if="point.notes">{{ point.notes }}</p>
                    <a-button
                      v-if="point.pageId"
                      type="link"
                      :disabled="
                        !availablePages.some((page) => page.pageId === point.pageId) ||
                        state.blocked.value
                      "
                      @click="openPage(point.pageId)"
                      >{{ t('proto.videoOpenPage', { name: pageName(point.pageId) }) }}</a-button
                    >
                  </li>
                </ol>
              </section>
              <section v-else class="video-editor">
                <h4 ref="editorHeading" tabindex="-1">
                  {{ t(state.mode.value === 'caption' ? 'proto.videoCaption' : 'proto.videoEdit') }}
                </h4>
                <video-notes-editor
                  v-if="state.mode.value === 'edit'"
                  :draft="state.draft"
                  :pages="availablePages"
                  :duration-ms="state.selected.value.durationMs"
                  :current-time="currentTime"
                  :disabled="state.blocked.value"
                  @update:draft="Object.assign(state.draft, $event)"
                  @save="save"
                />
              </section>
            </div>
          </template>
          <section v-if="state.mode.value === 'upload'" class="video-upload-editor">
            <h3 ref="editorHeading" tabindex="-1">{{ t('proto.videoUpload') }}</h3>
            <video-notes-editor
              :draft="state.draft"
              :pages="availablePages"
              :current-time="0"
              :disabled="state.blocked.value"
              @update:draft="Object.assign(state.draft, $event)"
              @save="save"
            />
          </section>
          <a-form
            v-if="state.mode.value === 'upload' || state.mode.value === 'caption'"
            layout="vertical"
            class="video-file-form"
            :disabled="state.blocked.value"
            @finish="save"
          >
            <a-form-item
              v-if="state.mode.value === 'caption'"
              :label="t('proto.videoCaptionLanguage')"
              :required="true"
              ><a-input
                v-model:value="state.language.value"
                name="caption-language"
                autocomplete="off"
                :maxlength="80"
                :aria-label="t('proto.videoCaptionLanguage')"
                placeholder="zh-CN"
            /></a-form-item>
            <a-form-item
              v-if="state.mode.value === 'caption'"
              :label="t('proto.videoCaptionLabel')"
              :required="true"
              ><a-input
                v-model:value="state.label.value"
                name="caption-label"
                autocomplete="off"
                :maxlength="80"
                :aria-label="t('proto.videoCaptionLabel')"
            /></a-form-item>
            <a-form-item
              :label="
                t(state.mode.value === 'caption' ? 'proto.videoCaptionFile' : 'proto.videoFile')
              "
              :required="true"
              ><input
                ref="picker"
                class="video-file-input"
                hidden
                type="file"
                :accept="state.mode.value === 'caption' ? '.vtt,text/vtt' : '.mp4,video/mp4'"
                :aria-label="
                  t(state.mode.value === 'caption' ? 'proto.videoCaptionFile' : 'proto.videoFile')
                "
                :disabled="state.blocked.value"
                @change="choose"
              /><a-button :disabled="state.blocked.value" @click="picker?.click()">{{
                t('proto.videoChooseFile')
              }}</a-button>
              <p v-if="state.file.value" class="video-filename">{{ state.file.value.name }}</p>
              <help-tooltip :label="t('proto.feedbackHelp')">
                {{
                  t(
                    state.mode.value === 'caption'
                      ? 'proto.videoCaptionHint'
                      : 'proto.videoFileHint',
                  )
                }}
              </help-tooltip></a-form-item
            >
            <a-form-item v-if="state.mode.value === 'upload'"
              ><a-checkbox
                v-model:checked="state.rightsConfirmed.value"
                :disabled="state.blocked.value"
                >{{ t('proto.videoRights') }}</a-checkbox
              ></a-form-item
            >
          </a-form>
          <div v-if="state.writeError.value" ref="feedback" tabindex="-1" role="alert">
            <a-alert type="error" show-icon :message="state.writeError.value" />
          </div>
          <div v-if="state.unknown.value" class="video-recovery">
            <p>{{ t('proto.videoRetryHint') }}</p>
            <a-button type="primary" :loading="state.busy.value" @click="state.retry">{{
              t('proto.videoRetry')
            }}</a-button>
          </div>
          <a-button
            v-if="state.conflict.value"
            :disabled="state.blocked.value"
            @click="state.reload"
            >{{ t('proto.videoReload') }}</a-button
          >
          <div
            v-if="
              state.busy.value && (state.mode.value === 'upload' || state.mode.value === 'caption')
            "
            class="video-upload-progress"
            aria-live="polite"
          >
            <a-progress
              :percent="state.progress.value"
              :status="state.progress.value < 100 ? 'active' : 'normal'"
            /><span>{{
              t(state.progress.value < 100 ? 'proto.videoUploading' : 'proto.videoProcessing')
            }}</span>
          </div>
        </section>
        <a-empty
          v-else-if="state.rows.value.length"
          class="video-detail-empty"
          :description="t('proto.videoSelect')"
        />
      </div>
    </section>
    <template v-if="state.mode.value" #footer
      ><div class="video-editor-footer">
        <a-button :disabled="state.busy.value" @click="state.cancelEdit">{{
          t('common.cancel')
        }}</a-button
        ><a-button
          type="primary"
          :disabled="state.unknown.value"
          :loading="state.busy.value"
          @click="save"
          >{{ t(state.mode.value === 'upload' ? 'proto.videoUpload' : 'common.save') }}</a-button
        >
      </div></template
    >
  </a-drawer>
</template>
<style scoped>
.video-notes {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
.video-notice {
  margin: 0;
}
.video-workspace-title,
.video-section-header,
.video-actions,
.video-downloads,
.video-editor-footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.video-workspace-title h2 {
  margin: 0;
  font-size: 18px;
}
.video-section-header {
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.video-section-header h3,
.video-section-header h4,
.video-detail h3,
.video-detail h4 {
  margin: 0;
  font-size: 16px;
  overflow-wrap: anywhere;
}
.video-workspace-grid {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: var(--space-6);
}
.video-browser {
  min-width: 0;
  border-inline-end: 1px solid var(--color-border);
  padding-inline-end: var(--space-4);
}
.video-list,
.video-point-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.video-list li {
  margin-block-end: var(--space-2);
}
.video-list .ant-btn {
  display: grid;
  gap: var(--space-1);
  width: 100%;
  height: auto;
  padding: var(--space-3);
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}
.video-list .ant-btn span {
  font-size: 12px;
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}
.video-list .selected {
  background: var(--color-background);
  color: var(--color-primary);
}
.video-detail,
.video-media-column,
.video-editor {
  min-width: 0;
}
.video-detail {
  display: grid;
  align-content: start;
  gap: var(--space-4);
}
.video-detail-header {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: var(--space-3);
}
.video-detail-header > div {
  min-width: 0;
}
.video-description,
.video-point-list p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: var(--space-2) 0;
}
.video-description {
  max-width: 70ch;
}
.video-content-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(240px, 1fr);
  gap: var(--space-4);
}
.video-media-column {
  display: grid;
  align-content: start;
  gap: var(--space-4);
}
.video-point-list li {
  border-bottom: 1px solid var(--color-border);
  padding-block: var(--space-3);
}
.video-point-list .ant-btn {
  max-width: 100%;
  height: auto;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: start;
  padding-inline: 0;
}
.video-point-list time {
  margin-inline-end: var(--space-2);
  font-variant-numeric: tabular-nums;
}
.video-editor h4,
.video-upload-editor h3 {
  margin-bottom: var(--space-4);
}
.video-upload-editor,
.video-file-form {
  max-width: 640px;
}
.video-caption-section p,
.video-file-hint {
  color: var(--color-muted);
}
.video-filename {
  overflow-wrap: anywhere;
  margin: var(--space-2) 0;
}
.video-notes input.video-file-input {
  display: none;
}
.video-recovery {
  display: grid;
  justify-items: start;
  gap: var(--space-2);
}
.video-editor-footer {
  justify-content: flex-end;
  padding-bottom: env(safe-area-inset-bottom);
}
.video-back {
  display: none;
  justify-self: start;
}
.video-detail-empty {
  align-self: center;
}
.video-upload-progress {
  max-width: 640px;
}
:deep(.ant-checkbox-wrapper) {
  align-items: start;
}
:deep(.ant-checkbox) {
  margin-top: 4px;
}
:deep(textarea) {
  resize: none;
}
h2:focus-visible,
h3:focus-visible,
h4:focus-visible,
[role='alert']:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}
@media (max-width: 900px) {
  .video-content-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 600px) {
  .video-workspace-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .video-browser {
    border: 0;
    padding: 0;
  }
  .has-detail .video-browser,
  .video-detail-empty {
    display: none;
  }
  .video-back {
    display: inline-flex;
  }
  .video-detail-header {
    flex-direction: column;
  }
  .video-actions {
    width: 100%;
  }
  .has-editor .video-media-column {
    display: none;
  }
  .video-section-header {
    align-items: start;
  }
}
</style>
<style>
.video-notes-drawer .ant-drawer-body {
  overscroll-behavior: contain;
}
</style>
