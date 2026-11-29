import { beforeEach, expect, it, vi } from 'vitest'
import { request } from '@/shared/api/client'
import { videoNotesApi as api } from '@/modules/protohub-manager-ui/api/video-notes'
import {
  formatVideoTime,
  parseVideoTime,
  validVideoDraft,
  validVideoFile,
  videoPages,
  orderedPoints,
} from '@/modules/protohub-manager-ui/utils/video-notes'
vi.mock('@/shared/api/client', () => ({
  request: { post: vi.fn(), put: vi.fn(), get: vi.fn(), getStream: vi.fn() },
}))
beforeEach(() => {
  vi.clearAllMocks()
  for (const method of [request.post, request.put, request.get])
    vi.mocked(method).mockResolvedValue({
      success: true,
      status: 200,
      result: { id: 'video', outcome: 'missing', current: null },
    })
})
it('keeps every member endpoint in the exact escaped fixed-revision scope and uses Mutation results', async () => {
  const root = '/prototype-hub/versions/v%2F/revisions/r%2F/videos',
    options = { signal: new AbortController().signal, silent: true }
  await api.query('v/', 'r/', options)
  expect(request.post).toHaveBeenLastCalledWith(
    `${root}/_query`,
    { pageIndex: 0, pageSize: 20 },
    options,
  )
  await api.get('v/', 'r/', 'id/', options)
  expect(request.get).toHaveBeenCalledWith(`${root}/id%2F`, undefined, options)
  const file = new File(['original bytes'], 'original.mp4')
  const result = await api.upload('v/', 'r/', file, 'Title', 'Description', 'same-key', options)
  expect(result).toEqual({ id: 'video', outcome: 'missing', current: null })
  const [url, body, config] = vi.mocked(request.post).mock.calls.at(-1)!
  expect(url).toBe(root)
  expect((body as FormData).get('file')).toBe(file)
  expect((body as FormData).get('rightsConfirmed')).toBe('true')
  expect(config).toMatchObject({
    ...options,
    headers: { 'Idempotency-Key': 'same-key' },
    timeout: 120000,
  })
  const draft = {
    title: 'Title',
    description: '',
    points: [{ id: 'p', timeMs: 1000, title: 'Note', notes: 'Plain text', pageId: 'parent' }],
  }
  await api.update('v/', 'r/', 'id/', draft, 4, 'update-key', options)
  expect(request.put).toHaveBeenCalledWith(
    `${root}/id%2F`,
    { ...draft, expectedVersion: 4, clientRequestId: 'update-key' },
    options,
  )
  await api.remove('v/', 'r/', 'id/', 4, 'delete-key', options)
  expect(request.post).toHaveBeenLastCalledWith(
    `${root}/id%2F/_delete`,
    { expectedVersion: 4, clientRequestId: 'delete-key' },
    options,
  )
  const caption = new File(['WEBVTT\n'], 'original.vtt')
  await api.caption('v/', 'r/', 'id/', caption, 'en-US', 'English', 4, 'caption-key', options)
  const captionCall = vi.mocked(request.post).mock.calls.at(-1)!
  expect(captionCall[0]).toBe(`${root}/id%2F/caption`)
  expect((captionCall[1] as FormData).get('file')).toBe(caption)
  expect((captionCall[1] as FormData).get('expectedVersion')).toBe('4')
  expect(captionCall[2]?.headers).toEqual({ 'Idempotency-Key': 'caption-key' })
  await api.removeCaption('v/', 'r/', 'id/', 4, 'remove-caption', options)
  expect(request.post).toHaveBeenLastCalledWith(
    `${root}/id%2F/caption/_delete`,
    { expectedVersion: 4, clientRequestId: 'remove-caption' },
    options,
  )
  await api.content('v/', 'r/', 'id/', true, options)
  expect(request.getStream).toHaveBeenLastCalledWith(`${root}/id%2F/caption/content`, undefined, {
    ...options,
    timeout: 120000,
  })
})
it('keeps navigable parents with children and rejects folders, duplicate IDs and non-HTML pages', () => {
  expect(
    videoPages([
      {
        name: 'Parent',
        pageId: 'parent',
        path: 'index.html',
        children: [{ name: 'Child', pageId: 'child', path: 'child.htm' }],
      },
      { name: 'Folder', pageId: 'folder', path: 'folder.html', folder: true },
      { name: 'Data', pageId: 'data', path: 'data.json' },
      { name: 'Dup1', pageId: 'duplicate', path: 'a.html' },
      { name: 'Dup2', pageId: 'duplicate', path: 'b.html' },
    ]).map((page) => page.pageId),
  ).toEqual(['parent', 'child'])
})
it('bounds files, plain text and points without inventing page identities', () => {
  expect(validVideoFile(new File(['x'], 'video.MP4'))).toBe(true)
  expect(validVideoFile(new File(['x'], 'video.mov'))).toBe(false)
  expect(validVideoFile(new File([], 'empty.mp4'))).toBe(false)
  expect(validVideoFile(new File(['WEBVTT'], 'track.vtt'), true)).toBe(true)
  const draft = {
    title: 'Video',
    description: '<script>ordinary text</script>',
    points: [{ id: 'p', timeMs: 999, title: 'Point', notes: 'Text', pageId: 'parent' }],
  }
  expect(validVideoDraft(draft, 1000, new Set(['parent']))).toBe(true)
  expect(validVideoDraft(draft, 999, new Set(['parent']))).toBe(false)
  expect(validVideoDraft(draft, 1000, new Set(['child']))).toBe(false)
  expect(validVideoDraft({ ...draft, title: '\0' }, 1000, new Set(['parent']))).toBe(false)
  expect(
    validVideoDraft(
      { ...draft, points: [...draft.points, ...draft.points] },
      1000,
      new Set(['parent']),
    ),
  ).toBe(false)
})
it('round-trips millisecond timestamps and orders equal-time points by exact ID', () => {
  for (const ms of [0, 123, 999, 62500, 86399999])
    expect(parseVideoTime(formatVideoTime(ms))).toBe(ms)
  expect(parseVideoTime('00:60:00')).toBeUndefined()
  expect(parseVideoTime('12')).toBeUndefined()
  expect(
    orderedPoints(['z', 'A', '_', '-'].map((id) => ({ id, timeMs: 1, title: id, notes: '' }))).map(
      (point) => point.id,
    ),
  ).toEqual(['-', 'A', '_', 'z'])
})
