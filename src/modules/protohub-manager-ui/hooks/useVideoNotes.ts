import { computed, onScopeDispose, reactive, ref, shallowRef, watch, type Ref } from 'vue'
import { Modal } from 'ant-design-vue'
import { download } from '@/shared/api/client'
import { ApiError } from '@/shared/api/errors'
import { t } from '@/shared/i18n'
import { secureId } from '@/shared/utils/secure-id'
import type { PrototypePage, Revision } from '../types'
import type { RevisionVideo, VideoDraft, VideoMutation } from '../types/video-notes'
import { videoNotesApi as api } from '../api/video-notes'
import {
  captionLimit,
  validVideoDraft,
  validVideoFile,
  videoDraft,
  videoLimit,
  videoPages,
} from '../utils/video-notes'

type Command = { key: string } & (
  | { kind: 'upload'; file: File; title: string; description: string }
  | { kind: 'update'; id: string; expectedVersion: number; draft: VideoDraft }
  | {
      kind: 'caption'
      id: string
      expectedVersion: number
      file: File
      language: string
      label: string
    }
  | { kind: 'remove' | 'removeCaption'; id: string; expectedVersion: number }
)
/** Requests and blobs belong to one actor, permission set and immutable revision. */
export function useVideoNotes(
  revision: Ref<Revision>,
  pages: Ref<PrototypePage[]>,
  readable: Ref<boolean>,
  editable: Ref<boolean>,
  actorId: Ref<string>,
) {
  const rows = shallowRef<RevisionVideo[]>([]),
    selected = shallowRef<RevisionVideo>()
  const loading = ref(false),
    busy = ref(false),
    error = ref(''),
    writeError = ref(''),
    notice = ref('')
  const mode = ref<'upload' | 'edit' | 'caption'>(),
    draft = reactive<VideoDraft>(videoDraft())
  const file = shallowRef<File>(),
    rightsConfirmed = ref(false),
    language = ref(''),
    label = ref('')
  const unknown = ref(false),
    conflict = ref(false),
    progress = ref(0),
    pending = shallowRef<Command>()
  const mediaUrl = ref(''),
    captionUrl = ref(''),
    mediaLoading = ref(false),
    mediaError = ref('')
  const downloadBusy = ref(false)
  let baseline = '',
    generation = 0,
    mediaGeneration = 0
  let controller: AbortController | undefined,
    mediaController: AbortController | undefined,
    downloadController: AbortController | undefined
  const blocked = computed(() => busy.value || unknown.value)
  const dirty = computed(
    () =>
      !!mode.value &&
      (!!file.value ||
        rightsConfirmed.value ||
        JSON.stringify([draft, language.value, label.value]) !== baseline),
  )
  const matches = (row: RevisionVideo) =>
    row.projectId === revision.value.projectId &&
    row.versionId === revision.value.versionId &&
    row.revisionId === revision.value.id
  function clearMedia() {
    mediaGeneration++
    mediaController?.abort()
    mediaController = undefined
    for (const url of [mediaUrl.value, captionUrl.value]) if (url) URL.revokeObjectURL(url)
    mediaUrl.value = captionUrl.value = mediaError.value = ''
    mediaLoading.value = false
  }
  function clearDownload() {
    downloadController?.abort()
    downloadController = undefined
    downloadBusy.value = false
  }
  function resetEditor() {
    mode.value = undefined
    file.value = undefined
    rightsConfirmed.value = false
    language.value = label.value = ''
    Object.assign(draft, videoDraft(selected.value))
    baseline = JSON.stringify([draft, language.value, label.value])
    pending.value = undefined
    unknown.value = conflict.value = false
    progress.value = 0
    writeError.value = ''
  }
  function invalidate() {
    generation++
    controller?.abort()
    clearDownload()
    controller = undefined
    loading.value = busy.value = downloadBusy.value = false
    rows.value = []
    selected.value = undefined
    error.value = notice.value = ''
    clearMedia()
    resetEditor()
  }
  function authorized(cause: unknown) {
    if (cause instanceof ApiError && [401, 403].includes(cause.status)) {
      invalidate()
      error.value = t('proto.videoForbidden')
      return false
    }
    return true
  }
  const message = (cause: unknown) => (cause instanceof Error ? cause.message : t('common.unknown'))
  async function load() {
    if (!readable.value || blocked.value) return
    clearDownload()
    const current = ++generation
    controller?.abort()
    const abort = (controller = new AbortController())
    loading.value = true
    error.value = ''
    try {
      const result = await api.query(revision.value.versionId, revision.value.id, {
        signal: abort.signal,
        silent: true,
      })
      if (current !== generation || abort.signal.aborted || !readable.value) return
      if (!result.data.every(matches)) throw new Error(t('common.invalid'))
      rows.value = result.data
    } catch (cause) {
      if (current !== generation || abort.signal.aborted) return
      if (authorized(cause)) {
        rows.value = []
        error.value = message(cause)
      }
    } finally {
      if (current === generation) loading.value = false
    }
  }
  async function canLeave() {
    if (busy.value) return false
    if (!dirty.value && !unknown.value) return true
    return new Promise<boolean>((resolve) =>
      Modal.confirm({
        title: t('proto.videoLeaveTitle'),
        content: t(unknown.value ? 'proto.videoLeaveUnknown' : 'proto.videoLeaveHint'),
        okText: t('proto.videoDiscard'),
        cancelText: t('common.cancel'),
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      }),
    )
  }
  async function select(row?: RevisionVideo) {
    if (!readable.value || (row && !matches(row)) || !(await canLeave())) return false
    clearMedia()
    clearDownload()
    selected.value = row
    resetEditor()
    notice.value = ''
    return true
  }
  async function edit(next: 'upload' | 'edit' | 'caption') {
    if (!editable.value || (next !== 'upload' && !selected.value) || !(await canLeave()))
      return false
    resetEditor()
    mode.value = next
    if (next === 'upload') {
      selected.value = undefined
      clearMedia()
      Object.assign(draft, videoDraft())
    }
    language.value = selected.value?.caption?.language || 'zh-CN'
    label.value = selected.value?.caption?.label || ''
    baseline = JSON.stringify([draft, language.value, label.value])
    return true
  }
  async function cancelEdit() {
    if (!(await canLeave())) return false
    resetEditor()
    return true
  }
  function choose(value?: File) {
    if (
      !editable.value ||
      blocked.value ||
      !value ||
      !['upload', 'caption'].includes(mode.value || '')
    )
      return
    file.value = undefined
    writeError.value = ''
    if (!validVideoFile(value, mode.value === 'caption'))
      writeError.value = t(
        mode.value === 'caption' ? 'proto.videoCaptionInvalid' : 'proto.videoFileInvalid',
      )
    else file.value = value
  }
  function accept(result: VideoMutation, command: Command) {
    if (
      !result ||
      typeof result.id !== 'string' ||
      !result.id ||
      (command.kind !== 'upload' && result.id !== command.id) ||
      !['current', 'missing'].includes(result.outcome) ||
      (result.outcome === 'current'
        ? !result.current || result.current.id !== result.id || !matches(result.current)
        : result.current !== null)
    )
      throw new Error(t('common.invalid'))
    clearMedia()
    rows.value = rows.value.filter((row) => row.id !== result.id)
    if (result.current)
      rows.value = [...rows.value, result.current].sort(
        (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )
    selected.value = result.current || undefined
    resetEditor()
    notice.value = t(result.outcome === 'missing' ? 'proto.videoMissing' : 'proto.videoSaved')
  }
  async function run(command: Command) {
    if (!editable.value || !readable.value || busy.value) return
    clearDownload()
    const current = ++generation,
      scope = revision.value
    controller?.abort()
    const abort = (controller = new AbortController())
    pending.value = command
    busy.value = true
    writeError.value = notice.value = ''
    conflict.value = false
    progress.value = 0
    try {
      const options = {
        signal: abort.signal,
        silent: true,
        onUploadProgress: (event: { loaded: number; total?: number }) => {
          if (current === generation)
            progress.value = Math.min(100, Math.round((event.loaded / (event.total || 1)) * 100))
        },
      }
      const result =
        command.kind === 'upload'
          ? await api.upload(
              scope.versionId,
              scope.id,
              command.file,
              command.title,
              command.description,
              command.key,
              options,
            )
          : command.kind === 'update'
            ? await api.update(
                scope.versionId,
                scope.id,
                command.id,
                command.draft,
                command.expectedVersion,
                command.key,
                options,
              )
            : command.kind === 'caption'
              ? await api.caption(
                  scope.versionId,
                  scope.id,
                  command.id,
                  command.file,
                  command.language,
                  command.label,
                  command.expectedVersion,
                  command.key,
                  options,
                )
              : await api[command.kind](
                  scope.versionId,
                  scope.id,
                  command.id,
                  command.expectedVersion,
                  command.key,
                  options,
                )
      if (current !== generation || abort.signal.aborted || !readable.value || !editable.value)
        return
      accept(result, command)
    } catch (cause) {
      if (current !== generation || abort.signal.aborted || !authorized(cause)) return
      unknown.value = !(cause instanceof ApiError) || cause.status === 0 || cause.status >= 500
      if (!unknown.value) pending.value = undefined
      conflict.value =
        cause instanceof ApiError &&
        (cause.status === 409 || cause.code === 'PROTOTYPE_HUB_VIDEO_CONFLICT')
      writeError.value = t(
        unknown.value
          ? 'proto.videoUnknown'
          : conflict.value
            ? 'proto.videoConflict'
            : 'common.unknown',
      )
      if (!unknown.value && !conflict.value) writeError.value = message(cause)
    } finally {
      if (current === generation) {
        busy.value = false
        controller = undefined
      }
    }
  }
  async function save() {
    if (!editable.value || blocked.value || !mode.value) return
    writeError.value = ''
    if (mode.value === 'caption') {
      if (
        !selected.value ||
        !file.value ||
        !validVideoFile(file.value, true) ||
        !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(language.value) ||
        !label.value.trim() ||
        label.value.length > 80 ||
        label.value.includes('\0')
      ) {
        writeError.value = t('proto.videoCaptionInvalid')
        return
      }
      return run({
        kind: 'caption',
        key: secureId(),
        id: selected.value.id,
        expectedVersion: selected.value.configVersion,
        file: file.value,
        language: language.value,
        label: label.value,
      })
    }
    if (
      !validVideoDraft(
        draft,
        selected.value?.durationMs || 86400000,
        new Set(videoPages(pages.value).map((page) => page.pageId!)),
      )
    ) {
      writeError.value = t('proto.videoDraftInvalid')
      return
    }
    if (mode.value === 'upload') {
      if (!file.value || !validVideoFile(file.value) || !rightsConfirmed.value) {
        writeError.value = t('proto.videoRightsRequired')
        return
      }
      return run({
        kind: 'upload',
        key: secureId(),
        file: file.value,
        title: draft.title,
        description: draft.description,
      })
    }
    if (selected.value)
      return run({
        kind: 'update',
        key: secureId(),
        id: selected.value.id,
        expectedVersion: selected.value.configVersion,
        draft: videoDraft(draft),
      })
  }
  async function retry() {
    if (unknown.value && pending.value) await run(pending.value)
  }
  async function remove(caption = false) {
    const row = selected.value
    if (
      !editable.value ||
      blocked.value ||
      !row ||
      (caption && !row.caption) ||
      !(await canLeave())
    )
      return
    Modal.confirm({
      title: t(caption ? 'proto.videoCaptionRemoveTitle' : 'proto.videoDeleteTitle'),
      content: t(caption ? 'proto.videoCaptionRemoveHint' : 'proto.videoDeleteHint'),
      okText: t('common.delete'),
      okType: 'danger',
      cancelText: t('common.cancel'),
      onOk: () =>
        run({
          kind: caption ? 'removeCaption' : 'remove',
          key: secureId(),
          id: row.id,
          expectedVersion: row.configVersion,
        }),
    })
  }
  async function reload() {
    const row = selected.value
    if (!row || blocked.value || !(await canLeave())) return
    clearDownload()
    const current = ++generation
    const abort = (controller = new AbortController())
    busy.value = true
    try {
      const result = await api.get(revision.value.versionId, revision.value.id, row.id, {
        signal: abort.signal,
        silent: true,
      })
      if (current !== generation || abort.signal.aborted || !readable.value) return
      if (result.id !== row.id || !matches(result)) throw new Error(t('common.invalid'))
      accept(
        { id: row.id, outcome: 'current', current: result },
        {
          kind: 'update',
          key: '',
          id: row.id,
          expectedVersion: row.configVersion,
          draft: videoDraft(row),
        },
      )
    } catch (cause) {
      if (current !== generation || abort.signal.aborted || !authorized(cause)) return
      if (cause instanceof ApiError && cause.status === 404) {
        rows.value = rows.value.filter((value) => value.id !== row.id)
        selected.value = undefined
        clearMedia()
        resetEditor()
        notice.value = t('proto.videoMissing')
      } else writeError.value = message(cause)
    } finally {
      if (current === generation) busy.value = false
    }
  }
  async function loadMedia() {
    const row = selected.value
    if (!row || !readable.value || !matches(row) || mediaLoading.value) return
    clearMedia()
    const current = mediaGeneration,
      abort = (mediaController = new AbortController())
    mediaLoading.value = true
    try {
      const options = { signal: abort.signal, silent: true }
      const content = await api.content(
        revision.value.versionId,
        revision.value.id,
        row.id,
        false,
        options,
      )
      if (
        current !== mediaGeneration ||
        abort.signal.aborted ||
        !readable.value ||
        selected.value !== row
      )
        return
      if (
        content.blob.size > videoLimit ||
        content.blob.size !== row.fileSize ||
        !/^video\/mp4(?:;|$)/i.test(content.contentType)
      )
        throw new Error(t('proto.videoMediaFailed'))
      mediaUrl.value = URL.createObjectURL(content.blob)
      if (row.caption) {
        const caption = await api.content(
          revision.value.versionId,
          revision.value.id,
          row.id,
          true,
          options,
        )
        if (
          current !== mediaGeneration ||
          abort.signal.aborted ||
          !readable.value ||
          selected.value !== row
        )
          return
        if (
          caption.blob.size > captionLimit ||
          caption.blob.size !== row.caption.fileSize ||
          !/^text\/vtt(?:;|$)/i.test(caption.contentType)
        )
          throw new Error(t('proto.videoCaptionFailed'))
        captionUrl.value = URL.createObjectURL(new Blob([caption.blob], { type: 'text/vtt' }))
      }
    } catch (cause) {
      if (current !== mediaGeneration || abort.signal.aborted || !authorized(cause)) return
      mediaError.value = message(cause)
    } finally {
      if (current === mediaGeneration) mediaLoading.value = false
    }
  }
  async function downloadOriginal(caption = false) {
    const row = selected.value
    if (!row || !readable.value || !matches(row) || downloadBusy.value || (caption && !row.caption))
      return
    const current = generation,
      abort = (downloadController = new AbortController())
    downloadBusy.value = true
    writeError.value = ''
    try {
      const result = await api.content(
        revision.value.versionId,
        revision.value.id,
        row.id,
        caption,
        { signal: abort.signal, silent: true },
      )
      if (
        current !== generation ||
        abort.signal.aborted ||
        !readable.value ||
        selected.value !== row
      )
        return
      if (
        result.blob.size > (caption ? captionLimit : videoLimit) ||
        result.blob.size !== (caption ? row.caption!.fileSize : row.fileSize)
      )
        throw new Error(t('common.invalid'))
      await download(result)
    } catch (cause) {
      if (current === generation && !abort.signal.aborted && authorized(cause))
        writeError.value = message(cause)
    } finally {
      if (current === generation) downloadBusy.value = false
    }
  }
  watch(
    [
      () => revision.value.projectId,
      () => revision.value.versionId,
      () => revision.value.id,
      actorId,
      readable,
      editable,
    ],
    () => {
      invalidate()
      if (readable.value && actorId.value) void load()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(invalidate)
  return {
    rows,
    selected,
    loading,
    busy,
    error,
    writeError,
    notice,
    mode,
    draft,
    file,
    rightsConfirmed,
    language,
    label,
    unknown,
    conflict,
    progress,
    blocked,
    dirty,
    mediaUrl,
    captionUrl,
    mediaLoading,
    mediaError,
    downloadBusy,
    load,
    select,
    edit,
    cancelEdit,
    choose,
    save,
    retry,
    remove,
    reload,
    canLeave,
    clearMedia,
    loadMedia,
    downloadOriginal,
  }
}
