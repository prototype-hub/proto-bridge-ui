<script setup lang="ts">
import ProQuery from '@/shared/components/ProQuery.vue'
import HelpTooltip from '@/shared/components/HelpTooltip.vue'
import { computed, nextTick, onMounted, onScopeDispose, ref, toRef, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useSession } from '@/app/stores/session'
import {
  Alert as AAlert,
  Button as AButton,
  Empty as AEmpty,
  Pagination as APagination,
  Tag as ATag,
} from 'ant-design-vue'
import {
  DownloadOutlined,
  FileImageOutlined,
  FileTextOutlined,
  PlusOutlined,
  LinkOutlined,
} from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import type { Project, Revision } from '../types'
import type { MaterialType, RevisionMaterial } from '../types/revision-material'
import { usePermissions } from '@/shared/auth/provider'
import { protoPermissions as p } from '../routes/permissions'
import { projectAllows } from '../utils/project-access'
import { useRevisionMaterials } from '../hooks/useRevisionMaterials'
import { validLinkUrl, validSourceUrl } from '../utils/material-source'
import MaterialSourceFields from './MaterialSourceFields.vue'
import MaterialVisualPreview from './MaterialVisualPreview.vue'
import LoadState from '@/shared/components/LoadState.vue'
const props = defineProps<{
  revision: Revision
  project?: Project
  allowed: boolean
  materialId?: string
}>()
const emit = defineEmits<{ close: [] }>()
const { t, locale } = useI18n(),
  permissions = usePermissions()
