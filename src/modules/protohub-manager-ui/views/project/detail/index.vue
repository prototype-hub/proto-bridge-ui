<script setup lang="ts">
defineOptions({ name: 'ProjectDetailView' })
import {
  computed,
  defineAsyncComponent,
  nextTick,
  ref,
  watch,
  type ComponentPublicInstance,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  Button as AButton,
  Space as ASpace,
  Tag as ATag,
  Alert as AAlert,
  Tooltip as ATooltip,
} from 'ant-design-vue'
import { useParentMenu } from '@/app/composables/useNavigation'
import { useI18n } from 'vue-i18n'
import {
  FileTextOutlined,
  EditOutlined,
  UploadOutlined,
  ShareAltOutlined,
  DeleteOutlined,
  TeamOutlined,
  EyeOutlined,
  HistoryOutlined,
  MoreOutlined,
  DatabaseOutlined,
} from '@ant-design/icons-vue'
import ActionButton from '@/shared/components/ActionButton.vue'
import { useProjectDetail } from '@/modules/protohub-manager-ui/views/project/hooks/useProjectDetail'
import { useRevisionMigration } from '../hooks/useRevisionMigration'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import PageContainer from '@/shared/components/PageContainer.vue'
import LoadState from '@/shared/components/LoadState.vue'
import DataTable from '@/shared/components/DataTable.vue'
import PermissionButton from '@/shared/components/PermissionButton.vue'
import UploadDialog from '@/modules/protohub-manager-ui/views/project/components/UploadDialog.vue'
import PrototypeListToolbar from '@/modules/protohub-manager-ui/views/project/components/PrototypeListToolbar.vue'
import CapacityNotice from '@/modules/protohub-manager-ui/views/project/components/CapacityNotice.vue'
import ShareDialog from '@/modules/protohub-manager-ui/views/project/components/ShareDialog.vue'
import { projectListLocation } from '@/modules/protohub-manager-ui/utils/project-navigation'
import { useSession } from '@/app/stores/session'
import { usePermissions } from '@/shared/auth/provider'
import { contentType, extensions } from '@/app/modules/extensions'
import { isPrototypeProjectType } from '@/app/modules/project-types'
import type { Revision, Version } from '@/modules/protohub-manager-ui/types'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
import ProjectMembersDialog from '@/modules/protohub-manager-ui/views/project/components/ProjectMembersDialog.vue'
import ProjectOrganizationActions from '../components/ProjectOrganizationActions.vue'
import ProjectCover from '../components/ProjectCover.vue'
import ProjectMetadata from '../components/ProjectMetadata.vue'
const RevisionHistoryDrawer = defineAsyncComponent(
  () => import('@/modules/protohub-manager-ui/views/project/components/RevisionHistoryDrawer.vue'),
)
const RevisionMigrationDialog = defineAsyncComponent(
  () => import('../components/RevisionMigrationDialog.vue'),
)
const ReviewGuestsDrawer = defineAsyncComponent(
  () => import('@/modules/protohub-manager-ui/views/project/components/ReviewGuestsDrawer.vue'),
)
const CopyInventoryDrawer = defineAsyncComponent(
  () => import('@/modules/protohub-manager-ui/components/CopyInventoryDrawer.vue'),
)
const copyRevision = ref<Revision>()
function openCopyInventory(revision: Revision) {
  historyVersion.value = undefined
  copyRevision.value = revision
}
async function closeCopyInventory() {
  const versionId = copyRevision.value?.versionId
  copyRevision.value = undefined
  await nextTick()
  Array.from(document.querySelectorAll<HTMLButtonElement>('[data-version-history]'))
    .find((button) => button.dataset.versionHistory === versionId)
    ?.focus()
}
const WorkItemsDrawer = defineAsyncComponent(
  () => import('@/modules/protohub-manager-ui/views/project/components/WorkItemsDrawer.vue'),
)
const PageDeliveryDrawer = defineAsyncComponent(
  () => import('../components/PageDeliveryDrawer.vue'),
)
const deliveryRevision = ref<Revision>()
function openPageDelivery(revision: Revision) {
  historyVersion.value = undefined
  deliveryRevision.value = revision
}
async function closePageDelivery() {
  const versionId = deliveryRevision.value?.versionId
  deliveryRevision.value = undefined
  await nextTick()
  Array.from(document.querySelectorAll<HTMLButtonElement>('[data-version-history]'))
    .find((button) => button.dataset.versionHistory === versionId)
    ?.focus()
}
const workItems = ref<{ version: Version; revision: Revision }>()
function openWorkItems(version: Version, revision: Revision) {
  historyVersion.value = undefined
  workItems.value = { version, revision }
}
async function closeWorkItems() {
  const versionId = workItems.value?.version.id
  workItems.value = undefined
  await nextTick()
  // The history trigger lived in a drawer that has closed; return to its version row.
  Array.from(document.querySelectorAll<HTMLButtonElement>('[data-version-history]'))
    .find((button) => button.dataset.versionHistory === versionId)
    ?.focus()
}
const reviewGuestsOpen = ref(false)
const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const session = useSession()
const permissions = usePermissions()
const organizationProtected = ref(false)
const {
  resource,
  folders,
  filteringFiles,
  folderId,
  openFolder,
  usage,
  loadUsage,
  refresh,
  task,
  search,
  submitSearch,
  resetSearch,
  sort,
  changeSort,
  pagination,
  page,
  uploadOpen,
  uploadContext,
  shareVersion,
  historyVersion,
  membersOpen,
  upload,
  preview,
  remove,
} = useProjectDetail(() => !organizationProtected.value)
const searchKey = ref(0)
function versionChanged() {
  uploadOpen.value = false
  if (
    browsing.value &&
    !uploadContext.value.version &&
    (filteringFiles.value || pagination.current !== 1)
  ) {
    searchKey.value++
    void resetSearch()
    void loadUsage()
    return
  }
  void refresh()
}
const migration = useRevisionMigration(
  computed(() => resource.data.value.project),
  async () => {
    const projectId = route.params.id,
      actorId = session.user?.id
    await refresh()
    await nextTick()
    // The completed row no longer has a migration trigger to receive the modal's return focus.
    if (route.params.id === projectId && session.user?.id === actorId) listHeading.value?.focus()
  },
)
async function closeMigration() {
  const versionId = migration.target.value?.id,
    projectId = route.params.id,
    actorId = session.user?.id
  migration.close()
  await nextTick()
  if (route.params.id !== projectId || session.user?.id !== actorId) return
  const trigger =
    Array.from(document.querySelectorAll<HTMLButtonElement>('[data-version-migration]')).find(
      (button) => button.dataset.versionMigration === versionId,
    ) || listHeading.value
  trigger?.focus()
}
const p = computed(() => projectPermissions(resource.data.value.project?.projectType))
const provider = computed(() => contentType(resource.data.value.project?.projectType))
const list = computed(() => {
  const query = { ...route.query }
  delete query.folder
  return projectListLocation(router, session.menus, query, resource.data.value.project?.projectType)
})
const browsing = computed(() => !!provider.value?.directory && session.can(p.value.version.query))
const folderCount = computed(
  () => folders.value.filter((item) => (item.parentId || undefined) === folderId.value).length,
)
const canCreate = computed(
  () =>
    !usage.loading.value &&
    !resource.loading.value &&
    !usage.error.value &&
    usage.data.value?.versions.canCreate === true,
)
const directoryProps = computed(() =>
  browsing.value
    ? {
        project: resource.data.value.project,
        folderId: folderId.value,
        folders: folders.value,
        canCreate: canCreate.value,
        loading: resource.loading.value,
        onOpen: openFolder,
        onCreate: (importing: boolean) => canCreate.value && upload(undefined, importing),
        onChanged: refresh,
      }
    : {},
)
useParentMenu(() => (provider.value ? list.value.path : undefined))
const prototypeProject = computed(() =>
  isPrototypeProjectType(resource.data.value.project?.projectType),
)
const canManageVersion = computed(
  () =>
    (projectAllows(resource.data.value.project, 'edit') &&
      (permissions.can(p.value.version.delete) ||
        (!provider.value?.versionEditor && permissions.can(p.value.version.save)))) ||
    (projectAllows(resource.data.value.project, 'manageShares') &&
      permissions.can(p.value.share.query)),
)
// Navigation must not retain an open management scope from the previous project.
watch(
  () => [resource.data.value.project?.id, prototypeProject.value],
  () => {
    reviewGuestsOpen.value = false
    copyRevision.value = undefined
    workItems.value = undefined
    deliveryRevision.value = undefined
  },
)
const columns = computed(() => [
  {
    title: t(provider.value?.versionEditor ? 'proto.fileName' : 'proto.versionName'),
    dataIndex: 'versionName',
  },
  { title: t('common.createdAt'), dataIndex: 'createdAt', width: 190 },
  { title: t('common.actions'), key: 'actions', width: 294 },
])
const creationAction = ref<HTMLElement>()
const listHeading = ref<HTMLElement>()
const shareEntries = ref<HTMLElement>()
const versionToolElements = new Map<string, HTMLElement>()
const versionToolKey = (versionId: string, index: number) => JSON.stringify([versionId, index])
function registerVersionTool(
  versionId: string,
  index: number,
  element: Element | ComponentPublicInstance | null,
) {
  const key = versionToolKey(versionId, index)
  if (element instanceof HTMLElement) versionToolElements.set(key, element)
  else versionToolElements.delete(key)
}
async function refreshVersionTool(versionId: string, index: number) {
  const projectId = route.params.id,
    actorId = session.user?.id
  await refresh()
  await nextTick()
  if (
    route.params.id !== projectId ||
    session.user?.id !== actorId ||
    resource.data.value.project?.id !== projectId
  )
    return
  const trigger = versionToolElements
    .get(versionToolKey(versionId, index))
    ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
  if (trigger?.isConnected) trigger.focus()
  else listHeading.value?.focus()
}
let shareEntryFocused = false
watch(
  () => [route.params.id, route.query.focus],
  () => {
    shareEntryFocused = false
  },
)
watch(
  () => resource.loading.value,
  async (loading) => {
    if (loading || shareEntryFocused || route.query.focus !== 'shares') return
    await nextTick()
    const details = shareEntries.value?.querySelector<HTMLDetailsElement>(
      'details[data-share-manage]',
    )
    if (!details) return
    details.open = true
    const button = Array.from(
      details.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
    ).find((element) => element.getAttribute('aria-label') === t('proto.share'))
    if (button) {
      shareEntryFocused = true
      button.focus()
    }
  },
  { flush: 'post' },
)
let returnToCreation = false
// A successful upload refreshes capacity before its disabled trigger can receive focus again.
watch(
  [uploadOpen, usage.loading, resource.loading],
  ([dialogOpen, loading, resourceLoading], [wasOpen]) => {
    if (wasOpen && !dialogOpen && !uploadContext.value.version) returnToCreation = true
    if (!returnToCreation || dialogOpen || loading || resourceLoading) return
    const button = creationAction.value?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    const target = button || listHeading.value
    if (!target) return
    returnToCreation = false
    target.focus()
  },
  { flush: 'post' },
)
</script>
<template>
  <page-container
    class="project-detail-page"
    :title="
      resource.data.value.project?.name ||
      t(provider?.versionEditor ? 'proto.files' : 'proto.versions')
    "
  >
    <div
      v-if="
        resource.data.value.project &&
        (resource.data.value.project.cover ||
          resource.data.value.project.groupName ||
          resource.data.value.project.tags?.length ||
          resource.data.value.project.archivedTime != null)
      "
      class="project-identity-summary"
    >
      <project-cover
        v-if="resource.data.value.project.cover"
        :value="resource.data.value.project.cover"
        :name="resource.data.value.project.name"
      />
      <project-metadata :project="resource.data.value.project" />
    </div>
    <p v-if="resource.data.value.project?.description" class="project-summary">
      {{ resource.data.value.project.description }}
    </p>
    <p v-if="route.query.focus === 'shares'" class="muted" role="status">
      {{ t('proto.statisticsShareEntry') }}
    </p>
    <prototype-list-toolbar
      :key="JSON.stringify([route.params.id, folderId, searchKey])"
      v-model:keyword="search"
      :files="browsing"
      :inert="organizationProtected || undefined"
      :sort="sort"
      :loading="resource.loading.value"
      @search="submitSearch"
      @reset="resetSearch"
      @sort="changeSort"
      @refresh="refresh" />
    <a-alert
      v-if="resource.data.value.project?.claimRequired"
      type="warning"
      show-icon
      :message="t('proto.claimRequired')" />
    <capacity-notice
      :capacity="usage.data.value?.versions"
      :loading="usage.loading.value"
      :error="usage.error.value"
      :kind="provider?.versionEditor ? 'files' : 'versions'"
      @retry="loadUsage"
    >
      <template #actions>
        <span v-if="!provider?.directory" ref="creationAction"
          ><permission-button
            v-if="projectAllows(resource.data.value.project, 'edit')"
            :permission="p.version.save"
            type="primary"
            :disabled="!canCreate || (!prototypeProject && !provider)"
            @click="upload()"
            >{{ t(provider?.createLabelKey || 'proto.upload') }}</permission-button
          ></span
        >
      </template>
    </capacity-notice>
    <div v-if="resource.data.value.project" class="version-list-heading">
      <h2 ref="listHeading" tabindex="-1">
        {{
          browsing
            ? resource.data.value.project.name
            : t(provider?.versionEditor ? 'proto.files' : 'proto.versions')
        }}
      </h2>
      <div class="version-list-actions">
        <component
          :is="provider.projectPanel"
          v-if="provider?.projectPanel && session.can(p.version.query)"
          :key="resource.data.value.project.id"
          :project="resource.data.value.project"
        />
        <a-button @click="router.push(list)">{{ t('common.back') }}</a-button>
        <project-organization-actions
          v-if="resource.data.value.project"
          class="project-detail-organization"
          :project="resource.data.value.project"
          :blocked="resource.loading.value"
          @protect="organizationProtected = $event"
          @changed="(value) => (resource.data.value = { ...resource.data.value, project: value })"
        />
        <router-link
          v-if="prototypeProject && session.can(p.version.query) && resource.data.value.project"
          :to="{
            name: 'PrototypeHub-search',
            query: { projectId: resource.data.value.project.id },
          }"
          >{{ t('proto.searchThisProject') }}</router-link
        ><permission-button
          v-if="prototypeProject && projectAllows(resource.data.value.project, 'manageShares')"
          :permission="p.share.query"
          :aria-label="t('proto.reviewGuests')"
          :disabled="resource.loading.value"
          @click="reviewGuestsOpen = true"
          >{{ t('proto.reviewGuests') }}</permission-button
        ><permission-button
          v-if="projectAllows(resource.data.value.project, 'manageMembers')"
          :permission="p.project.save"
          :aria-label="t('proto.members')"
          :disabled="resource.loading.value"
          @click="membersOpen = true"
          ><team-outlined />{{ t('proto.members') }}</permission-button
        >
      </div>
      <span class="muted">{{
        t('proto.listResults', { count: pagination.total + folderCount })
      }}</span>
    </div>
    <a-button v-if="folderId && resource.error.value" @click="openFolder()">{{
      t('proto.rootFolder')
    }}</a-button>
    <load-state
      :loading="resource.loading.value"
      :retain="!!resource.data.value.project"
      :error="resource.error.value"
      @retry="resource.load"
      ><div
        ref="shareEntries"
        class="panel stack project-versions-panel"
        :class="{ 'directory-panel': browsing }"
        :inert="organizationProtected || undefined"
      >
        <a-alert v-if="task.error.value" type="error" :message="task.error.value" />
        <a-alert
          v-if="resource.data.value.versions.some((version) => version.migrationRequired)"
          type="warning"
          show-icon
          :message="
            t(
              migration.allowed.value
                ? 'proto.revisionMigrationAdminHint'
                : 'proto.revisionMigrationRequired',
            )
          "
        />
        <component
          :is="browsing && provider?.directory ? provider.directory.panel : 'div'"
          v-bind="directoryProps"
        >
          <data-table
            v-if="!folderCount || pagination.total || filteringFiles"
            class="version-table"
            :rows="resource.data.value.versions"
            :columns="columns"
            :pagination="browsing && pagination.total <= 10 ? false : pagination"
            @page="page"
            ><template #cell="{ column, record }">
              <div v-if="column.dataIndex === 'versionName'" class="version-summary">
                <file-text-outlined v-if="browsing" class="file-icon" aria-hidden="true" />
                <button
                  v-if="
                    browsing &&
                    record.status === 'ready' &&
                    !record.migrationRequired &&
                    projectAllows(resource.data.value.project, 'read')
                  "
                  type="button"
                  class="version-name file-preview"
                  @click="preview(record)"
                >
                  {{ record.versionName }}
                </button>
                <strong v-else class="version-name">{{ record.versionName }}</strong>
                <p v-if="record.description" class="version-description">
                  {{ record.description }}
                </p>
                <div class="version-metadata">
                  <a-tag
                    :color="
                      record.migrationRequired
                        ? 'orange'
                        : record.status === 'ready'
                          ? 'green'
                          : 'red'
                    "
                  >
                    {{
                      t(
                        record.migrationRequired
                          ? 'proto.revisionMigration'
                          : `proto.${record.status}`,
                      )
                    }}
                  </a-tag>
                  <span v-if="!record.migrationRequired" class="muted">{{
                    t('proto.revisionCount', { count: record.revisionCount })
                  }}</span>
                </div>
              </div>
              <span v-else-if="column.dataIndex === 'createdAt'" class="version-created">
                <span class="mobile-label">{{ t('common.createdAt') }} · </span
                >{{ new Date(record.createdAt).toLocaleString() }}
              </span>
              <div v-else-if="column.key === 'actions'" class="version-actions">
                <action-button
                  v-if="record.migrationRequired && migration.allowed.value"
                  :label="t('proto.revisionMigrationAction')"
                  :icon="DatabaseOutlined"
                  :permission="p.version.save"
                  :data-version-migration="record.id"
                  @action="migration.open(record)"
                />
                <permission-button
                  v-else-if="projectAllows(resource.data.value.project, 'read')"
                  :permission="p.version.query"
                  type="link"
                  :aria-label="t('proto.preview')"
                  :disabled="record.status !== 'ready' || record.migrationRequired"
                  @click="preview(record)"
                  ><eye-outlined aria-hidden="true" />{{ t('proto.preview') }}</permission-button
                >
                <action-button
                  v-if="projectAllows(resource.data.value.project, 'read')"
                  :permission="p.version.query"
                  :label="t('proto.revisionHistory')"
                  :icon="HistoryOutlined"
                  :data-version-history="record.id"
                  :disabled="record.migrationRequired"
                  @action="historyVersion = record"
                />
                <action-button
                  v-if="
                    provider?.value === 'document' &&
                    provider?.versionEditor &&
                    projectAllows(resource.data.value.project, 'edit')
                  "
                  :label="t(provider.editLabelKey || 'common.edit')"
                  :icon="EditOutlined"
                  :permission="p.version.save"
                  :disabled="record.migrationRequired"
                  @action="upload(record)"
                />
                <permission-button
                  v-else-if="
                    provider?.versionEditor && projectAllows(resource.data.value.project, 'edit')
                  "
                  :permission="p.version.save"
                  type="link"
                  :disabled="record.migrationRequired"
                  @click="upload(record)"
                >
                  {{ t(provider.editLabelKey || 'common.edit') }}
                </permission-button>
                <component
                  :is="provider.directory.fileAction"
                  v-if="browsing && provider?.directory && resource.data.value.project"
                  :project="resource.data.value.project"
                  :version="record"
                  :disabled="resource.loading.value"
                  @changed="refresh"
                />
                <template v-if="prototypeProject && resource.data.value.project">
                  <span
                    v-for="(tool, index) in extensions.versionTools"
                    :key="index"
                    :ref="(element) => registerVersionTool(record.id, index, element)"
                    class="version-tool-slot"
                    ><component
                      :is="tool"
                      :project="resource.data.value.project"
                      :version="record"
                      @changed="refreshVersionTool(record.id, index)"
                  /></span>
                </template>
                <details
                  v-if="canManageVersion"
                  class="version-management"
                  :data-share-manage="
                    projectAllows(resource.data.value.project, 'manageShares') &&
                    session.can(p.share.query) &&
                    record.status === 'ready' &&
                    !record.migrationRequired
                      ? record.id
                      : undefined
                  "
                >
                  <summary :aria-label="t('proto.manageVersion')">
                    <a-tooltip :title="t('proto.manageVersion')"
                      ><more-outlined aria-hidden="true"
                    /></a-tooltip>
                  </summary>
                  <a-space :size="4">
                    <action-button
                      v-if="
                        !provider?.versionEditor &&
                        projectAllows(resource.data.value.project, 'edit')
                      "
                      :label="t('proto.update')"
                      :icon="UploadOutlined"
                      :permission="p.version.save"
                      :disabled="
                        record.migrationRequired || (!prototypeProject && !provider?.importFile)
                      "
                      @action="upload(record)"
                    />
                    <action-button
                      v-if="projectAllows(resource.data.value.project, 'manageShares')"
                      :label="t('proto.share')"
                      :icon="ShareAltOutlined"
                      :permission="p.share.query"
                      :disabled="record.status !== 'ready' || record.migrationRequired"
                      @action="shareVersion = record"
                    />
                    <action-button
                      v-if="projectAllows(resource.data.value.project, 'edit')"
                      :label="t('common.delete')"
                      :icon="DeleteOutlined"
                      :permission="p.version.delete"
                      danger
                      :disabled="task.busy.value"
                      :confirm="t('proto.versionDeleteConfirm')"
                      @action="remove(record.id)"
                    />
                  </a-space>
                </details>
              </div>
            </template> </data-table
        ></component></div></load-state
    ><revision-migration-dialog
      v-if="migration.target.value"
      v-model:confirmed="migration.confirmed.value"
      :version-name="migration.target.value.versionName"
      :report="migration.report.value"
      :phase="migration.phase.value"
      :error="migration.error.value"
      :needs-recheck="migration.needsRecheck.value"
      :can-apply="migration.canApply.value"
      @close="closeMigration"
      @check="migration.check"
      @submit="migration.submit" /><copy-inventory-drawer
      v-if="prototypeProject && copyRevision"
      :project="resource.data.value.project"
      :revision="copyRevision"
      @close="closeCopyInventory" />
    <component
      :is="provider.versionEditor"
      v-if="provider?.versionEditor && uploadOpen && resource.data.value.project"
      :key="resource.data.value.project.id"
      :project="resource.data.value.project"
      :version="uploadContext.version"
      :folder="uploadContext.folder"
      :importing="uploadContext.importing"
      @close="uploadOpen = false"
      @changed="versionChanged" />
    <upload-dialog
      v-else-if="!provider?.versionEditor"
      :open="uploadOpen"
      :context="uploadContext"
      @close="uploadOpen = false"
      @uploaded="refresh" /><share-dialog
      :project="resource.data.value.project"
      :version="shareVersion"
      @close="shareVersion = undefined" /><project-members-dialog
      :open="membersOpen"
      :project="resource.data.value.project"
      @close="membersOpen = false"
      @changed="refresh" /><review-guests-drawer
      v-if="prototypeProject && reviewGuestsOpen"
      :open="reviewGuestsOpen"
      :project="resource.data.value.project"
      @close="reviewGuestsOpen = false" /><revision-history-drawer
      v-if="historyVersion"
      :project="resource.data.value.project"
      :version="historyVersion"
      @close="historyVersion = undefined"
      @page-delivery="openPageDelivery"
      @copy-inventory="openCopyInventory"
      @work-items="openWorkItems"
      @preview="preview" /><work-items-drawer
      v-if="prototypeProject && workItems"
      :project="resource.data.value.project"
      :version="workItems.version"
      :revision="workItems.revision"
      @close="closeWorkItems" /><page-delivery-drawer
      v-if="prototypeProject && deliveryRevision"
      :project="resource.data.value.project"
      :revision="deliveryRevision"
      @close="closePageDelivery"
  /></page-container>
