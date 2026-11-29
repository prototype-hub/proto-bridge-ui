import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { useVideoNotes } from '@/modules/protohub-manager-ui/hooks/useVideoNotes'
import { videoNotesApi as api } from '@/modules/protohub-manager-ui/api/video-notes'
import { ApiError } from '@/shared/api/errors'
import type { Revision } from '@/modules/protohub-manager-ui/types'
import type { RevisionVideo, VideoMutation } from '@/modules/protohub-manager-ui/types/video-notes'
import { hookHarness } from '../fixtures/hook-harness'
vi.mock('@/modules/protohub-manager-ui/api/video-notes', () => ({
  videoNotesApi: {
    query: vi.fn(),
    get: vi.fn(),
    upload: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    caption: vi.fn(),
    removeCaption: vi.fn(),
    content: vi.fn(),
  },
}))
vi.mock('@/shared/api/client', () => ({ download: vi.fn() }))
vi.mock('ant-design-vue', () => ({
  Modal: {
    confirm: vi.fn((options) => Promise.resolve(options.onOk()).then(() => options.afterClose?.())),
  },
}))
const wrappers: VueWrapper[] = []
const revision: Revision = {
  id: 'r1',
  projectId: 'p1',
  versionId: 'v1',
  versionName: 'V1',
  entryFile: 'index.html',
  manifestSha256: 'a'.repeat(64),
  fileCount: 1,
  totalBytes: 1,
  createdBy: 'u1',
  createdAt: 1,
}
const video: RevisionVideo = {
  id: 'video1',
  projectId: 'p1',
  versionId: 'v1',
  revisionId: 'r1',
  title: 'Demo',
  description: '',
  fileName: 'demo.mp4',
  fileSize: 4,
  sha256: 'a'.repeat(64),
  durationMs: 4000,
  points: [],
  configVersion: 0,
  createdAt: 1,
  updatedAt: 1,
}
const mutation = (current: RevisionVideo | null = video): VideoMutation => ({
  id: video.id,
  outcome: current ? 'current' : 'missing',
  current,
})
function render() {
  const scope = ref({ ...revision }),
    readable = ref(true),
    editable = ref(true),
    actor = ref('u1')
  let state!: ReturnType<typeof useVideoNotes>
  wrappers.push(
    mount(
      hookHarness(() => {
        state = useVideoNotes(
          scope,
          ref([
            {
              name: 'Home',
              pageId: 'parent',
              path: 'index.html',
              children: [{ name: 'Child', pageId: 'child', path: 'child.html' }],
            },
          ]),
          readable,
          editable,
          actor,
        )
      }),
    ),
  )
  return { state, scope, readable, editable, actor }
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.query).mockResolvedValue({
    data: [{ ...video }],
    total: 1,
    pageIndex: 0,
    pageSize: 20,
  })
  vi.mocked(api.upload).mockResolvedValue(mutation())
  vi.mocked(api.update).mockResolvedValue(mutation())
  vi.mocked(api.caption).mockResolvedValue(mutation())
  vi.mocked(api.removeCaption).mockResolvedValue(mutation())
  vi.mocked(api.remove).mockResolvedValue(mutation(null))
  vi.mocked(api.get).mockResolvedValue({ ...video, configVersion: 1, title: 'Server' })
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:private'),
    configurable: true,
  })
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
})
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()))
it('requires explicit rights and retains the original File, key and metadata through a lost upload response', async () => {
  const { state } = render()
  await flushPromises()
  await state.edit('upload')
  const file = new File(['test'], 'demo.mp4')
  state.choose(file)
  state.draft.title = 'Original'
  await state.save()
  expect(api.upload).not.toHaveBeenCalled()
  state.rightsConfirmed.value = true
  vi.mocked(api.upload).mockRejectedValueOnce(new ApiError('Lost response', 0))
  await state.save()
  expect(state.unknown.value).toBe(true)
  const original = vi.mocked(api.upload).mock.calls[0]!
  state.draft.title = 'Changed after unknown'
  await state.save()
  expect(api.upload).toHaveBeenCalledTimes(1)
  await state.retry()
  const retry = vi.mocked(api.upload).mock.calls[1]!
  expect(retry.slice(0, 6)).toEqual(original.slice(0, 6))
  expect(retry[2]).toBe(file)
  expect(state.selected.value?.id).toBe(video.id)
  expect(state.unknown.value).toBe(false)
})
it('preserves conflict drafts and only reloads after the explicit reload command', async () => {
  const { state } = render()
  await flushPromises()
  await state.select(state.rows.value[0])
  await state.edit('edit')
  state.draft.title = 'My draft'
  state.draft.points.push({
    id: 'point',
    timeMs: 1000,
    title: 'Parent point',
    notes: '',
    pageId: 'parent',
  })
  vi.mocked(api.update).mockRejectedValueOnce(
    new ApiError('Conflict', 409, 'PROTOTYPE_HUB_VIDEO_CONFLICT'),
  )
  await state.save()
  expect(state.conflict.value).toBe(true)
  expect(state.draft.title).toBe('My draft')
  expect(api.get).not.toHaveBeenCalled()
  await state.reload()
  expect(state.selected.value?.title).toBe('Server')
  expect(state.draft.title).toBe('Server')
  expect(state.mode.value).toBeUndefined()
})
it('does not resurrect a record deleted before an explicit upload retry', async () => {
  const { state } = render()
  await flushPromises()
  await state.edit('upload')
  state.choose(new File(['test'], 'demo.mp4'))
  state.draft.title = 'Demo'
  state.rightsConfirmed.value = true
  vi.mocked(api.upload)
    .mockRejectedValueOnce(new ApiError('Lost', 503))
    .mockResolvedValueOnce(mutation(null))
  await state.save()
  await state.retry()
  expect(state.rows.value).toEqual([])
  expect(state.selected.value).toBeUndefined()
  expect(api.upload).toHaveBeenCalledTimes(2)
})
it('retains exact subtitle file and expected version through retry, then accepts removal current state', async () => {
  const { state } = render()
  await flushPromises()
  await state.select(state.rows.value[0])
  await state.edit('caption')
  const file = new File(['WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nCaption\n'], 'caption.vtt')
  state.choose(file)
  state.language.value = 'en-US'
  state.label.value = 'English'
  vi.mocked(api.caption)
    .mockRejectedValueOnce(new ApiError('Lost', 0))
    .mockResolvedValueOnce(
      mutation({
        ...video,
        caption: {
          fileName: file.name,
          fileSize: file.size,
          sha256: 'b'.repeat(64),
          language: 'en-US',
          label: 'English',
        },
        configVersion: 1,
      }),
    )
  await state.save()
  const original = vi.mocked(api.caption).mock.calls[0]!
  await state.retry()
  expect(vi.mocked(api.caption).mock.calls[1]!.slice(0, 8)).toEqual(original.slice(0, 8))
  await state.remove(true)
  await flushPromises()
  expect(api.removeCaption).toHaveBeenCalledWith(
    'v1',
    'r1',
    'video1',
    1,
    expect.any(String),
    expect.any(Object),
  )
  expect(state.selected.value?.caption).toBeUndefined()
})
it('never prefetches media and revokes authenticated blobs on permission or actor change', async () => {
  const { state, editable, actor } = render()
  await flushPromises()
  await state.select(state.rows.value[0])
  expect(api.content).not.toHaveBeenCalled()
  vi.mocked(api.content).mockResolvedValue({
    blob: new Blob(['test'], { type: 'video/mp4' }),
    contentType: 'video/mp4',
    filename: 'demo.mp4',
  })
  await state.loadMedia()
  expect(state.mediaUrl.value).toBe('blob:private')
  editable.value = false
  expect(state.mediaUrl.value).toBe('')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private')
  await flushPromises()
  await state.select(state.rows.value[0])
  await state.edit('edit')
  expect(state.mode.value).toBeUndefined()
  await state.loadMedia()
  actor.value = ''
  expect(state.rows.value).toEqual([])
  expect(state.selected.value).toBeUndefined()
  expect(state.mediaUrl.value).toBe('')
})
it('ignores a late media response and pending mutation after fixed revision changes', async () => {
  const { state, scope } = render()
  await flushPromises()
  await state.select(state.rows.value[0])
  let resolve!: (value: Awaited<ReturnType<typeof api.content>>) => void
  vi.mocked(api.content).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const loading = state.loadMedia()
  scope.value = { ...revision, id: 'r2' }
  resolve({ blob: new Blob(['test']), contentType: 'video/mp4', filename: 'demo.mp4' })
  await loading
  expect(state.mediaUrl.value).toBe('')
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  expect(state.selected.value).toBeUndefined()
})
it('refuses read and write commands after read access is revoked', async () => {
  const { state, readable } = render()
  await flushPromises()
  await state.select(state.rows.value[0])
  readable.value = false
  await state.edit('upload')
  await state.save()
  await state.loadMedia()
  await state.downloadOriginal()
  expect(state.rows.value).toEqual([])
  expect(api.upload).not.toHaveBeenCalled()
  expect(api.content).not.toHaveBeenCalled()
})

