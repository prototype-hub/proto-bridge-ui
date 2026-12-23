import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { message } from 'ant-design-vue'
import { versionsApi } from '@/modules/protohub-manager-ui/api'
import type { Project, RevisionMigration, Version } from '@/modules/protohub-manager-ui/types'
import { projectAllows } from '@/modules/protohub-manager-ui/utils/project-access'
import { projectPermissions } from '@/modules/protohub-manager-ui/routes/permissions'
import { usePermissions } from '@/shared/auth/provider'
import { t } from '@/shared/i18n'
import { useProjectActor } from './useProjectActor'

/** A migration proof and confirmation belong only to the current administrator, project and version. */
export function useRevisionMigration(
  project: Ref<Project | undefined>,
  refresh: () => Promise<void>,
) {
  const permissions = usePermissions()
  const p = computed(() => projectPermissions(project.value?.projectType))
  const target = shallowRef<Version>()
  const report = shallowRef<RevisionMigration>()
  const confirmed = ref(false)
  const phase = ref<'' | 'checking' | 'applying'>('')
  const error = ref('')
  const needsRecheck = ref(false)
  let generation = 0
  let controller: AbortController | undefined
  function invalidate() {
    generation++
    controller?.abort()
    controller = undefined
    phase.value = ''
    report.value = undefined
    confirmed.value = false
    error.value = ''
    needsRecheck.value = false
  }
  function close() {
    invalidate()
    target.value = undefined
  }
  const actor = useProjectActor(close)
  const allowed = computed(
    () =>
      !actor.denied.value &&
      project.value?.role === 'admin' &&
      projectAllows(project.value, 'edit') &&
      permissions.can(p.value.project.query) &&
      permissions.can(p.value.version.query) &&
      permissions.can(p.value.version.save),
  )
  const busy = computed(() => !!phase.value)
  const canApply = computed(
    () =>
      allowed.value &&
      report.value?.migrationRequired === true &&
      confirmed.value &&
      !busy.value &&
      !needsRecheck.value,
  )
  function current(epoch = generation) {
    return (
      epoch === generation &&
      actor.current() &&
      allowed.value &&
      !!target.value &&
      target.value.projectId === project.value?.id
    )
  }
  watch(
    () => [
      project.value?.id,
      project.value?.role,
      projectAllows(project.value, 'edit'),
      allowed.value,
    ],
    close,
    { flush: 'sync' },
  )
  onScopeDispose(close)

  async function run(apply: boolean) {
    if (!current() || busy.value || (apply && !canApply.value)) return
    const version = target.value!
    // Every check replaces the old proof; a failed apply can only recover through a fresh read.
    invalidate()
    const epoch = generation
    const request = new AbortController()
    controller = request
    phase.value = apply ? 'applying' : 'checking'
    try {
      const result = await versionsApi.revisionMigration(version.id, apply, {
        signal: request.signal,
        silent: true,
      })
      if (!current(epoch) || request.signal.aborted) return
      if (
        result.versionId !== version.id ||
        (apply && (!result.applied || result.migrationRequired))
      )
        throw new Error(t('common.unknown'))
      report.value = result
      if (!result.migrationRequired) {
        message.success(t('proto.revisionMigrationSuccess'))
        close()
        await refresh()
      }
    } catch (cause) {
      if (!current(epoch) || request.signal.aborted) return
      report.value = undefined
      needsRecheck.value = apply
      error.value = cause instanceof Error ? cause.message : t('common.unknown')
    } finally {
      if (epoch === generation) {
        phase.value = ''
        controller = undefined
      }
    }
  }
  function check() {
    return run(false)
  }
  function submit() {
    return run(true)
  }
  function open(version: Version) {
    if (
      !actor.current() ||
      !allowed.value ||
      !version.migrationRequired ||
      version.projectId !== project.value?.id
    )
      return
    close()
    target.value = version
    void check()
  }
  return {
    target,
    report,
    confirmed,
    phase,
    error,
    needsRecheck,
    allowed,
    busy,
    canApply,
    open,
    check,
    submit,
    close,
  }
}