</template>
<style scoped>
.project-detail-organization {
  flex: none;
}
.project-detail-organization :deep(.organization-feedback) {
  position: fixed;
  right: var(--space-4);
  bottom: var(--space-4);
  z-index: 100;
  width: min(300px, calc(100vw - 32px));
  padding: var(--space-3);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}
.project-identity-summary {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}
.project-summary {
  margin: calc(-1 * var(--space-2)) 0 var(--space-4);
  color: var(--color-muted);
  overflow-wrap: anywhere;
  max-width: 75ch;
}
.project-versions-panel.directory-panel {
  padding: 0;
  container-type: inline-size;
}
.directory-panel .version-table :deep(thead) {
  display: none;
}
.directory-panel .version-table :deep(table) {
  width: 100% !important;
  min-width: 0 !important;
}
.file-preview {
  padding: 0;
  border: 0;
  background: transparent;
  font-weight: 600;
  color: var(--color-text);
  text-align: start;
  cursor: pointer;
}
.file-preview:hover {
  color: var(--color-primary);
}
.file-preview:focus-visible {
  outline: 2px solid var(--color-primary);
}
.directory-panel .version-actions {
  gap: 4px;
  justify-content: flex-end;
}
.directory-panel .version-actions :deep(.ant-btn-link) {
  padding-inline: 6px;
}

