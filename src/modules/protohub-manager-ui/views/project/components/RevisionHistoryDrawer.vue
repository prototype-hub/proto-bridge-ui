<script setup lang="ts">
import HelpTooltip from '@/shared/components/HelpTooltip.vue'
import { computed, defineAsyncComponent, nextTick, toRef, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Drawer as ADrawer,
  Button as AButton,
  Tag as ATag,
  Checkbox as ACheckbox,
  Dropdown as ADropdown,
  Menu as AMenu,
  MenuItem as AMenuItem,
} from 'ant-design-vue'
import {
  EyeOutlined,
  FolderOpenOutlined,
  ProfileOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import { usePermissions } from '@/shared/auth/provider'
import type { Project, Revision, Version } from '@/modules/protohub-manager-ui/types'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import { useRevisions } from '@/modules/protohub-manager-ui/views/project/hooks/useRevisions'
import DataTable from '@/shared/components/DataTable.vue'
import LoadState from '@/shared/components/LoadState.vue'
import ActionButton from '@/shared/components/ActionButton.vue'
import TextEllipsis from '@/shared/components/TextEllipsis.vue'
import { applicationUrl } from '@/modules/protohub-manager-ui/utils/urls'
import { isPrototypeProjectType } from '@/app/modules/project-types'

const props = defineProps<{ version?: Version; project?: Project }>()
const prototypeProject = computed(() => isPrototypeProjectType(props.project?.projectType))
const RevisionQualityDrawer = defineAsyncComponent(() => import('./RevisionQualityDrawer.vue'))
const RevisionAssetsPanel = defineAsyncComponent(
  () => import('../../../components/RevisionAssetsPanel.vue'),
)
const RevisionMaterialsPanel = defineAsyncComponent(
  () => import('../../../components/RevisionMaterialsPanel.vue'),
)
const RevisionApprovalPanel = defineAsyncComponent(
  () => import('../../../components/RevisionApprovalPanel.vue'),
)
const approvalRevision = shallowRef<Revision>()
const approvalPanel = ref<InstanceType<typeof RevisionApprovalPanel>>()
async function closeApproval() {
  if (approvalPanel.value && !(await approvalPanel.value.canLeave())) return
  finishApproval()
}
function finishApproval() {
  approvalRevision.value = undefined
  void nextTick(() => assetsTrigger?.focus())
}
const emit = defineEmits<{
  close: []
  preview: [version: Version, revisionId: string]
  workItems: [version: Version, revision: Revision]
  copyInventory: [revision: Revision]
  pageDelivery: [revision: Revision]
}>()
const { t } = useI18n()
const permissions = usePermissions()
const p = computed(() => projectPermissions(props.project?.projectType))
const open = computed(
  () =>
    !!props.version &&
    projectAllows(props.project, 'read') &&
    props.version.projectId === props.project?.id &&
    permissions.can(p.value.version.query),
)
const state = useRevisions(toRef(props, 'version'), open)
const router = useRouter()
const selected = ref<string[]>([])
const qualityRevision = shallowRef<Revision>()
const assetsRevision = shallowRef<Revision>()
const materialsRevision = shallowRef<Revision>()
const materialsPanel = ref<InstanceType<typeof RevisionMaterialsPanel>>()
async function closeMaterials() {
  if (materialsPanel.value && !(await materialsPanel.value.canLeave())) return
  materialsRevision.value = undefined
  void nextTick(() => assetsTrigger?.focus())
}
function closeDrawer() {
  if (approvalRevision.value) void closeApproval()
  else if (qualityRevision.value) closeQuality()
  else if (materialsRevision.value) void closeMaterials()
  else if (assetsRevision.value) closeAssets()
  else emit('close')
}
let qualityTrigger: HTMLElement | undefined
function openQuality(revision: Revision, event: MouseEvent) {
  if (!open.value) return
  qualityTrigger = event.currentTarget as HTMLElement
  qualityRevision.value = revision
}
function closeQuality() {
  qualityRevision.value = undefined
  void nextTick(() => qualityTrigger?.focus())
}
let assetsTrigger: HTMLElement | undefined
function rememberResourceTrigger(event: MouseEvent) {
  assetsTrigger = event.currentTarget as HTMLElement
}
function openAssets(revision: Revision) {
  if (!open.value) return
  assetsRevision.value = revision
}
function closeAssets() {
  assetsRevision.value = undefined
  void nextTick(() => assetsTrigger?.focus())
}
// Selection survives cursor appends, but cannot cross a closed or replaced version scope.
watch(
  () => [open.value, props.version?.id, prototypeProject.value],
  () => {
    approvalRevision.value = undefined
    selected.value = []
    qualityRevision.value = undefined
    qualityTrigger = undefined
    assetsRevision.value = undefined
    materialsRevision.value = undefined
    assetsTrigger = undefined
  },
)
function select(id: string, checked: boolean) {
  if (!prototypeProject.value) return
  selected.value = checked
    ? [...selected.value, id].slice(0, 2)
    : selected.value.filter((value) => value !== id)
}
function compare() {
  if (!prototypeProject.value || !open.value || selected.value.length !== 2 || !props.version)
    return
  window.open(
    applicationUrl(
      router,
      router.resolve({
        name: 'PrototypeHub-revision-compare',
        params: { projectId: props.version.projectId, versionId: props.version.id },
        query: { leftRevisionId: selected.value[0], rightRevisionId: selected.value[1] },
      }).fullPath,
    ),
    '_blank',
    'noopener,noreferrer',
  )
}
const columns = computed(() => [
  ...(prototypeProject.value
    ? [{ title: t('proto.compareSelect'), key: 'select', width: 48 }]
    : []),
  { title: t('proto.revision'), dataIndex: 'id' },
  { title: t('common.actions'), key: 'actions', width: 180 },
])
</script>
<template>
  <a-drawer
    root-class-name="revision-history-drawer"
    :open="open"
    :title="
      t(
        approvalRevision
          ? 'proto.approvalTitle'
          : materialsRevision
            ? 'proto.materials'
            : assetsRevision
              ? 'proto.originalAssets'
              : 'proto.revisionHistory',
      )
    "
    :width="assetsRevision || materialsRevision ? 'min(1100px, 100vw)' : 'min(800px, 100vw)'"
    :closable="true"
    :keyboard="!approvalPanel?.blocked"
    :mask-closable="!materialsRevision && !approvalPanel?.blocked"
    @close="closeDrawer"
  >
    <revision-approval-panel
      v-if="prototypeProject && approvalRevision"
      ref="approvalPanel"
      :project="project"
      :revision="approvalRevision"
    />
    <revision-materials-panel
      v-if="prototypeProject && materialsRevision"
      ref="materialsPanel"
      :revision="materialsRevision"
      :project="project"
      :allowed="open"
      @close="closeMaterials"
    />
    <revision-assets-panel
      v-if="prototypeProject && assetsRevision"
      :revision="assetsRevision"
      :project-name="project?.name || assetsRevision.projectId"
      :allowed="open"
      :return-label="t('proto.assetsBackToHistory')"
      @close="closeAssets"
    />
    <section
      v-show="!assetsRevision && !materialsRevision && !approvalRevision"
      role="dialog"
      aria-modal="true"
      :aria-label="t('proto.revisionHistory')"
      class="stack"
    >
      <header class="history-context">
        <strong
          >{{ version?.versionName
          }}<help-tooltip v-if="prototypeProject" :label="t('proto.feedbackHelp')">
            <p class="muted">
              {{ t('proto.revisionHistoryHint') }} {{ t('proto.compareSelectionHint') }}
            </p>
          </help-tooltip></strong
        >
        <p class="muted">
          {{ t(prototypeProject ? 'proto.historyFixedContext' : 'proto.revisionHistoryHint') }}
        </p>
      </header>
      <div v-if="prototypeProject" class="history-compare-bar">
        <span aria-live="polite">{{
          t('proto.compareSelectedCount', { count: selected.length })
        }}</span>
        <a-button type="primary" :disabled="selected.length !== 2 || !open" @click="compare">{{
          t('proto.compareRevisions')
        }}</a-button>
      </div>

      <load-state
        :loading="state.loading.value && !state.rows.value.length"
        :error="state.error.value"
        :empty="!state.rows.value.length"
        @retry="state.load()"
      >
        <data-table class="history-table" :rows="state.rows.value" :columns="columns">
          <template #cell="{ record, column }">
            <a-checkbox
              v-if="column.key === 'select'"
              :aria-label="t('proto.selectRevision', { id: record.id })"
              :checked="selected.includes(record.id)"
              :disabled="selected.length === 2 && !selected.includes(record.id)"
              @change="(event) => select(record.id, event.target.checked)"
            />
            <div v-else-if="column.dataIndex === 'id'" class="history-revision">
              <div class="history-revision-title">
                <text-ellipsis :text="record.id" /><a-tag
                  v-if="record.id === version?.currentRevisionId"
                  color="green"
                  >{{ t('proto.currentRevision') }}</a-tag
                >
              </div>
              <span class="muted history-numbers"
                >{{ new Date(record.createdAt).toLocaleString() }} ·
                {{ t('proto.historyFileCount', { count: record.fileCount }) }} ·
                {{ (record.totalBytes / 1024 / 1024).toFixed(2) }} MiB</span
              >
              <p v-if="record.description" class="muted">{{ record.description }}</p>
            </div>
            <div v-else-if="column.key === 'actions'" class="history-actions">
              <action-button
                :permission="p.version.query"
                :label="t('proto.preview')"
                :icon="EyeOutlined"
                @action="version && emit('preview', version, record.id)"
              />
              <a-dropdown v-if="prototypeProject" :trigger="['click']"
                ><action-button
                  :label="t('proto.pageResources')"
                  :icon="FolderOpenOutlined"
                  @click="rememberResourceTrigger"
                /><template #overlay
                  ><a-menu
                    ><a-menu-item key="approval" @click="approvalRevision = record">{{
                      t('proto.approvalTitle')
                    }}</a-menu-item
                    ><a-menu-item key="delivery" @click="emit('pageDelivery', record)">{{
                      t('proto.pageDelivery')
                    }}</a-menu-item
                    ><a-menu-item key="materials" @click="materialsRevision = record">{{
                      t('proto.materials')
                    }}</a-menu-item
                    ><a-menu-item key="copy" @click="emit('copyInventory', record)">{{
                      t('proto.copyInventory')
                    }}</a-menu-item
                    ><a-menu-item key="assets" @click="openAssets(record)">{{
                      t('proto.originalAssets')
                    }}</a-menu-item></a-menu
                  ></template
                ></a-dropdown
              >
              <action-button
                v-if="prototypeProject"
                :permission="p.version.query"
                :label="t('proto.workItems')"
                :icon="ProfileOutlined"
                @action="version && emit('workItems', version, record)"
              />
              <action-button
                v-if="prototypeProject"
                :permission="p.version.query"
                :label="t('proto.qualityCheck')"
                :icon="SafetyCertificateOutlined"
                @click="openQuality(record, $event)"
              />
            </div>
          </template>
        </data-table>
        <a-button
          v-if="state.hasMore.value"
          :loading="state.loading.value"
          @click="state.load(true)"
        >
          {{ t('proto.loadMoreRevisions') }}
        </a-button>
      </load-state>
      <a-button @click="emit('close')">{{ t('common.close') }}</a-button>
    </section>
  </a-drawer>
  <revision-quality-drawer
    v-if="prototypeProject && qualityRevision"
    :revision="qualityRevision"
    :allowed="open"
    @close="closeQuality"
  />
</template>

<style scoped>
.history-context {
  display: grid;
  gap: var(--space-2);
}
.history-context strong {
  font-size: 18px;
  overflow-wrap: anywhere;
}
.history-context p,
.history-help p,
.history-revision p {
  margin: 0;
  overflow-wrap: anywhere;
}
.history-compare-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
}
.history-help summary {
  width: fit-content;
  cursor: pointer;
  color: var(--color-muted);
}
.history-help summary:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.history-help p {
  margin-top: var(--space-2);
}
.history-revision {
  display: grid;
  min-width: 0;
  gap: var(--space-2);
}
.history-revision-title,
.history-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}
.history-revision-title > :first-child {
  max-width: 100%;
}
.history-numbers {
  font-size: var(--text-small);
  font-variant-numeric: tabular-nums;
}
@media (width <= 575px) {
  .history-table :deep(.ant-table-content) {
    overflow: visible !important;
  }
  .history-table :deep(table) {
    display: block;
    width: 100% !important;
    min-width: 0 !important;
  }
  .history-table :deep(colgroup),
  .history-table :deep(thead) {
    display: none;
  }
  .history-table :deep(tbody) {
    display: block;
  }
  .history-table :deep(.ant-table-row) {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    gap: var(--space-2);
    padding-block: var(--space-4);
    border-top: 1px solid var(--color-border);
  }
  .history-table :deep(.ant-table-row > td) {
    display: block;
    padding: 0;
    border: 0;
  }
  .history-table :deep(.ant-table-row > td:last-child) {
    grid-column: 2;
  }
}
</style>
