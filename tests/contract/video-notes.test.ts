import { beforeEach, expect, it } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { videoNotesResponse, resetVideoNotes } from '../fixtures/video-notes'
import type { Revision } from '@/modules/protohub-manager-ui/types'
import type { RevisionVideo, VideoMutation } from '@/modules/protohub-manager-ui/types/video-notes'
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
const root = '/prototype-hub/versions/v1/revisions/r1/videos'
const revisions = new Map([
  ['r1', revision],
  ['r2', { ...revision, id: 'r2' }],
])
const pages = new Map([
  [
    'r1',
    [
      {
        name: 'Parent',
        pageId: 'parent',
        path: 'index.html',
        children: [{ name: 'Child', pageId: 'child', path: 'child.html' }],
      },
    ],
  ],
])
function call(
  action: string,
  method: string,
  data: Record<string, unknown> = {},
  file?: { name: string; content: string },
  readonly = false,
  key = '',
) {
  const headers = {
    'content-type': 'multipart/form-data; boundary=fixture-boundary',
    'idempotency-key': key,
  }
  const bytes = file
    ? Buffer.from(
        [
          ...Object.entries(data).map(
            ([name, value]) =>
              `--fixture-boundary\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
          ),
          `--fixture-boundary\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n${file.content}\r\n--fixture-boundary--\r\n`,
        ].join(''),
      )
    : Buffer.alloc(0)
  let status = 0,
    result: unknown,
    code: string | undefined
  videoNotesResponse(
    { headers } as unknown as IncomingMessage,
    {} as ServerResponse,
    `${root}${action}`,
    method,
    data,
    bytes,
    revisions,
    (id) => pages.get(id) || [],
    readonly,
    1,
    (_res, actualStatus, value, _message, actualCode) => {
      status = actualStatus
      result = value
      code = actualCode
    },
  )
  return { status, result, code }
}
beforeEach(resetVideoNotes)
it('uses the uniform current/missing mutation wire, preserves source scope, and replay never resurrects', () => {
  const fields = { title: 'Video', description: 'Plain text', rightsConfirmed: 'true' },
    file = { name: 'demo.mp4', content: 'controlled UI contract bytes' }
  const created = call('', 'POST', fields, file, false, 'upload-key')
  expect(created.status).toBe(200)
  const first = created.result as VideoMutation,
    row = first.current!
  expect(Object.keys(first).sort()).toEqual(['current', 'id', 'outcome'])
  expect(row).toMatchObject({
    projectId: 'p1',
    versionId: 'v1',
    revisionId: 'r1',
    durationMs: 4000,
    fileName: 'demo.mp4',
  })
  expect(row).not.toHaveProperty('storagePath')
  const changed = call(`/${row.id}`, 'PUT', {
    title: 'Edited',
    description: '',
    points: [{ id: 'point', title: 'Parent page', notes: 'Notes', timeMs: 1, pageId: 'parent' }],
    expectedVersion: 0,
    clientRequestId: 'edit-key',
  })
  expect((changed.result as VideoMutation).current?.points[0]?.pageId).toBe('parent')
  expect(
    call(`/${row.id}`, 'PUT', {
      title: 'Stale',
      description: '',
      points: [],
      expectedVersion: 0,
      clientRequestId: 'stale-key',
    }).status,
  ).toBe(409)
  const replay = call('', 'POST', fields, file, false, 'upload-key').result as VideoMutation
  expect(replay.current?.title).toBe('Edited')
  expect(
    call(`/${row.id}/_delete`, 'POST', { expectedVersion: 1, clientRequestId: 'delete-key' })
      .result,
  ).toEqual({ id: row.id, outcome: 'missing', current: null })
  expect(call('', 'POST', fields, file, false, 'upload-key').result).toEqual({
    id: row.id,
    outcome: 'missing',
    current: null,
  })
  expect(
    call('', 'POST', { ...fields, title: 'Different' }, file, false, 'upload-key').status,
  ).toBe(409)
})
it('supports read-only query while blocking every maintenance path and foreign revision IDs', () => {
  const created = call(
    '',
    'POST',
    { title: 'Video', rightsConfirmed: 'true' },
    { name: 'demo.mp4', content: 'bytes' },
    false,
    'upload-key',
  ).result as VideoMutation
  expect(call('/_query', 'POST', {}, undefined, true).status).toBe(200)
  for (const [action, method] of [
    [`/${created.id}`, 'PUT'],
    [`/${created.id}/_delete`, 'POST'],
    [`/${created.id}/caption`, 'POST'],
    [`/${created.id}/caption/_delete`, 'POST'],
  ] as const)
    expect(call(action, method, {}, undefined, true).status).toBe(403)
  const queried = call('/_query', 'POST').result as { data: RevisionVideo[] }
  expect(queried.data).toHaveLength(1)
  const res = {} as ServerResponse
  let status = 0
  videoNotesResponse(
    { headers: {} } as IncomingMessage,
    res,
    root.replace('/r1/', '/r2/') + `/${created.id}`,
    'GET',
    {},
    Buffer.alloc(0),
    revisions,
    (id) => pages.get(id) || [],
    false,
    1,
    (_response, value) => {
      status = value
    },
  )
  expect(status).toBe(404)
})