@media (width > 767px) {
  .directory-panel .version-table :deep(.ant-table-row > td) {
    padding-block: 10px;
  }
}
.directory-panel .version-summary {
  gap: 3px;
  position: relative;
  padding-inline-start: 34px;
}
.directory-panel .version-summary :deep(.file-icon) {
  position: absolute;
  inset-inline-start: 0;
  top: 50%;
  transform: translateY(-50%);
  color: var(--color-primary);
  font-size: 21px;
}
.project-versions-panel {
  width: 100%;
  min-width: 0;
  max-width: 100%;
}
.version-list-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin-bottom: var(--space-4);
  justify-content: space-between;
  gap: var(--space-3);
}
.version-list-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-inline-start: auto;
}
.version-list-heading h2 {
  overflow-wrap: anywhere;
  margin: 0;
  font-size: 16px;
}
.version-summary {
  display: grid;
  gap: var(--space-2);
  min-width: 0;
}
.version-name {
  overflow-wrap: anywhere;
  font-size: 15px;
}
.version-description {
  margin: 0;
  color: var(--color-muted);
  overflow-wrap: anywhere;
}
.version-metadata,
.version-tool-slot {
  display: inline-flex;
}
.version-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.version-actions :deep(.ant-btn) {
  height: 32px;
  min-height: 32px;
  border-color: transparent;
  border-radius: var(--radius-sm, 4px);
  background: transparent;
  box-shadow: none;
  color: var(--color-text);
}
.version-actions :deep(.ant-btn:not(:disabled):hover) {
  background: var(--color-primary-bg, #e6f4ff);
  color: var(--color-primary);
}
.version-actions :deep(.ant-btn:disabled) {
  color: var(--color-muted);
}
.version-actions :deep(.ant-btn-dangerous) {
  color: var(--color-error, #ff4d4f);
}
.version-created {
  color: var(--color-muted);
  font-size: var(--text-small);
  font-variant-numeric: tabular-nums;
}
.mobile-label {
  display: none;
}
.version-management {
  display: flex;
}
.version-management summary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm, 4px);
  color: var(--color-text);
  cursor: pointer;
  list-style: none;
}
.version-management summary::-webkit-details-marker {
  display: none;
}
.version-management summary:hover {
  background: var(--color-primary-bg, #e6f4ff);
  color: var(--color-primary);
}
.version-management summary:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
@media (pointer: coarse) {
  .version-actions :deep(.ant-btn),
  .version-management summary {
    min-width: 44px;
    height: 44px;
    min-height: 44px;
  }
}
@media (width <= 767px) {
  .version-list-actions {
    order: 1;
    flex-basis: 100%;
    margin-inline-start: 0;
  }
  .version-list-heading > .muted {
    margin-inline-start: auto;
  }
  .version-table :deep(.ant-table-content) {
    overflow: visible !important;
  }
  .version-table :deep(table) {
    display: block;
    width: 100% !important;
    min-width: 0 !important;
    table-layout: auto !important;
  }
  .version-table :deep(colgroup),
  .version-table :deep(thead) {
    display: none;
  }
  .version-table :deep(tbody) {
    display: block;
  }
  .version-table :deep(.ant-table-row) {
    display: block;
    padding-block: var(--space-4);
    border-top: 1px solid var(--color-border);
  }
  .version-table :deep(.ant-table-row > td) {
    display: block;
    padding: var(--space-1) 0;
    border: 0;
  }
  .version-actions {
    margin-top: var(--space-2);
  }
  .version-management {
    margin-inline-start: auto;
  }
  .mobile-label {
    display: inline;
  }
}
</style>
