import type { PrototypePage } from '../types'
import type { VideoDraft, VideoPoint } from '../types/video-notes'
import { flattenPages, stablePageId } from './preview-location'
export const videoLimit = 100 * 1048576
export const captionLimit = 1048576
export function videoPages(pages: PrototypePage[]) {
  return flattenPages(pages).filter(
    (page) =>
      !page.folder && !!page.path && /\.html?$/i.test(page.path) && !!stablePageId(page, pages),
  )
}
export function videoDraft(video?: VideoDraft): VideoDraft {
  return {
    title: video?.title || '',
    description: video?.description || '',
    points: (video?.points || []).map((point) => ({ ...point })),
  }
}
export function orderedPoints(points: VideoPoint[]) {
  return [...points].sort((a, b) => a.timeMs - b.timeMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
export function validVideoFile(file: File, caption = false) {
  return (
    file.size > 0 &&
    file.size <= (caption ? captionLimit : videoLimit) &&
    (caption ? /\.vtt$/i : /\.mp4$/i).test(file.name)
  )
}
export function validVideoDraft(draft: VideoDraft, durationMs: number, pageIds: Set<string>) {
  const text = (value: string, max: number, required = false) =>
    typeof value === 'string' &&
    value.length <= max &&
    !value.includes('\0') &&
    (!required || !!value.trim())
  return (
    text(draft.title, 120, true) &&
    text(draft.description, 4000) &&
    draft.points.length <= 100 &&
    new TextEncoder().encode(JSON.stringify(draft)).length <= 128 * 1024 &&
    new Set(draft.points.map((point) => point.id)).size === draft.points.length &&
    draft.points.every(
      (point) =>
        /^[A-Za-z0-9_-]{1,64}$/.test(point.id) &&
        Number.isSafeInteger(point.timeMs) &&
        point.timeMs >= 0 &&
        point.timeMs < durationMs &&
        text(point.title, 120, true) &&
        text(point.notes, 4000) &&
        (point.pageId === undefined || pageIds.has(point.pageId)),
    )
  )
}
export function formatVideoTime(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}
export function parseVideoTime(value: string): number | undefined {
  const match = /^(\d{1,2}):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(value.trim())
  return match
    ? (Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])) * 1000 +
        Number((match[4] || '').padEnd(3, '0'))
    : undefined
}
