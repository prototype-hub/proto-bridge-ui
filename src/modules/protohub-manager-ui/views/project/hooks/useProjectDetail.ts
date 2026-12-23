import { computed, ref, shallowRef, watch, onScopeDispose } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { projectsApi, versionsApi } from '@/modules/protohub-manager-ui/api'
import { applicationUrl } from '@/modules/protohub-manager-ui/utils/urls'
import { useResource } from '@/shared/composables/useResource'
import { usePrototypeList } from './usePrototypeList'
import { useProjectActor } from './useProjectActor'
import { useTask } from '@/shared/composables/useTask'
import { deleted } from '@/shared/utils/feedback'
import { ApiError } from '@/shared/api/errors'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
import { recycleListLocation } from '@/modules/protohub-manager-ui/utils/project-navigation'
import { contentType } from '@/app/modules/extensions'
import { useSession } from '@/app/stores/session'
import { t } from '@/shared/i18n'
import { usePermissions } from '@/shared/auth/provider'
import { projectPermissionKeys } from '@/app/modules/project-types'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import type {
  Version,
  ProjectFolder,
  UploadContext,
  Project,
  VersionUsage,
} from '@/modules/protohub-manager-ui/types'
export function useProjectDetail(canReload: () => boolean = () => true) {
  const route = useRoute()
  const router = useRouter()
  const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))
  const folderId = computed(
    () => (typeof route.query.folder === 'string' && route.query.folder) || undefined,
  )
  const folders = shallowRef<ProjectFolder[]>([])
  const filteringFiles = ref(false)
  const currentFolder = computed(() => folders.value.find((item) => item.id === folderId.value))
  function openFolder(folder?: string) {
    return router.push({ query: { ...route.query, folder } })
  }
  const task = useTask()
  const legacyRecycle = computed(() => route.query.recycle === 'versions')
  const session = useSession()
  let generation = 0
  const permissions = usePermissions()
  const project = shallowRef<Project>()
  const p = computed(() => projectPermissions(project.value?.projectType))
  const versionKeys = projectPermissionKeys('version')
  const projectKeys = projectPermissionKeys('project')
  const readKeys = [...projectKeys, ...versionKeys]
  const readable = computed(() => new Set(readKeys.filter((key) => permissions.can(key))))
  const uploadOpen = ref(false)
  const uploadContext = ref<UploadContext>({ projectId: id.value })
  const shareVersion = ref<Version>()
  const historyVersion = ref<Version>()
  const membersOpen = ref(false)
  const actor = useProjectActor(() => {
    generation++
    project.value = undefined
    folders.value = []
    list.resetScope()
    uploadOpen.value = membersOpen.value = false
    shareVersion.value = historyVersion.value = undefined
    usage.data.value = undefined
  })
  const usage = useResource<VersionUsage | undefined>(async (signal) => {
    if (!project.value || legacyRecycle.value || !permissions.can(p.value.version.query))
      return undefined
    const epoch = actor.requirePermission(p.value.project.query)
    const result = await versionsApi.usage(id.value, { signal, silent: true })
    return actor.current(epoch) ? result : undefined
  }, undefined)
  const list = usePrototypeList<Version>(
    async (query, options) => {
      if (!id.value || legacyRecycle.value)
        return { data: [], total: 0, pageIndex: 0, pageSize: query.pageSize || 20 }
      try {
        const projectId = id.value
        if (!projectKeys.some((key) => permissions.can(key)))
          throw new Error(t('proto.projectUnavailable'))
        const actorEpoch = actor.requirePermission(projectKeys)
        const loaded = await projectsApi.get(projectId, options)
        if (options.signal?.aborted || !actor.current(actorEpoch))
          return { data: [], total: 0, pageIndex: 0, pageSize: 20 }
        const scoped = projectPermissions(loaded.projectType)
        if (loaded.id !== projectId || !permissions.can(scoped.project.query))
          throw new Error(t('proto.projectUnavailable'))
        // Project administration does not imply permission to query its version contents.
        const directory = contentType(loaded.projectType)?.directory
        const canQuery = permissions.can(scoped.version.query)
        const result =
          canQuery && directory
            ? await directory.query(projectId, folderId.value, query, options)
            : {
                folders: [],
                files: canQuery
                  ? await versionsApi.query(projectId, query, options)
                  : { data: [], total: 0, pageIndex: 0, pageSize: query.pageSize || 20 },
              }
        const versions = result.files
        if (options.signal?.aborted || !actor.current(actorEpoch))
          return { data: [], total: 0, pageIndex: 0, pageSize: 20 }
        if (versions.data.some((version) => version.projectId !== loaded.id))
          throw new Error(t('proto.projectUnavailable'))
        if (
          canQuery &&
          directory &&
          folderId.value &&
          !result.folders.some((item) => item.id === folderId.value)
        )
          throw new Error(t('proto.projectUnavailable'))
        folders.value = result.folders
        filteringFiles.value = !!directory && !!(query.keyword || query.terms?.length)
        project.value = loaded
        if (!projectAllows(loaded, 'manageMembers')) membersOpen.value = false
        return versions
      } catch (cause) {
        if (!options.signal?.aborted) {
          project.value = undefined
          folders.value = []
          membersOpen.value = false
        }
        throw cause
      }
    },
    () => {
      uploadOpen.value = false
      shareVersion.value = undefined
      historyVersion.value = undefined
    },
    canReload,
  )
  const resource = {
    ...list.resource,
    data: computed({
      get: () => ({ project: project.value, versions: list.resource.data.value }),
      set: (value) => {
        project.value = value.project
        list.resource.data.value = value.versions
      },
    }),
  }
  function loadUsage() {
    usage.data.value = undefined
    return usage.load()
  }
  async function refresh() {
    if (!canReload()) return
    const current = generation
    usage.cancel()
    usage.data.value = undefined
    await resource.load()
    if (current === generation) await loadUsage()
  }
  function upload(version?: Version, importing = false) {
    if (
      resource.loading.value ||
      !actor.current() ||
      !projectAllows(resource.data.value.project, 'edit') ||
      !permissions.can(p.value.version.save) ||
      version?.migrationRequired
    )
      return
    uploadContext.value = {
      projectId: id.value,
      version,
      projectType: resource.data.value.project?.projectType,
      folder: currentFolder.value,
      importing,
    }
    uploadOpen.value = true
  }
  function preview(version: Version, revisionId?: string) {
    if (
      resource.loading.value ||
      !actor.current() ||
      !permissions.can(p.value.version.query) ||
      !projectAllows(resource.data.value.project, 'read') ||
      version.projectId !== id.value ||
      version.migrationRequired
    )
      return
    window.open(
      applicationUrl(
        router,
        router.resolve({
          name: 'PrototypeHub-preview-window',
          params: { projectId: id.value, versionId: version.id },
          query: revisionId ? { revisionId } : undefined,
        }).fullPath,
      ),
      '_blank',
      'noopener,noreferrer',
    )
  }
  async function remove(key: string) {
    if (
      resource.loading.value ||
      !actor.current() ||
      !permissions.can(p.value.version.delete) ||
      !projectAllows(resource.data.value.project, 'edit')
    )
      return
    const submitted = generation
    await task.run(async () => {
      try {
        await versionsApi.remove(key)
      } catch (cause) {
        if (submitted !== generation) return
        // A concurrently deleted version must not leave its old controls available in the list.
        if (cause instanceof ApiError && cause.status === 404) await refresh()
        throw cause
      }
      if (submitted !== generation) return
      deleted()
      await refresh()
    })
  }
  onScopeDispose(() => generation++)
  watch(
    () => permissions.can(p.value.project.save),
    (allowed) => {
      if (!allowed) membersOpen.value = false
    },
    { flush: 'sync' },
  )
  watch(
    () => permissions.can(p.value.version.save),
    (allowed) => {
      if (!allowed) uploadOpen.value = false
    },
    { flush: 'sync' },
  )
  watch(
    () => permissions.can(p.value.share.query),
    (allowed) => {
      if (!allowed) shareVersion.value = undefined
    },
    { flush: 'sync' },
  )
  watch(
    [id, legacyRecycle, folderId, readable],
    (
      [projectId, recycle, folder, canRead],
      [previousId, wasRecycle, previousFolder, couldRead],
    ) => {
      const scopeChanged =
        !project.value ||
        projectId !== previousId ||
        recycle !== wasRecycle ||
        [p.value.project.query, p.value.version.query].some(
          (key) => canRead.has(key) !== couldRead?.has(key),
        )
      if (!scopeChanged && folder === previousFolder) return
      generation++
      task.error.value = ''
      shareVersion.value = undefined
      historyVersion.value = undefined
      uploadOpen.value = false
      membersOpen.value = false
      list.resetScope()
      usage.cancel()
      usage.data.value = undefined
      if (scopeChanged) {
        folders.value = []
        project.value = undefined
      }
      if (!id.value) {
        void refresh()
        return
      }
      if (legacyRecycle.value) {
        // Old deep links use the actual granted menu URL, and never query deleted data here.
        const target = versionKeys.some((key) => permissions.can(key))
          ? recycleListLocation(router, session.menus, id.value)
          : undefined
        const current = generation
        // Abort both prior resources even when this compatibility route makes no HTTP request.
        void refresh().then(() => {
          if (current === generation && !target)
            resource.error.value = t('proto.recycleUnavailable')
        })
        if (target) void router.replace(target)
        return
      }
      void refresh()
    },
    { immediate: true, flush: 'sync' },
  )
  return {
    resource,
    folders,
    filteringFiles,
    folderId,
    openFolder,
    usage,
    loadUsage,
    refresh,
    task,
    search: list.keyword,
    submitSearch: list.search,
    resetSearch: list.reset,
    sort: list.sort,
    changeSort: list.changeSort,
    pagination: list.pagination,
    page: list.page,
    uploadOpen,
    uploadContext,
    shareVersion,
    historyVersion,
    membersOpen,
    upload,
    preview,
    remove,
  }
}
