import { computed, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { PrototypePage, WorkspaceContext, WorkspacePane } from '../types'
import {
  previewIdentity,
  resolvePreviewPage,
  stablePageId,
  flattenPages,
  selectablePage,
  reviewThreadTarget,
} from '../utils/preview-location'
import { copyText } from '@/shared/utils/feedback'
import { t } from '@/shared/i18n'
import { searchTool } from '../utils/search'
import { demoQuery, demoTarget } from '../utils/demo-script'
import { runtimePageUrl } from '../utils/urls'

/** Keep page navigation in the app route; runtime grants and credentials never enter copied links. */
export function useWorkspaceLocation(context: Ref<WorkspaceContext>, pane?: WorkspacePane) {
  const route = useRoute()
  const router = useRouter()
  const currentPage = ref('')
  const selectedPage = ref<PrototypePage>()
  const error = ref('')
  let legacySelection: PrototypePage | undefined
  const revisionKey = pane ? `${pane}RevisionId` : 'revisionId'
  const pageKey = pane ? `${pane}PageId` : 'pageId'
  watch(
    context,
    () => {
      legacySelection = undefined
    },
    { flush: 'sync' },
  )
  const pageId = computed(
    () => selectedPage.value && stablePageId(selectedPage.value, context.value.pages),
  )
  const canCopy = computed(() => !!context.value.revisionId && !!pageId.value && !error.value)

  function query(id?: string) {
    if (pane) {
      // Copy only comparison identities. Runtime grants and unrelated URL parameters stay out.
      const result: Record<string, string> = {}
      for (const key of ['leftRevisionId', 'rightRevisionId', 'leftPageId', 'rightPageId']) {
        const value = previewIdentity(route.query[key])
        if (value) result[key] = value
      }
      result[revisionKey] = context.value.revisionId!
      if (id) result[pageKey] = id
      else delete result[pageKey]
      return result
    }
    const demo = demoTarget(route.query)
    return {
      revisionId: context.value.revisionId,
      ...(id ? { pageId: id } : {}),
      ...(demo && demo.revisionId === context.value.revisionId ? demoQuery(demo) : {}),
    }
  }
  watch(
    [context, () => route.path, () => route.query[pageKey], () => route.query[revisionKey]],
    () => {
      error.value = ''
      selectedPage.value = undefined
      currentPage.value = ''
      if (context.value.locationPath && context.value.locationPath !== route.path) {
        error.value = t('proto.invalidPageTarget')
        return
      }
      if (!pane && demoTarget(route.query) === null) {
        error.value = t('proto.demoInvalidTarget')
        return
      }
      const requestedRevision = previewIdentity(route.query[revisionKey])
      if (
        requestedRevision === null ||
        (requestedRevision !== undefined && requestedRevision !== context.value.revisionId)
      ) {
        error.value = t('proto.invalidPageTarget')
        return
      }
      const target = resolvePreviewPage(
        context.value.pages,
        context.value.runtimeBaseUrl,
        route.query[pageKey],
      )
      if (target.invalid) {
        error.value = t('proto.invalidPageTarget')
        return
      }
      if (route.query[pageKey] !== undefined) legacySelection = undefined
      const page = legacySelection || target.page
      selectedPage.value = page
      currentPage.value = page?.path || context.value.entryFile
      const id = page && stablePageId(page, context.value.pages)
      if (
        !pane &&
        reviewThreadTarget(route.query) !== null &&
        context.value.revisionId &&
        (route.query.revisionId !== context.value.revisionId || (id && route.query.pageId !== id))
      ) {
        // Replace only the legacy entry; user page selections below create useful Back/Forward entries.
        const thread = reviewThreadTarget(route.query)
        const material =
          searchTool(route.query) === 'materials' && typeof route.query.materialId === 'string'
            ? { tool: 'materials', materialId: route.query.materialId }
            : {}
        void router.replace({
          path: route.path,
          query: { ...query(id), ...(thread ? { threadId: thread.threadId } : {}), ...material },
        })
      }
    },
    { immediate: true },
  )
  function select(path: string, id?: string, source?: PrototypePage) {
    const candidates = flattenPages(context.value.pages).filter(
      (item) =>
        item.path === path &&
        (id === undefined ? !item.pageId : item.pageId === id) &&
        selectablePage(item, context.value.runtimeBaseUrl),
    )
    // Preserve an exact tree selection; a bare legacy path is usable only when unambiguous.
    const page = source
      ? candidates.find((item) => item === source)
      : candidates.length === 1
        ? candidates[0]
        : undefined
    if (!page) {
      selectedPage.value = undefined
      currentPage.value = ''
      error.value = t('proto.invalidPageTarget')
      return
    }
    const stableId = stablePageId(page, context.value.pages)
    if (pane && !stableId) {
      // Comparison URLs cannot preserve a legacy path without a genuine revision-scoped page ID.
      selectedPage.value = page
      currentPage.value = ''
      error.value = t('proto.compareLegacyPage')
      return
    }
    if (id !== undefined && stableId !== id) {
      selectedPage.value = undefined
      currentPage.value = ''
      error.value = t('proto.invalidPageTarget')
      return
    }
    if (stableId && context.value.revisionId) {
      return router.push({ path: route.path, query: query(stableId) })
    } else {
      // Legacy manifest pages remain usable, but cannot advertise a stable page link.
      legacySelection = page
      selectedPage.value = page
      currentPage.value = path
      error.value = ''
      if (route.query[pageKey] !== undefined)
        return router.replace({ path: route.path, query: query() })
    }
  }
  async function observe(resourcePath: string) {
    const original = context.value
    const root = new URL(original.runtimeBaseUrl.replace(/\/$/, '') + '/', window.location.origin)
    const matches = flattenPages(original.pages).filter(
      (page) =>
        selectablePage(page, original.runtimeBaseUrl) &&
        new URL(runtimePageUrl(original.runtimeBaseUrl, page.path!)).pathname.slice(
          root.pathname.length,
        ) === resourcePath,
    )
    const page = matches.find((page) => page === selectedPage.value) || matches[0]
    if (!page) return false
    if (page !== selectedPage.value) await select(page.path!, page.pageId ?? undefined, page)
    return context.value === original && selectedPage.value === page && !error.value
  }
  async function copyCurrentPage() {
    if (!canCopy.value) return false
    const href = router.resolve({ path: route.path, query: query(pageId.value) }).href
    return copyText(new URL(href, new URL(window.location.pathname, window.location.origin)).href)
  }
  return { currentPage, selectedPage, pageId, error, canCopy, select, observe, copyCurrentPage }
}
