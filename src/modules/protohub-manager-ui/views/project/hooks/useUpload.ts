import { computed, ref, reactive, watch, onScopeDispose, type Ref } from 'vue'
import { message } from 'ant-design-vue'
import { versionsApi } from '@/modules/protohub-manager-ui/api'
import { createCreationIntent } from '@/modules/protohub-manager-ui/utils/creation-intent'
import {
  FolderArchiveError,
  prepareFolderArchive,
  type FolderArchiveProgress,
  type FolderArchiveResult,
  type FolderPathIssue,
} from '@/modules/protohub-manager-ui/utils/folder-archive'
import { t } from '@/shared/i18n'
import { ApiError } from '@/shared/api/errors'
import { contentType } from '@/app/modules/extensions'
import type { UploadContext } from '@/modules/protohub-manager-ui/types'
import {
  emptySource,
  normalizedSource,
  validSourceUrl,
} from '@/modules/protohub-manager-ui/utils/material-source'

export function validZip(file: File): boolean {
  return /\.zip$/i.test(file.name) && file.size > 0 && file.size <= 500 * 1024 * 1024
}

/** Keeps local packing separate from the existing upload API and isolates each dialog session. */
export function useUpload(
  open: Ref<boolean>,
  context: Ref<UploadContext>,
  done: () => void,
  close: () => void,
) {
  const phase = ref<'idle' | 'packing' | 'uploading'>('idle')
  const task = { busy: computed(() => phase.value !== 'idle'), error: ref('') }
  const form = reactive({ versionName: '', description: '', ...emptySource() })
  const file = ref<File>()
  const folder = ref<Omit<FolderArchiveResult, 'file'>>()
  const folderPathIssues = ref<readonly FolderPathIssue[]>([])
  const folderPathIssueCount = ref(0)
  const packingProgress = ref<FolderArchiveProgress>({ phase: 'reading', percent: 0 })
  const progress = ref(0)
  const outcomeUnknown = ref(false)
  const intent = createCreationIntent()
  let controller: AbortController | undefined
  let generation = 0
  let disposed = false

  /** Invalidates callbacks before aborting; an old request may still resolve after a reopen. */
  function stop() {
    generation++
    controller?.abort()
    controller = undefined
    phase.value = 'idle'
    task.error.value = ''
    folderPathIssues.value = []
    folderPathIssueCount.value = 0
  }

  const target = [
    open,
    () => context.value.projectId,
    () => context.value.version?.id,
    () => context.value.version?.currentRevisionId,
    () => context.value.projectType,
  ] as const
  // A parent may switch targets without closing; discard work owned by the previous target.
  watch(
    target,
    () => {
      stop()
      intent.reset()
    },
    { flush: 'sync' },
  )
  watch(target, ([value]) => {
    if (value) {
      form.versionName = context.value.version?.versionName || ''
      form.description = context.value.version?.description || ''
      Object.assign(form, emptySource())
      file.value = undefined
      folder.value = undefined
      progress.value = 0
      outcomeUnknown.value = false
      task.error.value = ''
    }
  })

  /** A real new selection replaces the previous file even when validation fails. */
  function clearSelection() {
    file.value = undefined
    folder.value = undefined
    folderPathIssues.value = []
    folderPathIssueCount.value = 0
    task.error.value = ''
    outcomeUnknown.value = false
    progress.value = 0
    intent.reset()
  }

  function choose(selected: File) {
    if (task.busy.value || outcomeUnknown.value || !open.value || disposed) return
    clearSelection()
    const type = context.value.projectType || 'prototype'
    const policy = contentType(type)?.importFile
    if (type === 'prototype' ? !validZip(selected) : !policy?.validate(selected)) {
      task.error.value = t(
        type === 'prototype'
          ? 'proto.zipInvalid'
          : policy?.errorKey || 'proto.projectTypeUnavailable',
      )
      return
    }
    file.value = selected
  }

  /** Selecting a directory only prepares a ZIP. Saving remains an explicit create/update action. */
  async function chooseFolder(selected: readonly File[]) {
    if ((context.value.projectType || 'prototype') !== 'prototype') return
    // An empty FileList is the picker cancel event, not a request to clear a valid selection.
    if (selected.length === 0 || task.busy.value || outcomeUnknown.value || !open.value || disposed)
      return
    clearSelection()
    const current = ++generation
    const abort = new AbortController()
    controller = abort
    phase.value = 'packing'
    packingProgress.value = { phase: 'reading', percent: 0 }
    try {
      const result = await prepareFolderArchive(selected, {
        signal: abort.signal,
        onProgress: (value) => {
          if (generation === current && !disposed) packingProgress.value = value
        },
      })
      if (generation !== current || disposed || !open.value) return
      file.value = result.file
      folder.value = {
        rootName: result.rootName,
        fileCount: result.fileCount,
        totalBytes: result.totalBytes,
      }
    } catch (cause) {
      if (generation !== current || disposed || abort.signal.aborted) return
      if (cause instanceof FolderArchiveError && cause.issues.length) {
        folderPathIssues.value = cause.issues
        folderPathIssueCount.value = cause.totalIssueCount
        task.error.value = t('proto.folderPathIssues', { count: cause.totalIssueCount })
      } else
        task.error.value = t(
          `proto.folderErrors.${cause instanceof FolderArchiveError ? cause.code : 'failed'}`,
        )
    } finally {
      if (generation === current && !disposed) {
        controller = undefined
        phase.value = 'idle'
      }
    }
  }

  /** Stops only local preparation; no server request has been made at this stage. */
  function cancelPacking() {
    if (phase.value !== 'packing') return
    stop()
    clearSelection()
  }

  async function submit() {
    if (task.busy.value || !open.value || disposed) return
    const source = normalizedSource(form)
    if (!validSourceUrl(source.sourceUrl)) {
      task.error.value = t('proto.materialUrlInvalid')
      return
    }
    if (!file.value) {
      task.error.value = t(
        contentType(context.value.projectType)?.importFile?.errorKey || 'proto.zipInvalid',
      )
      return
    }
    if (context.value.version?.migrationRequired) {
      task.error.value = t('proto.revisionMigrationRequired')
      return
    }
    const current = ++generation
    const abort = new AbortController()
    controller = abort
    phase.value = 'uploading'
    progress.value = 0
    task.error.value = ''
    outcomeUnknown.value = false
    const options = {
      signal: abort.signal,
      silent: true,
      onUploadProgress: (event: { loaded: number; total?: number }) => {
        if (generation !== current || disposed) return
        progress.value = event.total
          ? Math.min(100, Math.round((event.loaded / event.total) * 100))
          : 0
      },
    }
    const args: [string, string, File] = [
      form.versionName.trim(),
      form.description.trim(),
      file.value,
    ]
    const target = context.value
    try {
      const updateOptions =
        target.version &&
        (target.projectType || 'prototype') !== 'prototype' &&
        contentType(target.projectType)
          ? {
              ...options,
              headers: {
                'Idempotency-Key': intent.key([
                  target.projectId,
                  target.version.id,
                  target.version.currentRevisionId || undefined,
                  ...args,
                  ...Object.values(source),
                ]),
              },
            }
          : options
      // Manual retries retain the original payload/key so a lost success can replay its receipt.
      await (target.version
        ? versionsApi.update(
            target.version.id,
            ...args,
            target.version.currentRevisionId || undefined,
            updateOptions,
            source,
          )
        : versionsApi.upload(
            target.projectId,
            ...args,
            {
              ...options,
              headers: {
                'Idempotency-Key': intent.key([
                  target.projectId,
                  ...args,
                  ...Object.values(source),
                ]),
              },
            },
            source,
          ))
      if (generation !== current || disposed || !open.value) return
      intent.reset()
      void message.success(t('proto.uploadSuccess'))
      done()
      close()
    } catch (cause) {
      if (generation !== current || disposed || abort.signal.aborted) return
      if (cause instanceof ApiError && cause.cancelled) return
      outcomeUnknown.value = !(cause instanceof ApiError) || cause.status === 0
      task.error.value =
        cause instanceof ApiError && cause.code === 'PROTOTYPE_HUB_VERSION_CONFLICT'
          ? t('proto.revisionConflict')
          : cause instanceof Error
            ? cause.message
            : t('common.unknown')
    } finally {
      if (generation === current && !disposed) {
        controller = undefined
        phase.value = 'idle'
      }
    }
  }

  function cancel() {
    if (outcomeUnknown.value) return
    stop()
    close()
  }
  onScopeDispose(() => {
    disposed = true
    stop()
  })
  return {
    task,
    form,
    file,
    folder,
    folderPathIssues,
    folderPathIssueCount,
    phase,
    packingProgress,
    progress,
    outcomeUnknown,
    choose,
    chooseFolder,
    submit,
    cancelPacking,
    cancel,
  }
}