const readable = computed(
  () => props.allowed && projectAllows(props.project, 'read') && permissions.can(p.version.query),
)
const editable = computed(
  () => readable.value && projectAllows(props.project, 'edit') && permissions.can(p.version.save),
)
const session = useSession()
const state = useRevisionMaterials(
  toRef(props, 'revision'),
  readable,
  editable,
  computed(() => session.user?.id || ''),
)
onBeforeRouteLeave(() => state.canLeave())
function beforeUnload(event: BeforeUnloadEvent) {
  if (state.dirty.value || state.blocked.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
window.addEventListener('beforeunload', beforeUnload)
onScopeDispose(() => window.removeEventListener('beforeunload', beforeUnload))
const heading = ref<HTMLElement>(),
  editorHeading = ref<HTMLElement>(),
  linkTrigger = ref<{ $el: HTMLElement }>(),
  uploadTrigger = ref<{ $el: HTMLElement }>()
const picker = ref<HTMLInputElement>()
const textContent = ref<HTMLElement>()
const textHeading = ref<HTMLElement>()
let returnTrigger: HTMLElement | undefined
let returnToLink = false
const sourceLink = computed(() =>
  (state.selected.value?.materialType === 'link' ? validLinkUrl : validSourceUrl)(
    state.selected.value?.sourceUrl,
  )
    ? state.selected.value?.sourceUrl || ''
    : '',
)
const sourceHost = computed(() => (sourceLink.value ? new URL(sourceLink.value).host : ''))
const linkForm = computed(
  () => state.mode.value === 'link' || state.selected.value?.materialType === 'link',
)
const pdf = computed(() => state.selected.value?.mediaType === 'application/pdf')
const fieldErrors = computed(() => Object.values(state.formErrors).some(Boolean))
function name(row: RevisionMaterial) {
  return row.materialType === 'link' ? row.sourceName || '' : row.fileName || ''
}
function kind(type: MaterialType) {
  return t(
    type === 'link'
      ? 'proto.materialLink'
      : type === 'prototype'
        ? 'proto.materialPrototype'
        : type === 'image'
          ? 'proto.materialImage'
          : 'proto.materialDocument',
  )
}
async function openEditor(
  next: 'view' | 'upload' | 'source' | 'link',
  event: Event,
  row?: RevisionMaterial,
) {
  const target = event.currentTarget as HTMLElement
  await state.openEditor(next, row)
  if (state.mode.value === next && target.closest('.materials-browser')) {
    returnTrigger = target
    returnToLink = next === 'link' || row?.materialType === 'link'
  }
}
function restoreFocus() {
  const target = returnTrigger?.isConnected
    ? returnTrigger
    : (returnToLink ? linkTrigger.value?.$el : uploadTrigger.value?.$el) || heading.value
  target?.focus()
}
const textStatus = computed(
  () => state.text.value?.status || state.selected.value?.textStatus || 'NOT_EXTRACTED',
)
function extractedTime(value: number) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    value,
  )
}
function size(bytes: number) {
  return `${(bytes / (bytes >= 1048576 ? 1048576 : 1024)).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${bytes >= 1048576 ? 'MiB' : 'KiB'}`
}
async function back() {
  if (await state.canLeave()) emit('close')
}
async function backToList() {
  if (await state.closeEditor()) await nextTick(restoreFocus)
}
async function cancelEdit() {
  if (state.selected.value) await state.openEditor('view', state.selected.value)
  else await backToList()
}
async function removeMaterial(row: RevisionMaterial) {
  if (await state.remove(row)) await nextTick(restoreFocus)
}
async function submit() {
  await state.save()
  await nextTick()
  if (fieldErrors.value)
    document.querySelector<HTMLElement>('.material-editor [aria-invalid="true"]')?.focus()
  else if (state.writeError.value)
    document.querySelector<HTMLElement>('.material-editor [role="alert"]')?.focus()
  else if (!state.mode.value) restoreFocus()
}
async function readText(extract = false) {
  const id = state.selected.value?.id
  const accepted = await state.loadText(extract)
  await nextTick()
  if (accepted && state.mode.value === 'view' && state.selected.value?.id === id)
    (state.text.value?.status === 'READY' ? textContent.value : textHeading.value)?.focus()
}
async function showPreview(page: number) {
  const row = state.selected.value
  if (!row) return
  const entering = !state.previewPages.value && !state.previewUrl.value
  await state.preview(row, page)
  await nextTick()
  if (entering && state.selected.value?.id === row.id)
    document
      .querySelector<HTMLElement>(
        state.previewUrl.value ? '.material-visual-viewport' : '.material-visual [role="alert"]',
      )
      ?.focus()
}
watch(state.mode, async (value) => {
  if (value) await nextTick(() => editorHeading.value?.focus())
})
onMounted(async () => {
  await nextTick()
  heading.value?.focus()
  if (props.materialId) await state.locate(props.materialId)
})
defineExpose({ canLeave: state.canLeave })
</script>
<template>
  <section
    class="revision-materials"
    :class="{ 'has-editor': state.mode.value }"
    :aria-label="t('proto.materials')"
  >
    <header class="materials-context">
      <h2 ref="heading" tabindex="-1">
        {{ project?.name || revision.projectId }}
        <span class="muted">/ {{ revision.versionName }}</span>
      </h2>
      <p class="materials-fixed">
        <span class="muted">{{ t('proto.workItemFixedRevision') }}</span>
        <span>{{ revision.id }}</span>
      </p>
      <p class="muted">{{ t('proto.materialsContext') }}</p>
    </header>
    <a-alert v-if="!editable && readable" type="info" :message="t('proto.materialReadOnly')" />
    <a-alert
      v-if="state.unknown.value"
      role="alert"
      type="warning"
      show-icon
      :message="t('proto.materialUnknown')"
    >
      <template #action
        ><a-button :loading="state.busy.value" @click="state.retry">{{
          t('proto.materialRetry')
        }}</a-button></template
      >
    </a-alert>
    <p v-if="state.notice.value" class="materials-notice" role="status">{{ state.notice.value }}</p>
    <div class="materials-body">
      <section class="materials-browser" :aria-label="t('proto.materialAttachments')">
        <div class="materials-prototype">
          <div>
            <strong>{{ t('proto.materialPrototype') }}</strong>
            <p class="muted">
              {{
                state.prototype.value?.sourceName ||
                state.prototype.value?.sourceTool ||
                t('proto.materialSourceMissing')
              }}
            </p>
          </div>
          <a-button
            v-if="state.prototype.value"
            :disabled="state.blocked.value"
            @click="openEditor('view', $event, state.prototype.value)"
            >{{ t('proto.materialView') }}</a-button
          >
          <a-button
            v-else-if="editable"
            :disabled="state.blocked.value || state.loading.value"
            @click="openEditor('source', $event)"
            >{{ t('proto.materialSourceAdd') }}</a-button
          >
        </div>
        <div class="materials-toolbar">
          <pro-query
            fixed
            :fields="[
              {
                key: 'type',
                label: 'proto.materialFilter',
                type: 'select',
                termType: 'eq',
                operators: ['eq'],
                options: [
                  { value: '', label: t('proto.materialAll') },
                  { value: 'image', label: t('proto.materialImage') },
                  { value: 'document', label: t('proto.materialDocument') },
                  { value: 'link', label: t('proto.materialLink') },
                ],
              },
            ]"
            :values="{ type: state.filter.value }"
            :disabled="state.blocked.value"
            :loading="state.loading.value"
            @update:values="state.changeFilter(String($event.type ?? '') as MaterialType | '')"
            @search="state.load"
          />

          <div v-if="editable" class="materials-add-actions">
            <a-button
              ref="linkTrigger"
              :disabled="state.blocked.value"
              @click="openEditor('link', $event)"
              ><link-outlined aria-hidden="true" />{{ t('proto.materialLinkAdd') }}</a-button
            >
            <a-button
              v-if="editable"
              ref="uploadTrigger"
              type="primary"
              :disabled="state.blocked.value"
              @click="openEditor('upload', $event)"
              ><plus-outlined aria-hidden="true" />{{ t('proto.materialUpload') }}</a-button
            >
          </div>
        </div>
        <load-state
          :loading="state.loading.value || (state.textLoading.value && !state.mode.value)"
          :error="state.error.value"
          @retry="materialId && !state.mode.value ? state.locate(materialId) : state.refresh()"
        >
          <template v-if="state.report.value">
            <p class="muted materials-result" role="status">
              {{ t('proto.materialCount', { count: state.report.value.total }) }}
            </p>
            <a-empty
              v-if="!state.report.value.data.length"
              :description="
                t(state.filter.value ? 'proto.materialNoMatches' : 'proto.materialEmpty')
              "
            >
              <p v-if="!state.filter.value" class="muted">{{ t('proto.materialEmptyHint') }}</p>
            </a-empty>
            <ul v-else class="materials-list">
              <li
                v-for="row in state.report.value.data"
                :key="row.id"
                :class="{ selected: state.selected.value?.id === row.id }"
              >
                <link-outlined
                  v-if="row.materialType === 'link'"
                  class="material-type-icon"
                  aria-hidden="true"
                />
                <file-image-outlined
                  v-else-if="row.materialType === 'image'"
                  class="material-type-icon"
                  aria-hidden="true"
                /><file-text-outlined v-else class="material-type-icon" aria-hidden="true" />
                <div class="material-row-info">
                  <strong>{{ name(row) }}</strong
                  ><span class="muted"
                    >{{ kind(row.materialType)
                    }}<template v-if="row.materialType !== 'link'">
                      · {{ size(row.fileSize || 0) }}</template
                    ></span
                  >
                  <span
                    v-if="row.materialType === 'link' || row.sourceName || row.sourceTool"
                    class="muted"
                    >{{
                      row.materialType === 'link' ? row.sourceUrl : row.sourceName || row.sourceTool
                    }}</span
                  >
                  <span v-if="row.materialType === 'document'" class="material-text-summary">{{
                    t(`proto.materialTextStatus_${row.textStatus || 'NOT_EXTRACTED'}`)
                  }}</span>
                </div>
                <div class="material-row-actions">
                  <a-button
                    :disabled="state.blocked.value"
                    :aria-label="`${t('proto.materialView')}: ${name(row)}`"
                    @click="openEditor('view', $event, row)"
                    >{{ t('proto.materialView') }}</a-button
                  >
                  <a-button
                    v-if="row.materialType !== 'link'"
                    :disabled="state.binaryBusy.value || state.blocked.value"
                    :aria-label="`${t('proto.materialDownload')}: ${name(row)}`"
                    @click="state.content(row)"
                    ><download-outlined aria-hidden="true" />{{
                      t('proto.materialDownload')
                    }}</a-button
                  >
                </div>
              </li>
            </ul>
            <a-pagination
              v-if="state.report.value.total > 20"
              class="materials-pagination"
              :current="state.report.value.pageIndex + 1"
              :page-size="20"
              :total="state.report.value.total"
              :show-size-changer="false"
              :responsive="true"
              :disabled="state.blocked.value || state.loading.value"
              @change="state.page"
            />
          </template>
        </load-state>
      </section>
      <aside
        v-if="state.mode.value"
        class="material-editor"
        :aria-label="t('proto.materialDetails')"
      >
        <div class="material-editor-heading">
          <h3 ref="editorHeading" tabindex="-1">
            {{
              t(
                state.mode.value === 'upload'
                  ? 'proto.materialUploadTitle'
                  : linkForm && state.mode.value !== 'view'
                    ? state.selected.value
                      ? 'proto.materialLinkEdit'
                      : 'proto.materialLinkAddTitle'
                    : state.mode.value === 'source'
                      ? 'proto.materialSourceEdit'
                      : 'proto.materialDetails',
              )
            }}
          </h3>
          <a-button :disabled="state.blocked.value" @click="backToList">{{
            t('proto.materialBackToList')
          }}</a-button>
        </div>
        <a-alert
          v-if="state.writeError.value && !fieldErrors"
          tabindex="-1"
          role="alert"
          type="error"
          :message="state.writeError.value"
        />
        <a-button v-if="state.conflict.value" @click="state.refresh">{{
          t('proto.materialRefresh')
        }}</a-button>
        <template v-if="state.mode.value === 'view' && state.selected.value">
          <div class="material-detail-name">
            <strong>{{ name(state.selected.value) }}</strong
            ><a-tag>{{
              state.selected.value.materialType === 'link'
                ? kind('link')
                : size(state.selected.value.fileSize || 0)
            }}</a-tag>
          </div>
          <section v-if="state.selected.value.materialType === 'link'" class="material-link-detail">
            <p v-if="sourceHost" class="muted">{{ sourceHost }}</p>
            <a
              v-if="sourceLink"
              class="material-link-target"
              :href="sourceLink"
              target="_blank"
              rel="noopener noreferrer"
              >{{ sourceLink }}<span>{{ t('proto.materialLinkOpen') }}</span></a
            >
            <a-alert v-else type="warning" :message="t('proto.materialLinkInvalid')" />
            <p v-if="state.selected.value.sourceNotes" class="material-link-notes">
              {{ state.selected.value.sourceNotes }}
            </p>
            <p class="muted">{{ t('proto.materialLinkUnverified') }}</p>
          </section>
          <material-visual-preview
            v-if="state.selected.value.materialType === 'image' || pdf"
            :key="state.selected.value.id"
            :src="state.previewUrl.value"
            :title="name(state.selected.value)"
            :loading="state.binaryBusy.value"
            :error="state.previewError.value"
            :pdf="pdf"
            :page="state.previewPage.value"
            :pages="state.previewPages.value"
            :width="state.previewWidth.value"
            :height="state.previewHeight.value"
            @request="showPreview"
            @failed="state.previewFailed"
          />
          <div v-if="state.selected.value.materialType !== 'link'" class="material-read-actions">
            <a-button
              :disabled="state.binaryBusy.value"
              @click="state.content(state.selected.value)"
              ><download-outlined aria-hidden="true" />{{ t('proto.materialDownload') }}</a-button
            >
          </div>
          <section
            v-if="state.selected.value.materialType === 'document'"
            class="material-text"
            :aria-label="t('proto.materialText')"
            :aria-busy="state.textLoading.value"
          >
            <div class="material-text-heading" role="status">
              <h4 ref="textHeading" tabindex="-1">{{ t('proto.materialText') }}</h4>
              <a-tag :color="textStatus === 'READY' ? 'green' : undefined">{{
                t(`proto.materialTextStatus_${textStatus}`)
              }}</a-tag>
            </div>
            <p v-if="state.textLoading.value" class="muted" role="status">
              {{ t(state.extracting.value ? 'proto.materialTextPreparing' : 'common.loading') }}
            </p>
            <a-alert
              v-else-if="state.textError.value"
              role="alert"
              type="error"
              :message="state.textError.value"
            >
              <template #action
                ><a-button @click="readText()">{{
                  t('proto.materialTextReload')
                }}</a-button></template
              >
            </a-alert>
            <template v-else-if="state.text.value">
              <template v-if="textStatus === 'READY'">
                <p class="material-text-meta muted">
                  <span>{{
                    t('proto.materialTextCount', {
                      count: state.text.value.characterCount.toLocaleString(locale),
                    })
                  }}</span>
                  <span v-if="state.text.value.extractedAt">{{
                    t('proto.materialTextExtracted', {
                      time: extractedTime(state.text.value.extractedAt),
                    })
                  }}</span>
                </p>
                <div
                  ref="textContent"
                  class="material-text-content"
                  tabindex="0"
                  role="region"
                  :aria-label="t('proto.materialText')"
                >
                  {{ state.text.value.content }}
                </div>
              </template>
              <template v-else>
                <p class="material-text-hint">{{ t(`proto.materialTextHint_${textStatus}`) }}</p>
                <a-button
                  v-if="editable && ['NOT_EXTRACTED', 'FAILED'].includes(textStatus)"
                  type="primary"
                  :disabled="state.blocked.value"
                  @click="readText(true)"
                  >{{
                    t(
                      textStatus === 'FAILED'
                        ? 'proto.materialTextRetry'
                        : 'proto.materialTextPrepare',
                    )
                  }}</a-button
                >
                <p v-else-if="!editable && textStatus === 'NOT_EXTRACTED'" class="muted">
                  {{ t('proto.materialTextReadOnly') }}
                </p>
              </template>
            </template>
            <help-tooltip :label="t('proto.materialTextGuide')">
              <p class="muted">{{ t('proto.materialTextLimits') }}</p>
            </help-tooltip>
          </section>
          <details
            v-if="state.selected.value.materialType !== 'link'"
            class="materials-help material-provenance"
          >
            <summary>{{ t('proto.materialSource') }}</summary>
            <dl class="material-source-details">
              <template
                v-for="key in ['sourceTool', 'sourceName', 'sourceNotes'] as const"
                :key="key"
                ><template v-if="state.selected.value[key]"
                  ><dt>
                    {{
                      t(
                        `proto.${key === 'sourceTool' ? 'materialTool' : key === 'sourceName' ? 'materialName' : 'materialNotes'}`,
                      )
                    }}
                  </dt>
                  <dd>{{ state.selected.value[key] }}</dd></template
                ></template
              >
              <template v-if="sourceLink"
                ><dt>{{ t('proto.materialUrl') }}</dt>
                <dd>
                  <a :href="sourceLink" target="_blank" rel="noopener noreferrer">{{
                    sourceLink
                  }}</a>
                </dd></template
              >
            </dl>
            <p v-if="!Object.values(state.form).some(Boolean)" class="muted">
              {{ t('proto.materialSourceMissing') }}
            </p>
            <p class="muted">{{ t('proto.materialSourceDeclared') }}</p>
          </details>
          <details v-if="editable" class="materials-help material-maintenance">
            <summary>{{ t('proto.materialManage') }}</summary>
            <div class="material-detail-actions">
              <a-button
                :disabled="state.blocked.value"
                @click="state.openEditor('source', state.selected.value)"
                >{{
                  t(
                    state.selected.value.materialType === 'link'
                      ? 'proto.materialLinkEdit'
                      : 'proto.materialSourceEdit',
                  )
                }}</a-button
              >
              <a-button
                :disabled="state.blocked.value"
                danger
                @click="removeMaterial(state.selected.value)"
                >{{
                  t(
                    state.selected.value.materialType === 'link'
                      ? 'proto.materialLinkRemove'
                      : 'proto.materialDelete',
                  )
                }}</a-button
              >
            </div>
          </details>
        </template>
        <form v-else class="material-form" novalidate @submit.prevent="submit">
          <template v-if="state.mode.value === 'upload'">
            <input
              ref="picker"
              class="material-file-input"
              type="file"
              accept=".png,.jpg,.jpeg,.pdf,.txt,.md,.docx,.xlsx,.pptx"
              :disabled="state.blocked.value"
              :aria-label="t('proto.materialChoose')"
              @change="state.choose(($event.target as HTMLInputElement).files?.[0])"
            />
            <help-tooltip :label="t('proto.feedbackHelp')">{{
              t('proto.materialUploadHint')
            }}</help-tooltip>
            <p v-if="state.file.value" class="material-file-selected" role="status">
              <strong>{{ state.file.value.name }}</strong> · {{ size(state.file.value.size) }}
            </p>
          </template>
          <help-tooltip v-if="linkForm" :label="t('proto.feedbackHelp')">{{
            t('proto.materialLinkHint')
          }}</help-tooltip>
          <p v-if="state.mode.value === 'source' && !state.selected.value" class="muted">
            {{ t('proto.materialSourceMissingHint') }}
          </p>
          <material-source-fields
            :model="state.form"
            :link="linkForm"
            :errors="state.formErrors"
            prefix="material-source"
            :disabled="state.blocked.value || state.conflict.value"
            @change="
              (key, value) => {
                state.form[key] = value
                delete state.formErrors[key]
                state.writeError.value = ''
              }
            "
          />
          <details v-if="!linkForm" class="materials-help">
            <summary>{{ t('proto.materialSource') }}</summary>
            <p class="muted">{{ t('proto.materialSourceDeclared') }}</p>
          </details>
          <div class="material-form-actions">
            <a-button :disabled="state.blocked.value" @click="cancelEdit">{{
              t('common.cancel')
            }}</a-button
            ><a-button
              type="primary"
              html-type="submit"
              :loading="state.busy.value"
              :disabled="state.blocked.value || state.conflict.value"
              >{{
                t(
                  linkForm
                    ? 'proto.materialLinkSave'
                    : state.mode.value === 'upload'
                      ? 'proto.materialUpload'
                      : 'proto.materialSourceSave',
                )
              }}</a-button
            >
          </div>
        </form>
      </aside>
    </div>
    <a-alert
      v-if="state.writeError.value && !state.mode.value"
      role="alert"
      type="error"
      :message="state.writeError.value"
    />
    <footer class="materials-footer">
      <span v-if="state.busy.value || state.binaryBusy.value" class="muted" role="status">{{
        t('proto.materialBusy')
      }}</span
      ><a-button :disabled="state.blocked.value" @click="back">{{
        t('proto.materialBack')
      }}</a-button>
    </footer>
  </section>
