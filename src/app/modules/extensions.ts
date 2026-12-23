import type { MenuEntryRegistry } from '@/shared/router/menu-entry'
import type { PageResult, RequestOptions } from '@/shared/api/types'
import type { Component } from 'vue'
import type { ReviewGrant } from '@/modules/protohub-manager-ui/api/review'
import type {
  Project,
  ProjectFolder,
  PrototypeListQuery,
  Version,
  PublicShare,
  Revision,
  ReviewContext,
  ReviewThread,
} from '@/modules/protohub-manager-ui/types'

/** Content modules receive authorized identities, never prototype runtime URLs. */
export interface MemberContentContext {
  project: Project
  revision: Revision
  actorId: string
}
export interface PublicContentContext {
  share: PublicShare & { accessKey: string }
}
export interface ProjectContentType {
  value: string
  labelKey: string
  memberViewer: Component
  publicViewer: Component
  versionEditor?: Component
  projectPanel?: Component
  directory?: {
    panel: Component
    fileAction: Component
    query: (
      projectId: string,
      folderId: string | undefined,
      query: PrototypeListQuery,
      options: RequestOptions,
    ) => Promise<{ folders: ProjectFolder[]; files: PageResult<Version> }>
  }
  createLabelKey?: string
  editLabelKey?: string
  importFile?: {
    accept: string
    hintKey: string
    selectKey?: string
    errorKey: string
    validate: (file: File) => boolean
  }
  supportsDownload?: boolean
  downloadByDefault?: boolean
}

/** Trusted shell scope for optional tools; never passed into the prototype iframe. */
export interface ReviewThreadToolContext {
  grant: ReviewGrant
  reviewContext: ReviewContext
  threadId: string
  accessMode?: ReviewThread['accessMode']
  disabled: boolean
}

/** Fixed revision and page scope passed to optional comparison tools. */
export interface ComparisonToolContext {
  projectId: string
  versionId: string
  leftRevisionId: string
  rightRevisionId: string
  leftPageId: string
  rightPageId: string
}

export interface ComparisonTool {
  key: string
  labelKey: string
  component: Component
}

/** Fixed shell identities for optional preview tools; runtime URLs never enter this contract. */
export interface WorkspaceToolPage {
  pageId: string
  name: string
}
export interface WorkspaceToolContext {
  revisionId: string
  pageId?: string
  pages: WorkspaceToolPage[]
  disabled: boolean
}
export interface PreviewToolContext extends WorkspaceToolContext {
  /** Member resources remain usable while the prototype runtime grant is unavailable. */
  navigationDisabled?: boolean
  actorId: string
  projectId: string
  versionId: string
  canEdit: boolean
}
export type PublicShareToolGrant = Pick<PublicShare, 'token' | 'revisionId' | 'accessKey'> & {
  accessKey: string
}
/** The public grant belongs only to trusted build-time tools, never the prototype document. */
export interface PublicShareToolContext extends WorkspaceToolContext {
  grant: PublicShareToolGrant
}
export type WorkspaceToolNavigate = (target: {
  revisionId: string
  pageId: string
}) => Promise<boolean>

/** A low-frequency workspace opens from the existing Page resources menu. */
export interface PreviewResourceTool {
  key: string
  labelKey: string
  component: Component
}

/** Local build-time modules use the existing menu and locale boundaries; no runtime code is fetched. */
export interface ApplicationExtension extends Partial<MenuEntryRegistry> {
  projectTypes?: ProjectContentType[]
  locales?: { zh: Record<string, unknown>; en: Record<string, unknown> }
  /** Optional tools receive the current project and version; the basic build has no tools. */
  versionTools?: Component[]
  comparisonTools?: ComparisonTool[]
  /** Optional sign-in tools share the password form's serialized task and navigation. */
  loginTools?: Component[]
  reviewThreadTools?: Component[]
  previewResourceTools?: PreviewResourceTool[]
  previewTools?: Component[]
  publicShareTools?: Component[]
}

/** Optional content menus reuse the host project list and its permission checks. */
export function projectMenuCode(type: string) {
  const name = type === 'ui_design' ? 'design' : type
  return 'prototype-hub/' + name.charAt(0).toUpperCase() + name.slice(1)
}

export function mergeExtensions(modules: Record<string, { default: ApplicationExtension }>) {
  const registry: MenuEntryRegistry = {
    componentMap: {},
    componentAliases: {},
    menuPathMap: {},
  }
  const locales: Required<ApplicationExtension>['locales'] = { zh: {}, en: {} }
  const versionTools: Component[] = []
  const comparisonTools: ComparisonTool[] = []
  const loginTools: Component[] = []
  const reviewThreadTools: Component[] = []
  const previewResourceTools: PreviewResourceTool[] = []
  const previewTools: Component[] = []
  const publicShareTools: Component[] = []
  const projectTypes: ProjectContentType[] = []
  for (const key of Object.keys(modules).sort()) {
    const extension = modules[key]!.default
    Object.assign(registry.componentMap, extension.componentMap)
    Object.assign(registry.componentAliases, extension.componentAliases)
    Object.assign(registry.menuPathMap, extension.menuPathMap)
    versionTools.push(...(extension.versionTools || []))
    comparisonTools.push(...(extension.comparisonTools || []))
    loginTools.push(...(extension.loginTools || []))
    reviewThreadTools.push(...(extension.reviewThreadTools || []))
    previewResourceTools.push(...(extension.previewResourceTools || []))
    previewTools.push(...(extension.previewTools || []))
    publicShareTools.push(...(extension.publicShareTools || []))
    for (const type of extension.projectTypes || []) {
      projectTypes.push(type)
      const code = projectMenuCode(type.value)
      const component = () => import('@/modules/protohub-manager-ui/views/project/index.vue')
      registry.componentMap[code] = component
      registry.menuPathMap['/' + code.toLowerCase()] = { code, component }
    }
    for (const language of ['zh', 'en'] as const)
      Object.assign(locales[language], extension.locales?.[language])
  }
  return {
    ...registry,
    locales,
    versionTools,
    comparisonTools,
    loginTools,
    reviewThreadTools,
    previewResourceTools,
    previewTools,
    publicShareTools,
    projectTypes,
  }
}

export const extensions = mergeExtensions(
  import.meta.glob<{ default: ApplicationExtension }>('/src/extensions/*/index.ts', {
    eager: true,
  }),
)

/** Missing historical type means prototype; an unavailable module never falls back to HTML. */
export function contentType(value?: string | null) {
  return extensions.projectTypes.find((entry) => entry.value === (value || 'prototype'))
}
