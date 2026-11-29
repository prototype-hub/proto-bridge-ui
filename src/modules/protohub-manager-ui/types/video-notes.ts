export interface VideoPoint {
  id: string
  timeMs: number
  title: string
  notes: string
  pageId?: string
}
export interface VideoCaption {
  fileName: string
  fileSize: number
  sha256: string
  language: string
  label: string
}
export interface RevisionVideo {
  id: string
  projectId: string
  versionId: string
  revisionId: string
  title: string
  description: string
  fileName: string
  fileSize: number
  sha256: string
  durationMs: number
  points: VideoPoint[]
  caption?: VideoCaption | null
  configVersion: number
  createdAt: number
  updatedAt: number
}
export interface VideoDraft {
  title: string
  description: string
  points: VideoPoint[]
}
export interface VideoMutation {
  id: string
  outcome: 'current' | 'missing'
  current: RevisionVideo | null
}