</template>
<style scoped>
.revision-materials {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
.materials-context h2 {
  margin: 0 0 var(--space-2);
  font-size: 18px;
  overflow-wrap: anywhere;
}
.materials-context p {
  margin: var(--space-1) 0;
}
.materials-fixed {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.materials-body {
  display: grid;
  min-width: 0;
}
.has-editor .materials-body {
  grid-template-columns: minmax(260px, 0.8fr) minmax(0, 1.4fr);
  gap: var(--space-6);
}
.materials-browser,
.material-editor {
  min-width: 0;
}
.materials-prototype {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  border-block: 1px solid var(--color-border);
  padding-block: var(--space-3);
}
.materials-prototype p {
  margin: var(--space-1) 0 0;
  overflow-wrap: anywhere;
}
.materials-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: var(--space-4);
}
.materials-add-actions,
.material-read-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.material-read-actions {
  margin-top: var(--space-4);
}
.material-link-detail {
  display: grid;
  gap: var(--space-3);
  margin-block: var(--space-4);
}
.material-link-detail p {
  margin: 0;
  line-height: 1.6;
}
.material-link-target {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-4);
  background: var(--color-background);
  overflow-wrap: anywhere;
}
.material-link-target span {
  font-weight: 600;
}
.material-link-target:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}
.material-link-notes {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.material-maintenance {
  margin-top: var(--space-4);
}
.materials-toolbar label {
  display: grid;
  gap: var(--space-1);
  font-size: 12px;
}
.materials-toolbar select {
  color: var(--color-text);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  min-height: 32px;
  padding: var(--space-1) var(--space-2);
}
.materials-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.materials-list li {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  gap: var(--space-2);
  align-items: start;
  border-bottom: 1px solid var(--color-border);
  padding-block: var(--space-4);
}
.materials-list li.selected {
  background: var(--color-background);
}
.material-type-icon {
  font-size: 22px;
  color: var(--color-muted);
  padding-top: var(--space-1);
}
.material-row-info {
  display: grid;
  gap: var(--space-1);
  overflow-wrap: anywhere;
}
.material-row-info .muted {
  font-size: 12px;
}
.material-row-actions {
  grid-column: 2;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.materials-result {
  margin-block: var(--space-3) 0;
  font-size: 12px;
}
.materials-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--space-4);
}
.material-editor {
  border-inline-start: 1px solid var(--color-border);
  padding-inline-start: var(--space-6);
}
.material-editor-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}
.material-editor-heading h3 {
  flex: 1;
  margin: 0;
  font-size: 16px;
}
.material-detail-name {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  overflow-wrap: anywhere;
}
.material-source-details {
  display: grid;
  gap: var(--space-2);
}
.material-source-details dt {
  color: var(--color-muted);
  font-size: 12px;
}
.material-source-details dd {
  margin: 0 0 var(--space-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.material-detail-actions,
.material-form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-4);
}
.material-form {
  display: grid;
  gap: var(--space-3);
}
.material-form p {
  margin: 0;
}
.material-form-actions {
  justify-content: flex-end;
}
.material-file-input {
  width: 100%;
  min-width: 0;
  font: inherit;
}
.material-file-selected {
  overflow-wrap: anywhere;
}
.materials-help summary {
  cursor: pointer;
}
.materials-help p {
  margin-top: var(--space-2);
  line-height: 1.5;
}
.material-text {
  margin-block: var(--space-6);
}
.material-text-heading,
.material-text-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2);
}
.material-text-heading h4 {
  margin: 0;
  font-size: 16px;
}
.material-text-meta,
.material-text-summary {
  font-size: 12px;
}
.material-text-summary {
  color: var(--color-muted);
}
.material-text-content {
  max-height: 48vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.75;
  padding: var(--space-4);
  background: var(--color-background);
  scrollbar-color: var(--color-border) var(--color-background);
}
.material-text-content:focus-visible,
.materials-help summary:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}
.material-text-content::selection {
  background: var(--color-border);
  color: var(--color-text);
}
.material-text-hint {
  line-height: 1.6;
}
.material-text-limits,
.material-provenance {
  margin-top: var(--space-4);
}
.materials-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
}
.materials-notice {
  margin: 0;
}
@media (max-width: 700px) {
  .has-editor .materials-body {
    grid-template-columns: 1fr;
  }
  .has-editor .materials-browser {
    display: none;
  }
  .material-editor {
    border: 0;
    padding: 0;
  }
  .materials-prototype {
    flex-wrap: wrap;
  }
  .materials-toolbar :deep(.ant-btn),
  .material-row-actions :deep(.ant-btn),
  .material-form-actions :deep(.ant-btn),
  .material-detail-actions :deep(.ant-btn) {
    min-height: 40px;
    height: auto;
    white-space: normal;
  }
}
</style>
