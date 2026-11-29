import { Modal } from 'ant-design-vue'
import { useRoute, useRouter } from 'vue-router'
import { t } from '@/shared/i18n'
import type { WorkspaceContext } from '@/modules/protohub-manager-ui/types'
import {
  flattenPages,
  stablePageId,
  selectablePage,
  resolvePreviewPage,
} from '@/modules/protohub-manager-ui/utils/preview-location'
import type { WorkspaceToolNavigate, WorkspaceToolPage } from './extensions'

/** Offer only genuine, unambiguous navigable manifest identities to optional tools. */
export function workspaceToolPages(context: WorkspaceContext): WorkspaceToolPage[] {
  return flattenPages(context.pages).flatMap((page) => {
    const pageId = stablePageId(page, context.pages)
    return pageId && selectablePage(page, context.runtimeBaseUrl)
      ? [{ pageId, name: page.name }]
      : []
  })
}
export interface WorkspaceNavigationScope {
  key: string
  context: WorkspaceContext
  pageId?: string
  blocked: boolean
  guarded: boolean
}

/** Recheck the fixed actor/grant after confirmation and after navigation; stale tools cannot move a new scope. */
export function guardWorkspaceToolNavigation(
  read: () => WorkspaceNavigationScope | undefined,
  confirm: () => Promise<boolean>,
  commit: WorkspaceToolNavigate,
): WorkspaceToolNavigate {
  return async (target) => {
    const fixed = read()
    if (
      !fixed ||
      fixed.blocked ||
      target.revisionId !== fixed.context.revisionId ||
      !workspaceToolPages(fixed.context).some((page) => page.pageId === target.pageId) ||
      resolvePreviewPage(fixed.context.pages, fixed.context.runtimeBaseUrl, target.pageId).invalid
    )
      return false
    const current = () => {
      const value = read()
      return value && value.key === fixed.key && value.context === fixed.context && !value.blocked
        ? value
        : undefined
    }
    if (fixed.pageId === target.pageId) return !!current()
    if (fixed.guarded && !(await confirm())) return false
    if (!current() || !(await commit(target))) return false
    return current()?.pageId === target.pageId
  }
}

/** Optional tools enter the same router and draft guards as ordinary shell navigation. */
export function useWorkspaceToolNavigation(read: () => WorkspaceNavigationScope | undefined) {
  const route = useRoute(),
    router = useRouter()
  return guardWorkspaceToolNavigation(
    read,
    () =>
      new Promise<boolean>((resolve) => {
        Modal.confirm({
          title: t('proto.overviewLeaveTitle'),
          content: t('proto.overviewLeaveHint'),
          okText: t('proto.overviewLeaveConfirm'),
          cancelText: t('common.cancel'),
          onOk: () => resolve(true),
          onCancel: () => resolve(false),
        })
      }),
    async (target) => {
      const path = route.path
      if (
        await router.push({
          path,
          query: { revisionId: target.revisionId, pageId: target.pageId },
          hash: '',
        })
      )
        return false
      return (
        route.path === path &&
        route.query.revisionId === target.revisionId &&
        route.query.pageId === target.pageId
      )
    },
  )
}
