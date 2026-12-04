import { ref, computed, watch, onMounted, onScopeDispose, type Ref } from 'vue'
import type {
  WorkspaceContext,
  InspectElement,
  WorkspacePane,
  ReviewAnchor,
  ReviewElementTarget,
} from '@/modules/protohub-manager-ui/types'
import { runtimePageUrl } from '@/modules/protohub-manager-ui/utils/urls'
import { useWorkspaceLocation } from './useWorkspaceLocation'
import { isFrameSource, isInspectElement } from '@/modules/protohub-manager-ui/utils/inspect'
import { secureId } from '@/shared/utils/secure-id'
import { isAnchorEvent, isReviewAnchor, type AnchorStatus } from '../utils/review-anchor'
import { t } from '@/shared/i18n'
import { useInspectTools } from './useInspectTools'
import { useReviewElements } from './useReviewElements'

export function useWorkspace(
  context: Ref<WorkspaceContext>,
  pane?: WorkspacePane,
  compact = false,
) {
  const mode = ref<'preview' | 'inspect'>('preview')
  const navVisible = ref(true)
  const isNarrow = ref(false)
  const inspectorOpen = ref(false)
  const frame = ref<HTMLIFrameElement>()
  const location = useWorkspaceLocation(context, pane)
  const currentPage = location.currentPage
  const url = ref('')
  const frameKey = ref(0)
  let observedUrl: string | undefined,
    locationChannel = '',
    documentGeneration = 0
  const loading = ref(true)
  const error = ref('')
  const element = ref<InspectElement | null>(null)
  const reviewElements = useReviewElements(context, currentPage, frame, mode, loading)
  const inspectTools = useInspectTools(
    context,
    currentPage,
    frame,
    mode,
    loading,
    isNarrow,
    inspectorOpen,
  )
  const anchorStatus = ref<AnchorStatus | 'capturing' | 'locating'>(),
    anchorCapture = ref<{ anchor?: ReviewAnchor }>()
  let anchorChannel = secureId(),
    anchorGeneration = 0,
    anchorTimer: ReturnType<typeof setTimeout> | undefined
  function anchorCommand(
    action: 'ready' | 'capture' | 'locate' | 'clear',
    geometry?: ReviewAnchor | ReviewAnchor['shape'],
  ) {
    clearTimeout(anchorTimer)
    const previous = anchorStatus.value
    if (action === 'capture' || action === 'locate') {
      mode.value = 'preview'
      sendMode()
    }
    anchorStatus.value =
      action === 'capture' ? 'capturing' : action === 'locate' ? 'locating' : undefined
    try {
      const base = new URL(
          context.value.runtimeBaseUrl.replace(/\/$/, '') + '/',
          window.location.origin,
        ),
        page = new URL(runtimePageUrl(context.value.runtimeBaseUrl, currentPage.value))
      if (!frame.value?.contentWindow || loading.value || !page.pathname.startsWith(base.pathname))
        throw new Error('Unavailable document')
      const generation = ++anchorGeneration
      frame.value.contentWindow.postMessage(
        {
          type: 'PROTOTYPE_REVIEW_ANCHOR_COMMAND',
          channel: anchorChannel,
          generation,
          action,
          resourcePath: page.pathname.slice(base.pathname.length),
          prefixLength: base.pathname.length,
          ...(typeof geometry === 'string'
            ? { shape: geometry }
            : geometry
              ? { anchor: geometry }
              : {}),
        },
        '*',
      )
      if (action !== 'clear')
        anchorTimer = setTimeout(() => {
          if (generation !== anchorGeneration) return
          if (action === 'capture') anchorCommand('clear')
          anchorStatus.value = action === 'ready' ? undefined : 'unavailable'
          if (action === 'capture') anchorCapture.value = {}
        }, 3000)
    } catch {
      anchorStatus.value = 'unavailable'
      if (action === 'capture' || previous === 'capturing') anchorCapture.value = {}
    }
  }
  function captureAnchor(shape: ReviewAnchor['shape']) {
    reviewElements.clear()
    anchorCommand('capture', shape)
  }
  function locateAnchor(anchor: ReviewAnchor) {
    clearAnchor()
    if (!isReviewAnchor(anchor)) {
      anchorStatus.value = 'unavailable'
      return
    }
    anchorCommand('locate', anchor)
  }
  function clearGeometry() {
    if (!frame.value?.contentWindow || loading.value) {
      anchorStatus.value = undefined
      return
    }
    anchorCommand('clear')
  }
  function clearAnchor() {
    reviewElements.clear()
    clearGeometry()
  }
  function captureElement() {
    clearGeometry()
    mode.value = 'preview'
    sendMode()
    reviewElements.captureElement()
  }
  function locateElement(target: ReviewElementTarget) {
    clearGeometry()
    mode.value = 'preview'
    sendMode()
    reviewElements.locateElement(target)
  }
  function clearElement() {
    reviewElements.clear()
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const media = window.matchMedia('(max-width: 760px)')
  const resize = () => {
    isNarrow.value = compact || media.matches
    navVisible.value = !isNarrow.value
  }
  const toggleTitle = computed(() => t(navVisible.value ? 'proto.hidePages' : 'proto.showPages'))
  function resetDocumentTools() {
    reviewElements.reset()
    inspectTools.reset()
    clearTimeout(anchorTimer)
    anchorGeneration++
    anchorStatus.value = undefined
    element.value = null
  }
  function load() {
    resetDocumentTools()
    clearTimeout(timer)
    locationChannel = ''
    error.value = ''
    loading.value = true
    if (location.error.value) {
      observedUrl = undefined
      documentGeneration++
      url.value = ''
      loading.value = false
      error.value = location.error.value
      return
    }
    try {
      const target = runtimePageUrl(context.value.runtimeBaseUrl, currentPage.value)
      if (target === observedUrl) {
        loading.value = false
        initializeDocumentTools()
        return
      }
      // Natural navigation leaves the iframe's src attribute unchanged; returning there needs a new frame.
      if (url.value === target && observedUrl) frameKey.value++
      documentGeneration++
      observedUrl = undefined
      url.value = target
      timer = setTimeout(() => {
        loading.value = false
        error.value = t('proto.runtimeError')
      }, 30000)
    } catch {
      url.value = ''
      loading.value = false
      error.value = t('proto.runtimeError')
    }
  }
  // Sandboxed prototype documents have opaque origins; send only this credential-free mode flag.
  function sendMode() {
    frame.value?.contentWindow?.postMessage(
      { type: 'AXURE_INSPECT_MODE', enabled: mode.value === 'inspect' },
      '*',
    )
  }
  function initializeDocumentTools() {
    sendMode()
    inspectTools.documentLoaded()
    anchorChannel = secureId()
    anchorGeneration = 0
    anchorCommand('ready')
    reviewElements.documentLoaded()
  }
  function loaded() {
    clearTimeout(timer)
    resetDocumentTools()
    loading.value = false
    documentGeneration++
    locationChannel = secureId()
    const root = new URL(
      context.value.runtimeBaseUrl.replace(/\/$/, '') + '/',
      window.location.origin,
    )
    frame.value?.contentWindow?.postMessage(
      {
        type: 'PROTOTYPE_PAGE_LOCATION_COMMAND',
        channel: locationChannel,
        prefixLength: root.pathname.length,
      },
      '*',
    )
    initializeDocumentTools()
  }
  function failed() {
    locationChannel = ''
    observedUrl = undefined
    documentGeneration++
    reviewElements.reset()
    inspectTools.reset()
    clearTimeout(timer)
    loading.value = false
    error.value = t('proto.runtimeError')
  }
  // Opaque origin alone is not identity: accept messages only from this prototype frame tree.
  function receive(event: MessageEvent<unknown>) {
    const value = event.data
    if (
      event.origin === 'null' &&
      !!frame.value?.contentWindow &&
      event.source === frame.value.contentWindow &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === 3 &&
      'type' in value &&
      value.type === 'PROTOTYPE_PAGE_LOCATION_EVENT' &&
      'channel' in value &&
      !!locationChannel &&
      value.channel === locationChannel &&
      'resourcePath' in value &&
      typeof value.resourcePath === 'string' &&
      value.resourcePath.length > 0 &&
      value.resourcePath.length <= 4096
    ) {
      const generation = documentGeneration
      locationChannel = ''
      clearTimeout(timer)
      observedUrl =
        new URL(context.value.runtimeBaseUrl.replace(/\/$/, '') + '/', window.location.origin)
          .href + value.resourcePath
      void location.observe(value.resourcePath).then((accepted) => {
        if (generation === documentGeneration && !accepted) load()
      })
      return
    }
    reviewElements.receive(event)
    inspectTools.receive(event)
    // Geometry is root-only; recursive inspect messages retain their separate established policy.
    if (
      mode.value === 'preview' &&
      event.origin === 'null' &&
      event.source === frame.value?.contentWindow &&
      isAnchorEvent(event.data) &&
      event.data.channel === anchorChannel &&
      event.data.generation === anchorGeneration
    ) {
      const current = anchorStatus.value,
        result = event.data
      if (['captured', 'capturing'].includes(result.status) && current !== 'capturing') return
      if (result.status === 'located' && current !== 'locating') return
      clearTimeout(anchorTimer)
      anchorStatus.value = result.status
      if (
        current === 'capturing' &&
        ['captured', 'cancelled', 'unavailable'].includes(result.status)
      )
        anchorCapture.value = { anchor: result.anchor }
      return
    }
    if (
      event.origin !== 'null' ||
      !isFrameSource(frame.value?.contentWindow || null, event.source) ||
      mode.value !== 'inspect'
    )
      return
    const data = event.data
    if (typeof data !== 'object' || data === null) return
    if ('type' in data && data.type === 'AXURE_INSPECT_CLEAR') element.value = null
    if (
      'type' in data &&
      data.type === 'AXURE_INSPECT_ELEMENT' &&
      'payload' in data &&
      isInspectElement(data.payload)
    ) {
      element.value = data.payload
      if (isNarrow.value) inspectorOpen.value = true
    }
  }
  watch([currentPage, () => context.value.runtimeBaseUrl, location.error], load, {
    immediate: true,
  })
  // Reauthorization can replace a same-URL context; invalidate tools without inventing an iframe load.
  watch(context, () => {
    locationChannel = ''
    documentGeneration++
    reviewElements.clear()
    inspectTools.reset()
    if (mode.value === 'inspect' && !loading.value) inspectTools.ready()
  })
  watch(mode, () => {
    inspectTools.reset()
    if (mode.value === 'inspect') {
      reviewElements.cancelCapture()
      clearGeometry()
    }
    element.value = null
    inspectorOpen.value = false
    sendMode()
    if (mode.value === 'inspect' && !loading.value) inspectTools.ready()
  })
  onMounted(() => {
    resize()
    media.addEventListener('change', resize)
    window.addEventListener('message', receive)
  })
  onScopeDispose(() => {
    clearTimeout(anchorTimer)
    clearTimeout(timer)
    media.removeEventListener('change', resize)
    window.removeEventListener('message', receive)
  })
  return {
    ...location,
    anchorStatus,
    anchorCapture,
    elementStatus: reviewElements.status,
    elementCapture: reviewElements.capture,
    captureElement,
    locateElement,
    clearElement,
    captureAnchor,
    locateAnchor,
    clearAnchor,
    mode,
    navVisible,
    isNarrow,
    inspectorOpen,
    frame,
    frameKey,
    currentPage,
    url,
    loading,
    error,
    element,
    inspectTools,
    toggleTitle,
    load,
    loaded,
    failed,
  }
}
