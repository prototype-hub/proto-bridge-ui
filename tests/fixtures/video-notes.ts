import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { PrototypePage, Revision } from '../../src/modules/protohub-manager-ui/types'
import type {
  RevisionVideo,
  VideoDraft,
  VideoMutation,
} from '../../src/modules/protohub-manager-ui/types/video-notes'
import {
  orderedPoints,
  validVideoDraft,
  videoPages,
} from '../../src/modules/protohub-manager-ui/utils/video-notes'
// This fixture verifies UI contracts only. Container validation and decoding use the real service.
const rows = new Map<string, RevisionVideo>(),
  files = new Map<string, Buffer>(),
  captions = new Map<string, Buffer>()
const receipts = new Map<string, { fingerprint: string; id: string }>()
let sequence = 0
export function resetVideoNotes() {
  rows.clear()
  files.clear()
  captions.clear()
  receipts.clear()
  sequence = 0
}
export function videoNotesResponse(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  method: string,
  data: Record<string, unknown>,
  bytes: Buffer,
  revisions: Map<string, Revision>,
  pages: (revisionId: string) => PrototypePage[],
  readonly: boolean,
  now: number,
  send: (
    res: ServerResponse,
    status: number,
    result: unknown,
    message?: string,
    code?: string,
  ) => void,
) {
  const match = /^\/prototype-hub\/versions\/([^/]+)\/revisions\/([^/]+)\/videos(?:\/(.*))?$/.exec(
    path,
  )
  if (!match) return false
  const versionId = decodeURIComponent(match[1]!),
    revisionId = decodeURIComponent(match[2]!),
    action = match[3] || '',
    revision = revisions.get(revisionId)
  if (!revision || revision.versionId !== versionId) {
    send(res, 404, null, 'Revision unavailable')
    return true
  }
  const scope = [...rows.values()].filter(
    (row) => row.versionId === versionId && row.revisionId === revisionId,
  )
  if (readonly && method !== 'GET' && action !== '_query') {
    send(res, 403, null, 'Access denied')
    return true
  }
  if (action === '_query' && method === 'POST') {
    send(res, 200, { data: scope, total: scope.length, pageIndex: 0, pageSize: 20 })
    return true
  }
  const [encodedId, suffix, operation] = action.split('/'),
    id = decodeURIComponent(encodedId || ''),
    row = scope.find((value) => value.id === id)
  if (method === 'GET') {
    if (!row) send(res, 404, null, 'Video unavailable')
    else if (!suffix) send(res, 200, row)
    else if (suffix === 'content' || (suffix === 'caption' && operation === 'content')) {
      const caption = suffix === 'caption',
        content = caption ? captions.get(id) : files.get(id)
      if (!content) send(res, 404, null, 'File unavailable')
      else {
        res.writeHead(200, {
          'content-type': caption ? 'text/vtt' : 'video/mp4',
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(caption ? row.caption!.fileName : row.fileName)}`,
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
        })
        res.end(content)
      }
    } else send(res, 404, null, 'Unavailable')
    return true
  }
  let upload: { fileName: string; content: Buffer } | undefined
  if ((!action || suffix === 'caption') && method === 'POST' && !operation) {
    const boundary = String(req.headers['content-type'])
      .match(/boundary=(?:"([^"]+)"|([^;]+))/)
      ?.slice(1)
      .find(Boolean)
    const fields: Record<string, unknown> = {}
    for (const part of bytes.toString('latin1').split(`--${boundary}`).slice(1, -1)) {
      const split = part.indexOf('\r\n\r\n'),
        header = part.slice(0, split),
        key = header.match(/\bname="([^"]+)"/)?.[1],
        content = Buffer.from(part.slice(split + 4, -2), 'latin1')
      if (key === 'file')
        upload = {
          fileName: Buffer.from(header.match(/filename="([^"]+)"/)?.[1] || '', 'latin1').toString(),
          content,
        }
      else if (key) fields[key] = content.toString()
    }
    data = fields
  }
  const key = String(req.headers['idempotency-key'] || data.clientRequestId || ''),
    receiptKey = `${path}:${method}:${key}`
  const fingerprint = JSON.stringify([
      data,
      upload?.fileName,
      upload && createHash('sha256').update(upload.content).digest('hex'),
    ]),
    prior = receipts.get(receiptKey)
  function result(recordId: string): VideoMutation {
    const current = rows.get(recordId) || null
    return { id: recordId, outcome: current ? 'current' : 'missing', current }
  }
  if (!key) {
    send(res, 400, null, 'Request key required')
    return true
  }
  if (prior) {
    send(
      res,
      prior.fingerprint === fingerprint ? 200 : 409,
      prior.fingerprint === fingerprint ? result(prior.id) : null,
      'Receipt replay',
    )
    return true
  }
  if (action && !row) {
    send(res, 404, null, 'Video unavailable')
    return true
  }
  if (row && Number(data.expectedVersion) !== row.configVersion) {
    send(res, 409, null, 'Video changed', 'PROTOTYPE_HUB_VIDEO_CONFLICT')
    return true
  }
  const title = String(data.title || ''),
    description = String(data.description || '')
  let savedId = id
  if (!action && upload) {
    if (
      data.rightsConfirmed !== 'true' ||
      !/\.mp4$/i.test(upload.fileName) ||
      !upload.content.length ||
      upload.content.length > 100 * 1048576 ||
      scope.length >= 10 ||
      !validVideoDraft({ title, description, points: [] }, 4000, new Set())
    ) {
      send(res, 400, null, 'Invalid video')
      return true
    }
    savedId = `video-${++sequence}`
    rows.set(savedId, {
      id: savedId,
      projectId: revision.projectId,
      versionId,
      revisionId,
      title,
      description,
      fileName: upload.fileName,
      fileSize: upload.content.length,
      sha256: createHash('sha256').update(upload.content).digest('hex'),
      durationMs: 4000,
      points: [],
      configVersion: 0,
      createdAt: now,
      updatedAt: now,
    })
    files.set(savedId, upload.content)
  } else if (row && method === 'PUT' && !suffix) {
    const draft = { title, description, points: data.points } as VideoDraft
    if (
      !Array.isArray(draft.points) ||
      !validVideoDraft(
        draft,
        row.durationMs,
        new Set(videoPages(pages(revisionId)).map((page) => page.pageId!)),
      )
    ) {
      send(res, 400, null, 'Invalid notes')
      return true
    }
    rows.set(id, {
      ...row,
      ...draft,
      points: orderedPoints(draft.points),
      configVersion: row.configVersion + 1,
      updatedAt: now,
    })
  } else if (row && method === 'POST' && suffix === '_delete') {
    rows.delete(id)
    files.delete(id)
    captions.delete(id)
  } else if (row && method === 'POST' && suffix === 'caption' && operation === '_delete') {
    rows.set(id, { ...row, caption: null, configVersion: row.configVersion + 1, updatedAt: now })
    captions.delete(id)
  } else if (row && method === 'POST' && suffix === 'caption' && upload) {
    const language = String(data.language || ''),
      label = String(data.label || '')
    if (
      !/\.vtt$/i.test(upload.fileName) ||
      upload.content.length > 1048576 ||
      !upload.content.toString().startsWith('WEBVTT') ||
      !label ||
      !language
    ) {
      send(res, 400, null, 'Invalid subtitles')
      return true
    }
    rows.set(id, {
      ...row,
      caption: {
        fileName: upload.fileName,
        fileSize: upload.content.length,
        sha256: createHash('sha256').update(upload.content).digest('hex'),
        language,
        label,
      },
      configVersion: row.configVersion + 1,
      updatedAt: now,
    })
    captions.set(id, upload.content)
  } else {
    send(res, 400, null, 'Invalid operation')
    return true
  }
  receipts.set(receiptKey, { fingerprint, id: savedId })
  send(res, 200, result(savedId))
  return true
}
