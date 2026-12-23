<script setup lang="ts">
defineOptions({ name: 'ProjectsView' })
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { extensions, projectMenuCode } from '@/app/modules/extensions'
import { projectComponentCode } from '@/modules/protohub-manager-ui/menu-entry'
import { computed, nextTick, reactive, ref, toRef, watch } from 'vue'
import type { Project } from '@/modules/protohub-manager-ui/types'
import { Pagination as APagination, Card as ACard, Alert as AAlert } from 'ant-design-vue'
import {
  ClockCircleOutlined,
  UndoOutlined,
  DeleteOutlined,
  EditOutlined,
  FolderOpenOutlined,
  ArrowRightOutlined,
} from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import { useProjects } from '@/modules/protohub-manager-ui/views/project/hooks/useProjects'
import { projectPermissionKeys } from '@/app/modules/project-types'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import PrototypeListToolbar from '@/modules/protohub-manager-ui/views/project/components/PrototypeListToolbar.vue'
import ProjectListToolbar from './components/ProjectListToolbar.vue'
import ProjectOrganizationActions from './components/ProjectOrganizationActions.vue'
import ProjectCover from './components/ProjectCover.vue'
import ProjectMetadata from './components/ProjectMetadata.vue'
import ProjectDialog from '@/modules/protohub-manager-ui/views/project/components/ProjectDialog.vue'
import CapacityNotice from '@/modules/protohub-manager-ui/views/project/components/CapacityNotice.vue'
import PermissionButton from '@/shared/components/PermissionButton.vue'
import PageContainer from '@/shared/components/PageContainer.vue'
import TextEllipsis from '@/shared/components/TextEllipsis.vue'
import LoadState from '@/shared/components/LoadState.vue'
import ActionButton from '@/shared/components/ActionButton.vue'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
import { recycleListLocation } from '@/modules/protohub-manager-ui/utils/project-navigation'
import { useSession } from '@/app/stores/session'
const props = withDefaults(defineProps<{ recycled?: boolean; embedded?: boolean }>(), {
  recycled: false,
  embedded: false,
})
const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const session = useSession()
const provider = computed(() =>
  extensions.projectTypes.find(
    (type) => projectMenuCode(type.value) === route.meta?.menuComponentCode,
  ),
)
// Older installations without separate content menus keep their original all-types entry.
const fixedType = computed<string | undefined>((previous) => {
  if (props.recycled) return undefined
  if (provider.value) return provider.value.value
  // During navigation the outgoing list sees the next route before unmount.
  if (route.meta?.menuComponentCode !== projectComponentCode) return previous
  return extensions.projectTypes.some((type) =>
    router
      .getRoutes?.()
      .some((entry) => entry.meta.menuComponentCode === projectMenuCode(type.value)),
  )
    ? 'prototype'
    : undefined
})
const creationPermission = computed(() =>
  fixedType.value
    ? projectPermissions(fixedType.value).project.save
    : projectPermissionKeys('project', 'save'),
)
const protectedProjects = reactive(new Set<string>())
const organizationProtected = computed(() => protectedProjects.size > 0)
const {
  resource,
  trash,
  restoredProject,
  restore,
  usage,
  loadUsage,
  refresh,
  task,
  open,
  editId,
  savedProject,
  form,
  search,
  submitSearch,
  resetSearch,
  sort,
  changeSort,
  filters,
  filter,
  pagination,
  page,
  edit,
  save,
  remove,
} = useProjects(toRef(props, 'recycled'), () => !organizationProtected.value, fixedType)
const versionRecycle = computed(() =>
  restoredProject.value
    ? recycleListLocation(router, session.menus, restoredProject.value.id)
    : undefined,
)
function openDetail(id: string) {
  void router.push({ name: 'project-detail', params: { id }, query: { ...route.query } })
}
const creationAction = ref<HTMLElement>()
const listHeading = ref<HTMLElement>()
const projectGrid = ref<HTMLElement>()
function protectProject(id: string, value: boolean) {
  if (value) protectedProjects.add(id)
  else protectedProjects.delete(id)
}
async function organizationChanged(value: Project, kind: 'organization' | 'favorite') {
  resource.data.value = resource.data.value.map((project) =>
    project.id === value.id ? value : project,
  )
  // The completed request may reload scoped counts; unresolved drafts and keys keep their cards mounted.
  await nextTick()
  await refresh()
  await nextTick()
  const actions = Array.from(
    projectGrid.value?.querySelectorAll<HTMLElement>('.project-organization-actions') || [],
  ).find((node) => node.dataset.projectId === value.id)
  ;(
    actions?.querySelector<HTMLButtonElement>(
      kind === 'favorite' ? '.project-favorite' : '.project-organization-menu-trigger',
    ) || listHeading.value
  )?.focus()
}
let returnToCreation = false
function createProject() {
  if (organizationProtected.value) return
  returnToCreation = true
  edit()
}
// Usage refresh temporarily disables the trigger; return focus once its new admission is known.
watch(
  [open, task.busy, usage.loading],
  ([dialogOpen, busy, loading]) => {
    if (!returnToCreation || dialogOpen || busy || loading) return
    returnToCreation = false
    const button = creationAction.value?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    ;(button || listHeading.value)?.focus()
  },
  { flush: 'post' },
)
</script>
<template>
  <component
    :is="embedded ? 'section' : PageContainer"
    :title="
      embedded
        ? undefined
        : t(trash ? 'proto.projectRecycleBin' : provider?.labelKey || 'proto.projects')
    "
  >
    <a-alert v-if="trash" type="info" show-icon :message="t('proto.projectRecycleHint')" />
    <a-alert
      v-if="trash && restoredProject"
      type="success"
      show-icon
      :message="t('proto.projectRestored')"
    >
      <template #action
        ><permission-button
          v-if="versionRecycle"
          :permission="projectPermissions(restoredProject.projectType).version.query"
          @click="router.push(versionRecycle)"
          >{{ t('proto.openVersionRecycle') }}</permission-button
        ></template
      >
    </a-alert>
    <component
      :is="trash ? PrototypeListToolbar : ProjectListToolbar"
      v-model:keyword="search"
      :sort="sort"
      :filters="filters"
      :loading="resource.loading.value"
      :disabled="organizationProtected"
      @search="!organizationProtected && submitSearch($event)"
      @reset="!organizationProtected && resetSearch()"
      @sort="!organizationProtected && changeSort($event)"
      @filter="!organizationProtected && filter($event)"
      @refresh="!organizationProtected && refresh()" />
    <capacity-notice
      :capacity="usage.data.value?.projects"
      :loading="usage.loading.value"
      :error="usage.error.value"
      kind="projects"
      :compact="!trash"
      @retry="loadUsage"
    >
      <template v-if="!trash" #actions>
        <span ref="creationAction"
          ><permission-button
            :permission="creationPermission"
            type="primary"
            :disabled="
              usage.loading.value ||
              resource.loading.value ||
              organizationProtected ||
              !!usage.error.value ||
              usage.data.value?.projects.canCreate !== true
            "
            @click="createProject"
            >{{ t('proto.newProject') }}</permission-button
          ></span
        >
      </template>
    </capacity-notice>
    <div
      v-if="!resource.error.value && (!resource.loading.value || resource.data.value.length)"
      class="list-heading"
    >
      <h2 ref="listHeading" tabindex="-1">
        {{ t(trash ? 'proto.projectRecycleBin' : 'proto.projectListTitle') }}
      </h2>
      <div class="list-heading-actions">
        <router-link
          v-if="!embedded && !trash && session.can(projectPermissions(fixedType).version.query)"
          :to="{ name: 'PrototypeHub-search' }"
          >{{ t('proto.searchEntry') }}</router-link
        >
        <span class="muted">{{ t('proto.listResults', { count: pagination.total }) }}</span>
      </div>
    </div>
    <a-alert v-if="task.error.value" type="error" :message="task.error.value" /><load-state
      :loading="resource.loading.value"
      :retain="resource.data.value.length > 0"
      :error="resource.error.value"
      :empty="!resource.data.value.length"
      @retry="resource.load"
      ><div ref="projectGrid" class="project-grid">
        <a-card
          v-for="project in resource.data.value"
          :key="project.id"
          class="project-card"
          hoverable
          :role="trash ? undefined : 'link'"
          :tabindex="trash ? undefined : 0"
          :aria-label="`${t('common.detail')}：${project.name}`"
          @click="!trash && openDetail(project.id)"
          @keydown.enter.self.prevent="!trash && openDetail(project.id)"
          @keydown.space.self.prevent="!trash && openDetail(project.id)"
          ><article class="project-card-content">
            <header class="project-card-header">
              <project-cover v-if="project.cover" :value="project.cover" :name="project.name" />
              <span v-else class="project-icon" aria-hidden="true"><folder-open-outlined /></span
              ><span class="project-name">{{ project.name }}</span>
              <project-organization-actions
                v-if="!trash"
                :project="project"
                :blocked="organizationProtected && !protectedProjects.has(project.id)"
                @protect="protectProject(project.id, $event)"
                @changed="organizationChanged"
              />
            </header>
            <div class="project-description">
              <text-ellipsis :text="project.description" />
            </div>
            <project-metadata v-if="!trash" :project="project" />
            <footer class="project-card-footer">
              <span class="project-updated muted">
                <clock-circle-outlined />
                <text-ellipsis
                  class="project-updated-text"
                  :text="`${t(trash ? 'proto.deletedAt' : 'proto.updatedAt')}：${new Date(project.deletedTime || project.updatedAt).toLocaleString()}`"
                />
              </span>
              <div class="project-actions" @click.stop @keydown.stop>
                <action-button
                  v-if="trash && projectAllows(project, 'deleteProject')"
                  :label="t('proto.restore')"
                  :icon="UndoOutlined"
                  :permission="projectPermissions(project.projectType).project.save"
                  :disabled="task.busy.value"
                  :confirm="t('proto.projectRestoreConfirm')"
                  @action="restore(project)"
                />
                <router-link
                  v-if="!trash"
                  v-slot="{ href, navigate }"
                  custom
                  :to="{
                    name: 'project-detail',
                    params: { id: project.id },
                    query: { ...route.query },
                  }"
                  ><action-button
                    class="project-open"
                    :href="href"
                    :label="`${t('proto.openProject')}：${project.name}`"
                    :icon="ArrowRightOutlined"
                    @click="navigate"
                /></router-link>
                <action-button
                  v-if="!trash && projectAllows(project, 'edit')"
                  :label="t('common.edit')"
                  :icon="EditOutlined"
                  :permission="projectPermissions(project.projectType).project.save"
                  :disabled="organizationProtected"
                  @action="edit(project)"
                />
                <action-button
                  v-if="!trash && projectAllows(project, 'deleteProject')"
                  :label="t('common.delete')"
                  :icon="DeleteOutlined"
                  :permission="projectPermissions(project.projectType).project.delete"
                  danger
                  :disabled="task.busy.value || organizationProtected"
                  :confirm="t('proto.projectDeleteConfirm')"
                  @action="remove(project.id)"
                />
              </div>
            </footer></article
        ></a-card></div
    ></load-state>
    <a-pagination
      v-if="pagination.total"
      v-bind="pagination"
      class="project-pagination"
      :disabled="organizationProtected"
      @change="(current, size) => !organizationProtected && page(current, size)" />
    <project-dialog
      :fixed-type="fixedType"
      :editing="!!editId || !!savedProject"
      :open="open"
      :form="form"
      :busy="task.busy.value"
      :error="task.error.value"
      @close="open = false"
      @save="save"
  /></component>
