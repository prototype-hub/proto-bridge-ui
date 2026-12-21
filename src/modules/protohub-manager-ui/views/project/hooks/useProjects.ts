import { ref, reactive, onMounted, onScopeDispose, watch, type Ref } from 'vue'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { createCreationIntent } from '@/modules/protohub-manager-ui/utils/creation-intent'
import { useResource } from '@/shared/composables/useResource'
import { useTask } from '@/shared/composables/useTask'
import { saved, deleted } from '@/shared/utils/feedback'
import { ApiError } from '@/shared/api/errors'
import { t } from '@/shared/i18n'
import type {
  ProjectInput,
  ProjectDraft,
  Project,
  ProjectUsage,
  ProjectListQuery,
} from '@/modules/protohub-manager-ui/types'
import { useProjectActor } from './useProjectActor'
import { usePrototypeList } from './usePrototypeList'
import { usePermissions } from '@/shared/auth/provider'
import { protoPermissions as p } from '@/modules/protohub-manager-ui/routes/permissions'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
export function useProjects(
  trash: Ref<boolean> = ref(false),
  canReload: () => boolean = () => true,
  projectType: Ref<string | undefined> = ref(),
) {
  const restoredProject = ref<Project>()
  const permissions = usePermissions()
  let generation = 0
  const filters = reactive<
    Pick<ProjectListQuery, 'archived' | 'groupName' | 'tag' | 'favoriteOnly'>
  >({ archived: false, groupName: undefined, tag: undefined, favoriteOnly: false })
  const list = usePrototypeList<Project>(
    async (query, options) => {
      const epoch = actor.requirePermission(p.project.query)
      const result = await (trash.value
        ? projectsApi.deleted(query, options)
        : projectsApi.query(
            query.terms ? { ...query, archived: null } : { ...query, ...filters },
            projectType.value
              ? { ...options, params: { projectType: projectType.value } }
              : options,
          ))
      if (!actor.current(epoch)) throw new ApiError('Project access unavailable', 403)
      return result
    },
    () => {
      if (editId.value) {
        open.value = false
        editId.value = ''
      }
    },
    canReload,
  )
  const { resource } = list
  const usage = useResource<ProjectUsage | undefined>(async (signal) => {
    const epoch = actor.requirePermission(p.project.query)
    const result = await projectsApi.usage({ signal, silent: true })
    if (!actor.current(epoch)) throw new ApiError('Project access unavailable', 403)
    return result
  }, undefined)
  const intent = createCreationIntent()
  const task = useTask()
  const open = ref(false)
  const editId = ref('')
  const savedProject = ref<Project>()
  const form = ref<ProjectInput>({ name: '', description: '' })
  const actor = useProjectActor(() => {
    generation++
    savedProject.value = undefined
    open.value = false
    form.value = { name: '', description: '' }
    list.resetScope()
    usage.data.value = undefined
    resetFilters()
  })
  function resetFilters() {
    Object.assign(filters, {
      archived: false,
      groupName: undefined,
      tag: undefined,
      favoriteOnly: false,
    })
  }
  async function resetSearch() {
    if (!canReload()) return
    resetFilters()
    await list.reset()
  }
  async function filter(patch: Partial<typeof filters>) {
    if (!canReload()) return
    Object.assign(filters, patch)
    await list.search()
  }
  function loadUsage() {
    usage.data.value = undefined
    return usage.load()
  }
  async function refresh() {
    if (!canReload()) return
    await Promise.all([resource.load(), loadUsage()])
  }
  function edit(project?: Project) {
    if (resource.loading.value || trash.value || !actor.current()) return
    generation++
    if (project && !projectAllows(project, 'edit')) return
    intent.reset()
    savedProject.value = undefined
    task.error.value = ''
    editId.value = project?.id || ''
    form.value = {
      projectType: project ? project.projectType || 'prototype' : projectType.value,
      name: project?.name || '',
      description: project?.description || '',
      cover: project?.cover || '',
    }
    open.value = true
  }
  async function save(draft: ProjectDraft = form.value) {
    if (resource.loading.value || !actor.current()) return
    if (
      editId.value &&
      !projectAllows(
        resource.data.value.find((project) => project.id === editId.value),
        'edit',
      )
    )
      return
    const submitted = generation
    await task.run(async () => {
      try {
        const input: ProjectInput = {
          ...(draft.projectType ? { projectType: draft.projectType } : {}),
          name: draft.name.trim(),
          description: draft.description?.trim(),
        }
        const targetId = editId.value || savedProject.value?.id
        const project = targetId
          ? await projectsApi.update(targetId, input)
          : await projectsApi.create(input, {
              headers: {
                'Idempotency-Key': intent.key([
                  input.name,
                  input.description,
                  input.projectType || 'prototype',
                ]),
              },
            })
        if (submitted !== generation || !actor.current()) return
        // Keep confirmed metadata for cover retries and reload it if the editor closes after a partial save.
        savedProject.value = project
        if (!editId.value) {
          form.value.projectType = project.projectType || input.projectType
        }
        if (draft.coverFile || draft.removeCover) {
          try {
            if (draft.coverFile) await projectsApi.uploadCover(project.id, draft.coverFile)
            else await projectsApi.removeCover(project.id)
          } catch (cause) {
            throw new Error(
              t('proto.coverSaveFailed', { message: cause instanceof Error ? cause.message : '' }),
              { cause },
            )
          }
        }
        if (submitted !== generation || !actor.current()) return
        saved()
        savedProject.value = undefined
        open.value = false
        await refresh()
      } catch (cause) {
        if (submitted === generation && actor.current()) throw cause
      }
    })
  }
  async function restore(project: Project) {
    if (
      resource.loading.value ||
      !trash.value ||
      !permissions.can(p.project.save) ||
      !projectAllows(project, 'deleteProject')
    )
      return
    const submitted = generation
    await task.run(async () => {
      try {
        await projectsApi.restore(project.id)
      } catch (cause) {
        if (submitted !== generation) return
        if (cause instanceof ApiError && cause.status === 404) await refresh()
        throw cause
      }
      if (submitted !== generation) return
      saved()
      restoredProject.value = project
      await refresh()
    })
  }
  async function remove(id: string) {
    if (
      resource.loading.value ||
      !projectAllows(
        resource.data.value.find((project) => project.id === id),
        'deleteProject',
      )
    )
      return
    const submitted = generation
    await task.run(async () => {
      try {
        await projectsApi.remove(id)
      } catch (cause) {
        if (submitted !== generation) return
        // Another operator may have deleted the row; reload without treating a denial as success.
        if (cause instanceof ApiError && cause.status === 404) await refresh()
        throw cause
      }
      if (submitted !== generation) return
      deleted()
      await refresh()
    })
  }
  // Changing the list or closing an editor invalidates its pending mutation callbacks.
  watch(
    [trash, projectType],
    () => {
      generation++
      restoredProject.value = savedProject.value = undefined
      resetFilters()
      open.value = false
      task.error.value = ''
      list.resetScope()
      void refresh()
    },
    { flush: 'sync' },
  )
  onScopeDispose(() => generation++)
  watch(
    open,
    (value) => {
      if (!value) {
        generation++
        intent.reset()
        if (savedProject.value) {
          savedProject.value = undefined
          void refresh()
        }
      }
    },
    { flush: 'sync' },
  )
  onMounted(refresh)
  return {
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
    search: list.keyword,
    submitSearch: list.search,
    resetSearch,
    filters,
    filter,
    sort: list.sort,
    changeSort: list.changeSort,
    pagination: list.pagination,
    page: list.page,
    edit,
    save,
    remove,
  }
}