it('freezes an update payload across unknown-result retries even when the displayed draft changes', async () => {
  const { state } = render()
  await flushPromises()
  await state.select(state.rows.value[0])
  await state.edit('edit')
  state.draft.title = 'Original title'
  state.draft.points.push({ id: 'p', title: 'Point', timeMs: 1, notes: 'Original notes' })
  vi.mocked(api.update).mockRejectedValueOnce(new ApiError('Lost', 0))
  await state.save()
  const original = vi.mocked(api.update).mock.calls[0]!
  state.draft.title = 'New local title'
  state.draft.points[0]!.notes = 'New local notes'
  await state.retry()
  const retried = vi.mocked(api.update).mock.calls[1]!
  expect(retried.slice(0, 6)).toEqual(original.slice(0, 6))
  expect(retried[3]).toBe(original[3])
  expect(retried[3]).toMatchObject({
    title: 'Original title',
    points: [{ notes: 'Original notes' }],
  })
})

it('cancels an old download when saving so its pending state cannot block the updated video', async () => {
  const { state } = render()
  await flushPromises()
  await state.select(state.rows.value[0])
  let finish!: (value: Awaited<ReturnType<typeof api.content>>) => void
  vi.mocked(api.content).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const downloading = state.downloadOriginal()
  expect(state.downloadBusy.value).toBe(true)
  await state.edit('edit')
  state.draft.title = 'Changed'
  await state.save()
  expect(state.downloadBusy.value).toBe(false)
  finish({ blob: new Blob(['test']), contentType: 'video/mp4', filename: 'demo.mp4' })
  await downloading
  expect(state.downloadBusy.value).toBe(false)
})