</template>
<style scoped>
.list-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.list-heading h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.list-heading-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-3);
}
.project-pagination {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-top: var(--space-4);
}
.project-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: var(--space-4);
  min-width: 0;
}
.project-card {
  height: 100%;
  overflow: hidden;
  border-color: var(--color-border);
  cursor: pointer;
  outline: none;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}
.project-card:hover {
  border-color: #91caff;
  box-shadow: 0 6px 18px rgb(0 0 0 / 8%);
}
.project-card:focus-visible {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px rgb(22 119 255 / 20%);
}
.project-card :deep(.ant-card-body) {
  height: 100%;
  padding: var(--space-4);
}
.project-card-content {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  height: 100%;
  min-width: 0;
}
.project-card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  gap: var(--space-3);
}
.project-card-header :deep(.project-organization-actions) {
  max-width: 100%;
}
.project-icon {
  display: inline-flex;
  flex: 0 0 40px;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  color: var(--color-primary);
  font-size: 20px;
  background: #e6f4ff;
  border-radius: var(--radius);
}
.project-name {
  display: block;
  flex: 1;
  min-width: 0;
  max-width: 100%;
  font-weight: 600;
  font-size: 16px;
  text-align: left;
  overflow-wrap: anywhere;
}
.project-description {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 0 var(--space-1);
  color: var(--color-muted);
}
.project-card-footer {
  display: flex;
  align-items: center;
  min-width: 0;
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
  gap: var(--space-2);
  flex-wrap: wrap;
}
.project-updated {
  display: flex;
  flex: 1;
  align-items: center;
  min-width: 0;
  gap: var(--space-1);
  font-size: var(--text-small);
}
.project-updated-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-actions {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  flex: 0 0 auto;
  margin-inline-start: auto;
}
.project-actions :deep(.action-button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
@media (max-width: 575px) {
  .project-updated {
    overflow: hidden;
  }
}
</style>
