import { request } from '@/shared/api/client'
import type { PageResult, RequestOptions } from '@/shared/api/types'
import type { RevisionVideo, VideoDraft, VideoMutation } from '../types/video-notes'
const segment = encodeURIComponent
function root(version: string, revision: string) {
  return `/prototype-hub/versions/${segment(version)}/revisions/${segment(revision)}/videos`
}
export const videoNotesApi = {
  query: async (version: string, revision: string, options?: RequestOptions) =>
    (
      await request.post<PageResult<RevisionVideo>>(
        `${root(version, revision)}/_query`,
        { pageIndex: 0, pageSize: 20 },
        options,
      )
    ).result,
  get: async (version: string, revision: string, id: string, options?: RequestOptions) =>
    (
      await request.get<RevisionVideo>(
        `${root(version, revision)}/${segment(id)}`,
        undefined,
        options,
      )
    ).result,
  upload: async (
    version: string,
    revision: string,
    file: File,
    title: string,
    description: string,
    key: string,
    options?: RequestOptions,
  ) => {
    const data = new FormData()
    data.append('file', file)
    data.append('title', title)
    data.append('description', description)
    data.append('rightsConfirmed', 'true')
    return (
      await request.post<VideoMutation>(root(version, revision), data, {
        ...options,
        timeout: 120000,
        headers: { ...options?.headers, 'Idempotency-Key': key },
      })
    ).result
  },
  update: async (
    version: string,
    revision: string,
    id: string,
    draft: VideoDraft,
    expectedVersion: number,
    key: string,
    options?: RequestOptions,
  ) =>
    (
      await request.put<VideoMutation>(
        `${root(version, revision)}/${segment(id)}`,
        { ...draft, expectedVersion, clientRequestId: key },
        options,
      )
    ).result,
  remove: async (
    version: string,
    revision: string,
    id: string,
    expectedVersion: number,
    key: string,
    options?: RequestOptions,
  ) =>
    (
      await request.post<VideoMutation>(
        `${root(version, revision)}/${segment(id)}/_delete`,
        { expectedVersion, clientRequestId: key },
        options,
      )
    ).result,
  caption: async (
    version: string,
    revision: string,
    id: string,
    file: File,
    language: string,
    label: string,
    expectedVersion: number,
    key: string,
    options?: RequestOptions,
  ) => {
    const data = new FormData()
    data.append('file', file)
    data.append('language', language)
    data.append('label', label)
    data.append('expectedVersion', String(expectedVersion))
    return (
      await request.post<VideoMutation>(`${root(version, revision)}/${segment(id)}/caption`, data, {
        ...options,
        timeout: 120000,
        headers: { ...options?.headers, 'Idempotency-Key': key },
      })
    ).result
  },
  removeCaption: async (
    version: string,
    revision: string,
    id: string,
    expectedVersion: number,
    key: string,
    options?: RequestOptions,
  ) =>
    (
      await request.post<VideoMutation>(
        `${root(version, revision)}/${segment(id)}/caption/_delete`,
        { expectedVersion, clientRequestId: key },
        options,
      )
    ).result,
  content: (
    version: string,
    revision: string,
    id: string,
    caption = false,
    options?: RequestOptions,
  ) =>
    request.getStream(
      `${root(version, revision)}/${segment(id)}/${caption ? 'caption/content' : 'content'}`,
      undefined,
      { ...options, timeout: 120000 },
    ),
}
