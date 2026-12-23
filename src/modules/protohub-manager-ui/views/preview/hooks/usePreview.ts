import { computed, ref, shallowRef, watch, onScopeDispose } from 'vue'
import { useRoute } from 'vue-router'
import { projectsApi, versionsApi } from '@/modules/protohub-manager-ui/api'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
import { previewIdentity } from '@/modules/protohub-manager-ui/utils/preview-location'
import { runtimePageUrl } from '@/modules/protohub-manager-ui/utils/urls'
import { usePermissions } from '@/shared/auth/provider'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import { ApiError } from '@/shared/api/errors'
import { t } from '@/shared/i18n'
import { contentType, type MemberContentContext } from '@/app/modules/extensions'
import type { WorkspaceContext, Project, Revision } from '@/modules/protohub-manager-ui/types'

/** Renew the original member grant without replacing the workspace or its fixed revision. */
export function usePreview(onMemberUnavailable?: () => void, actorId: () => string = () => '') {
  const route = useRoute()
  const permissions = usePermissions()
  const allowed = (selected: Project) => {
    const scoped = projectPermissions(selected.projectType)
    return permissions.can(scoped.project.query) && permissions.can(scoped.version.query)
  }
  const data = shallowRef<WorkspaceContext>()
  const content = shallowRef<MemberContentContext>()
  const project = shallowRef<Project>()
  const revision = shallowRef<Revision>()
  const loading = ref(false)
  const error = ref('')
  const expired = ref(false)
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let renewalTimer: ReturnType<typeof setTimeout> | undefined
  let renewalController: AbortController | undefined
  let deadline = 0
  let generation = 0

  function clear() {
    generation++
    controller?.abort()
    renewalController?.abort()
    clearTimeout(timer)
    clearTimeout(renewalTimer)
    deadline = 0
    data.value = undefined
    content.value = undefined
    project.value = undefined
    revision.value = undefined
  }
  function expire(unavailable = false) {
    clear()
    loading.value = false
    expired.value = true
    error.value = t('proto.previewExpired')
    if (unavailable) onMemberUnavailable?.()
  }
  function checkDeadline() {
    if (deadline && Date.now() >= deadline) expire()
  }
  document.addEventListener('visibilitychange', checkDeadline)

  function scheduleRenewal(
    current: number,
    versionId: string,
    revisionId: string,
    session: { runtimeBaseUrl: string; previewUrl: string; expiresAt: number },
  ) {
    deadline = session.expiresAt
    clearTimeout(timer)
    clearTimeout(renewalTimer)
    timer = setTimeout(() => expire(), Math.max(0, deadline - Date.now()))
    const token = session.runtimeBaseUrl.split('/').filter(Boolean).at(-1) || ''
    if (!/^[a-f0-9]{64}$/.test(token)) return
    async function renew() {
      if (current !== generation || !data.value) return
      if (Date.now() >= deadline) return expire()
      const request = new AbortController()
      renewalController = request
      try {
        const result = await versionsApi.renewRevisionPreviewSession(versionId, revisionId, token, {
          signal: request.signal,
          silent: true,
        })
        if (current !== generation || request.signal.aborted) return
        if (Date.now() >= deadline) return expire()
        if (
          result.runtimeBaseUrl !== session.runtimeBaseUrl ||
          result.previewUrl !== session.previewUrl ||
          !Number.isFinite(result.expiresAt) ||
          result.expiresAt <= Date.now()
        )
          return expire(true)
        scheduleRenewal(current, versionId, revisionId, result)
      } catch (cause) {
        if (current !== generation || request.signal.aborted) return
        if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) return expire(true)
        if (Date.now() >= deadline) return expire()
        if (deadline - Date.now() > 5000) renewalTimer = setTimeout(() => void renew(), 5000)
      }
    }
    const remaining = deadline - Date.now()
    renewalTimer = setTimeout(
      () => void renew(),
      Math.max(0, remaining - Math.min(60000, remaining / 2)),
    )
  }
  async function load() {
    clear()
    const current = generation
    const request = new AbortController()
    controller = request
    const locationPath = route.path
    const projectId = String(route.params.projectId)
    const selectedActor = actorId()
    const versionId = String(route.params.versionId)
    const revisionId = previewIdentity(route.query.revisionId)
    const options = { signal: request.signal, silent: true }
    loading.value = true
    error.value = ''
    expired.value = false
    try {
      if (revisionId === null) throw new Error(t('proto.invalidPageTarget'))
      const [selectedProject, version] = await Promise.all([
        projectsApi.get(projectId, options),
        versionsApi.get(versionId, options),
      ])
      if (current !== generation || request.signal.aborted) return
      // URL IDs are untrusted; an accessible version cannot be paired with a different project title.
      if (
        selectedProject.id !== projectId ||
        version.projectId !== projectId ||
        !allowed(selectedProject) ||
        !projectAllows(selectedProject, 'read')
      ) {
        onMemberUnavailable?.()
        throw new Error(t('proto.projectUnavailable'))
      }
      if (version.migrationRequired) throw new Error(t('proto.revisionMigrationRequired'))
      // Resolve the current pointer once. Every subsequent read uses that immutable identity.
      const selectedRevision = revisionId
        ? await versionsApi.revision(versionId, revisionId, options)
        : await versionsApi.currentRevision(versionId, options)
      if (current !== generation || request.signal.aborted) return
      if (
        !selectedRevision.id ||
        selectedRevision.versionId !== versionId ||
        selectedRevision.projectId !== projectId ||
        (revisionId && selectedRevision.id !== revisionId)
      ) {
        onMemberUnavailable?.()
        throw new Error(t('proto.projectUnavailable'))
      }
      if (!allowed(selectedProject)) return expire(true)
      if ((selectedProject.projectType || 'prototype') !== 'prototype') {
        if (!contentType(selectedProject.projectType))
          throw new Error(t('proto.projectTypeUnavailable'))
        project.value = selectedProject
        revision.value = selectedRevision
        if (actorId() !== selectedActor) return
        content.value = {
          project: selectedProject,
          revision: selectedRevision,
          actorId: selectedActor,
        }
        return
      }
      const [pages, previewSession] = await Promise.all([
        versionsApi.revisionPages(versionId, selectedRevision.id, options),
        versionsApi.revisionPreviewSession(versionId, selectedRevision.id, options),
      ])
      if (current !== generation || request.signal.aborted) return
      if (!allowed(selectedProject)) return expire(true)
      if (!Number.isFinite(previewSession.expiresAt) || previewSession.expiresAt <= Date.now())
        throw new Error(t('proto.previewExpired'))
      runtimePageUrl(previewSession.runtimeBaseUrl, selectedRevision.entryFile)
      project.value = selectedProject
      revision.value = selectedRevision
      data.value = {
        revisionId: selectedRevision.id,
        locationPath,
        title: selectedProject.name,
        versionName: selectedRevision.versionName,
        runtimeBaseUrl: previewSession.runtimeBaseUrl,
        entryFile: selectedRevision.entryFile,
        pages,
      }
      scheduleRenewal(current, versionId, selectedRevision.id, previewSession)
    } catch (cause) {
      if (
        current !== generation ||
        request.signal.aborted ||
        (cause instanceof ApiError && cause.cancelled)
      )
        return
      if (cause instanceof ApiError && [401, 403, 404].includes(cause.status))
        onMemberUnavailable?.()
      data.value = undefined
      content.value = undefined
      error.value = cause instanceof Error ? cause.message : t('common.unknown')
    } finally {
      if (current === generation) loading.value = false
    }
  }
  watch(
    () => !project.value || allowed(project.value),
    (canRead) => {
      if (!canRead) expire(true)
    },
    { flush: 'sync' },
  )
  let loadedScope = ''
  const key = computed(() =>
    JSON.stringify([
      route.params.projectId,
      route.params.versionId,
      route.query.revisionId,
      actorId(),
    ]),
  )
  watch(
    key,
    () => {
      const scope = JSON.stringify([route.params.projectId, route.params.versionId, actorId()])
      // Canonicalizing an already-authorized revision must not exchange a second runtime grant.
      if (
        scope === loadedScope &&
        (data.value?.revisionId || content.value?.revision.id) === route.query.revisionId
      )
        return
      loadedScope = scope
      void load()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    clear()
    document.removeEventListener('visibilitychange', checkDeadline)
  })
  return { data, content, project, revision, loading, error, expired, load }
}
