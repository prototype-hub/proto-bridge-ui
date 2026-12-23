import { computed, reactive, ref, shallowRef, watch, onScopeDispose, type Ref } from 'vue'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
import { ApiError } from '@/shared/api/errors'
import { t } from '@/shared/i18n'
import { usePermissions } from '@/shared/auth/provider'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import { useProjectActor } from './useProjectActor'
import type { Project, ProjectMember, MemberCandidate } from '@/modules/protohub-manager-ui/types'

/** Own requests for one open member dialog; closing, project changes and lost scope invalidate every callback. */
export function useProjectMembers(
  project: Ref<Project | undefined>,
  open: Ref<boolean>,
  changed: () => void,
) {
  const members = shallowRef<ProjectMember[]>([])
  const candidates = shallowRef<MemberCandidate[]>([])
  const loading = ref(false)
  const searching = ref(false)
  const busy = ref(false)
  const error = ref('')
  const loadError = ref('')
  const searchError = ref('')
  const notice = ref('')
  // The form and its controls must share this object before synchronous field-change validation.
  const form = reactive({
    userIds: [] as string[],
    ownerId: undefined as string | undefined,
    role: 'viewer' as 'editor' | 'viewer',
  })
  let generation = 0
  let memberRequest: AbortController | undefined
  let candidateRequest: AbortController | undefined
  let mutationRequest: AbortController | undefined
  let searchTimer: ReturnType<typeof setTimeout> | undefined

  const permissions = usePermissions()
  const p = computed(() => projectPermissions(project.value?.projectType))
  const actor = useProjectActor(clear)
  const allowed = () =>
    open.value &&
    actor.current() &&
    permissions.can(p.value.project.save) &&
    projectAllows(project.value, 'manageMembers')
  const active = (current: number, signal: AbortSignal) =>
    current === generation && !signal.aborted && allowed()
  function clear() {
    generation++
    memberRequest?.abort()
    candidateRequest?.abort()
    mutationRequest?.abort()
    clearTimeout(searchTimer)
    members.value = []
    candidates.value = []
    loading.value = false
    searching.value = false
    busy.value = false
    error.value = ''
    loadError.value = ''
    searchError.value = ''
    notice.value = ''
    form.userIds = []
    form.ownerId = undefined
    form.role = 'viewer'
  }
  function message(cause: unknown) {
    return cause instanceof Error ? cause.message : t('common.unknown')
  }
  function accessRejected(cause: unknown) {
    if (!(cause instanceof ApiError) || ![403, 404].includes(cause.status)) return false
    // One rejected scope check invalidates sibling requests, including a candidate search already in flight.
    clear()
    error.value = message(cause)
    changed()
    return true
  }
  async function load() {
    if (!allowed() || !project.value) return
    const id = project.value.id
    const current = generation
    memberRequest?.abort()
    const request = new AbortController()
    memberRequest = request
    members.value = []
    loading.value = true
    error.value = ''
    loadError.value = ''
    try {
      const result = await projectsApi.members(id, { signal: request.signal, silent: true })
      if (active(current, request.signal)) members.value = result
    } catch (cause) {
      if (active(current, request.signal) && !accessRejected(cause))
        loadError.value = message(cause)
    } finally {
      if (current === generation && memberRequest === request) loading.value = false
    }
  }
  async function findCandidates(keyword: string) {
    if (!allowed() || !project.value) return
    const id = project.value.id
    const current = generation
    candidateRequest?.abort()
    const request = new AbortController()
    candidateRequest = request
    searching.value = true
    candidates.value = []
    searchError.value = ''
    try {
      const result = await projectsApi.candidates(id, keyword.trim(), {
        signal: request.signal,
        silent: true,
      })
      if (active(current, request.signal)) candidates.value = result
    } catch (cause) {
      if (active(current, request.signal) && !accessRejected(cause))
        searchError.value = message(cause)
    } finally {
      if (current === generation && candidateRequest === request) searching.value = false
    }
  }
  function search(keyword: string) {
    clearTimeout(searchTimer)
    // Stop the old search now; its result must not refill options during the debounce window.
    candidateRequest?.abort()
    candidates.value = []
    searchTimer = setTimeout(() => void findCandidates(keyword), 250)
  }
  async function mutate(
    action: (id: string, options: { signal: AbortSignal; silent: boolean }) => Promise<unknown>,
  ) {
    if (!allowed() || !project.value || busy.value) return
    const id = project.value.id
    const current = generation
    const request = new AbortController()
    mutationRequest = request
    busy.value = true
    error.value = ''
    notice.value = ''
    try {
      await action(id, { signal: request.signal, silent: true })
      if (!active(current, request.signal)) return
      form.ownerId = undefined
      await load()
      if (current === generation) changed()
    } catch (cause) {
      if (!active(current, request.signal) || (cause instanceof ApiError && cause.cancelled)) return
      if (!accessRejected(cause)) error.value = message(cause)
    } finally {
      if (current === generation) busy.value = false
    }
  }
  function save(selectedUserId: string, selectedRole = form.role) {
    if (!selectedUserId || !['editor', 'viewer'].includes(selectedRole)) return Promise.resolve()
    if (members.value.some((member) => member.userId === selectedUserId && member.role === 'owner'))
      return Promise.resolve()
    return mutate((id, options) =>
      projectsApi.saveMember(id, selectedUserId, selectedRole, options),
    )
  }
  async function saveSelected() {
    const selected = [...new Set(form.userIds)],
      selectedRole = form.role
    if (
      !allowed() ||
      !project.value ||
      project.value.claimRequired ||
      busy.value ||
      !selected.length ||
      !['editor', 'viewer'].includes(selectedRole) ||
      selected.some((id) =>
        members.value.some((member) => member.userId === id && member.role === 'owner'),
      )
    )
      return
    const projectId = project.value.id,
      current = generation
    const request = new AbortController()
    mutationRequest = request
    busy.value = true
    error.value = ''
    notice.value = ''
    let completed = 0
    try {
      for (const userId of selected) {
        if (!active(current, request.signal)) return
        await projectsApi.saveMember(projectId, userId, selectedRole, {
          signal: request.signal,
          silent: true,
        })
        if (!active(current, request.signal)) return
        completed++
        form.userIds = form.userIds.filter((id) => id !== userId)
      }
      await load()
      if (!active(current, request.signal)) return
      notice.value = t('proto.membersSaved', { count: completed })
      changed()
    } catch (cause) {
      if (
        !active(current, request.signal) ||
        (cause instanceof ApiError && cause.cancelled) ||
        accessRejected(cause)
      )
        return
      const failure = message(cause)
      // A failed response may still have committed. Read back once, then leave the remaining choices for the user.
      await load()
      if (!active(current, request.signal)) return
      error.value = `${t('proto.membersSaveStopped', { completed, remaining: form.userIds.length })} ${failure}`
      changed()
    } finally {
      if (current === generation) {
        busy.value = false
        mutationRequest = undefined
      }
    }
  }
  function remove(member: ProjectMember) {
    if (member.role === 'owner') return Promise.resolve()
    return mutate((id, options) => projectsApi.removeMember(id, member.userId, options))
  }
  function claim() {
    const selected = form.ownerId
    if (!selected || project.value?.role !== 'admin' || !project.value.claimRequired)
      return Promise.resolve()
    return mutate((id, options) => projectsApi.claim(id, selected, options))
  }
  watch(
    [
      () => open.value,
      () => project.value?.id,
      () => project.value?.role,
      () => project.value?.capabilities?.manageMembers,
      () => project.value?.claimRequired,
      () => permissions.can(p.value.project.save),
    ],
    () => {
      clear()
      if (allowed()) {
        void load()
        void findCandidates('')
      }
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(clear)
  return {
    members,
    candidates,
    loading,
    searching,
    busy,
    error,
    loadError,
    searchError,
    form,
    notice,
    load,
    search,
    save,
    saveSelected,
    remove,
    claim,
  }
}
