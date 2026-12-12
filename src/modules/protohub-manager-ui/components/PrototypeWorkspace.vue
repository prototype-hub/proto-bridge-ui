<script setup lang="ts">
import { toRef, watch, ref, nextTick, computed, type PropType } from 'vue'
import {
  Button as AButton,
  RadioGroup as ARadioGroup,
  RadioButton as ARadioButton,
  Spin as ASpin,
  Alert as AAlert,
  Drawer as ADrawer,
} from 'ant-design-vue'
import { MenuFoldOutlined, MenuUnfoldOutlined, LinkOutlined } from '@ant-design/icons-vue'
import { useI18n } from 'vue-i18n'
import { useWorkspace } from '@/modules/protohub-manager-ui/hooks/useWorkspace'
import type {
  WorkspaceContext,
  PrototypePage,
  WorkspacePane,
  ReviewPage,
  ReviewAnchor,
  InspectToolTab,
  ReviewElementTarget,
} from '../types'
import PageTree from './PageTree.vue'
import InspectorPanel from './InspectorPanel.vue'
import SidebarResizeHandle from '@/shared/components/SidebarResizeHandle.vue'
const props = defineProps({
  context: { type: Object as PropType<WorkspaceContext>, required: true },
  pane: { type: String as PropType<WorkspacePane>, default: undefined },
  compact: { type: Boolean, default: false },
  anchorEpoch: { type: Number, default: 0 },
})
const emit = defineEmits<{
  runtimeReady: []
  pageChange: [page: ReviewPage | undefined]
  anchorCapture: [anchor?: ReviewAnchor]
  elementCapture: [target?: ReviewElementTarget]
}>()
const { t } = useI18n()
const navWidth = ref(208)
const {
  mode,
  anchorStatus,
  anchorCapture,
  elementStatus,
  elementCapture,
  captureElement,
  locateElement,
  clearElement,
  captureAnchor,
  locateAnchor,
  clearAnchor,
  navVisible,
  isNarrow,
  inspectorOpen,
  frame,
  frameKey,
  currentPage,
  selectedPage,
  pageId,
  canCopy,
  copyCurrentPage,
  select: selectPage,
  url,
  loading,
  error,
  element,
  inspectTools,
  toggleTitle,
  load,
  loaded,
  failed,
} = useWorkspace(toRef(props, 'context'), props.pane, props.compact)
// Retrying the same grant URL must replace the failed document, not only reset its loading state.
function retry() {
  frameKey.value++
  load()
}
const desktopInspector = ref<InstanceType<typeof InspectorPanel>>()
const narrowInspector = ref<InstanceType<typeof InspectorPanel>>()
function selectToolTab(tab: InspectToolTab) {
  inspectTools.state.tab = tab
  if (inspectTools.state.picking) inspectTools.ready()
}
function inspectorTransition(open: boolean) {
  inspectTools.drawerChanged(open)
  if (open) nextTick(() => narrowInspector.value?.focusSelection())
}
watch(
  () => inspectTools.state.pickCompletion,
  async () => {
    await nextTick()
    if (!isNarrow.value) desktopInspector.value?.focusSelection()
  },
)
defineExpose({
  captureAnchor,
  locateAnchor,
  clearAnchor,
  captureElement,
  locateElement,
  clearElement,
})
watch(anchorCapture, (result) => {
  if (result) emit('anchorCapture', result.anchor)
})
watch(elementCapture, (result) => {
  if (result) emit('elementCapture', result.target)
})
const activeElementStatus = computed(() =>
  elementStatus.value &&
  ['capturing', 'locating', 'located', 'unavailable'].includes(elementStatus.value)
    ? elementStatus.value
    : undefined,
)
// A browser load also fires on HTTP errors. Only the existing validated root handshake confirms a prototype.
watch(anchorStatus, (status) => {
  if (status === 'ready' && !loading.value && !error.value) emit('runtimeReady')
})
watch(() => props.anchorEpoch, clearAnchor)
// Emit only validated manifest identity; the opaque iframe cannot define a discussion target.
watch(
  [() => props.context.revisionId, pageId, selectedPage],
  () => {
    const page = selectedPage.value
    emit(
      'pageChange',
      props.context.revisionId && pageId.value && page?.path
        ? {
            revisionId: props.context.revisionId,
            pageId: pageId.value,
            name: page.name,
            path: page.path,
          }
        : undefined,
    )
  },
  { immediate: true },
)
function cancelCapture() {
  clearAnchor()
  emit('anchorCapture')
}
function cancelElementCapture() {
  clearElement()
  emit('elementCapture')
}
function select(path: string, id?: string, page?: PrototypePage) {
  selectPage(path, id, page)
  if (isNarrow.value) navVisible.value = false
}
</script>
<template>
  <div class="workspace">
    <header class="workspace-header">
      <div class="workspace-context">
        <div class="workspace-name">
          <a-button
            :aria-label="toggleTitle"
            :title="toggleTitle"
            @click="navVisible = !navVisible"
          >
            <menu-fold-outlined v-if="navVisible" /><menu-unfold-outlined v-else />
          </a-button>
          <strong :title="context.title">{{ context.title }}</strong>
          <span class="muted" :title="context.versionName">{{ context.versionName }}</span>
        </div>
        <div class="workspace-current" aria-live="polite">
          <span :title="selectedPage?.path || currentPage"
            >{{ t('proto.currentPage') }}: {{ selectedPage?.name || currentPage }}</span
          >
          <span v-if="selectedPage?.path" class="muted current-path" :title="selectedPage.path">{{
            selectedPage.path
          }}</span>
        </div>
      </div>
      <div class="workspace-controls">
        <a-radio-group
          v-model:value="mode"
          button-style="solid"
          :aria-label="t('proto.workspaceMode')"
        >
          <a-radio-button value="preview">{{ t('proto.preview') }}</a-radio-button>
          <a-radio-button value="inspect">{{ t('proto.inspect') }}</a-radio-button>
        </a-radio-group>
        <a-button v-if="isNarrow && mode === 'inspect'" @click="inspectorOpen = true">{{
          t('proto.inspectWorkspace')
        }}</a-button>
        <a-button
          type="text"
          :disabled="!canCopy"
          :aria-label="t('proto.copyPageLink')"
          :title="canCopy ? t('proto.copyPageLink') : t('proto.noStablePageLink')"
          @click="copyCurrentPage"
          ><link-outlined /><span class="workspace-copy-label">{{
            t('proto.copyPageLink')
          }}</span></a-button
        >
      </div>
      <div class="workspace-actions"><slot name="actions" /></div>
    </header>
    <div
      class="workspace-body"
      :style="{ '--workspace-nav-width': `${navWidth}px` }"
      :class="{
        'has-nav': navVisible && !isNarrow,
        'has-inspector': mode === 'inspect' && !isNarrow,
      }"
    >
      <nav v-show="navVisible && !isNarrow" class="workspace-nav">
        <h2>{{ t('proto.pages') }}</h2>
        <page-tree
          v-if="!isNarrow"
          :pages="context.pages"
          :selected="currentPage"
          :selected-id="pageId"
          @select="select"
        />
      </nav>
      <sidebar-resize-handle
        v-if="navVisible && !isNarrow"
        v-model:width="navWidth"
        :min="168"
        :max="480"
        :reserve="mode === 'inspect' ? 580 : 320"
        :label="t('common.resizeSidebar')"
      />
      <main class="frame-stage">
        <div
          v-if="activeElementStatus || (anchorStatus && anchorStatus !== 'ready')"
          class="anchor-tools"
          role="status"
        >
          <a-alert
            v-if="activeElementStatus"
            :type="activeElementStatus === 'unavailable' ? 'warning' : 'info'"
            :message="
              t(
                activeElementStatus === 'unavailable'
                  ? 'proto.elementUnavailable'
                  : activeElementStatus === 'capturing'
                    ? 'proto.elementDrawingHint'
                    : 'proto.elementSnapshotHint',
              )
            "
            show-icon
          />
          <a-alert
            v-else
            show-icon
            :type="anchorStatus === 'unavailable' ? 'warning' : 'info'"
            :message="
              t(
                anchorStatus === 'unavailable'
                  ? 'proto.anchorUnavailable'
                  : anchorStatus === 'capturing'
                    ? 'proto.anchorDrawingHint'
                    : 'proto.anchorSnapshotHint',
              )
            "
          />
          <a-button v-if="activeElementStatus === 'capturing'" @click="cancelElementCapture">{{
            t('common.cancel')
          }}</a-button>
          <a-button v-else-if="anchorStatus === 'capturing'" @click="cancelCapture">{{
            t('common.cancel')
          }}</a-button>
          <a-button v-else @click="clearAnchor">{{ t('proto.anchorHide') }}</a-button>
        </div>
        <a-alert v-if="error" :message="error" type="error"
          ><template #action
            ><a-button @click="retry">{{ t('common.retry') }}</a-button></template
          ></a-alert
        ><a-spin v-if="loading" class="frame-spinner" /><iframe
          v-if="url"
          ref="frame"
          :key="`${url}:${frameKey}`"
          :src="url"
          sandbox="allow-scripts allow-forms"
          referrerpolicy="no-referrer"
          :title="context.title"
          @load="loaded"
          @error="failed"
        />
      </main>
      <inspector-panel
        v-if="mode === 'inspect' && !isNarrow"
        ref="desktopInspector"
        :element="element"
        :tools="inspectTools.state"
        @tab="selectToolTab"
        @pick="inspectTools.pick"
        @summary="inspectTools.summary"
        @clear="inspectTools.clear"
        @reconnect="inspectTools.ready"
      />
    </div>
    <a-drawer
      :open="isNarrow && navVisible"
      :title="t('proto.pages')"
      placement="left"
      :width="280"
      @close="navVisible = false"
      ><section role="dialog" :aria-label="t('proto.pages')" aria-modal="true">
        <page-tree
          :pages="context.pages"
          :selected="currentPage"
          :selected-id="pageId"
          @select="select"
        /></section></a-drawer
    ><a-drawer
      :open="isNarrow && inspectorOpen && mode === 'inspect'"
      :title="t('proto.inspectWorkspace')"
      :width="'90vw'"
      @after-open-change="inspectorTransition"
      @close="inspectorOpen = false"
      ><inspector-panel
        ref="narrowInspector"
        :element="element"
        :tools="inspectTools.state"
        @tab="selectToolTab"
        @pick="inspectTools.pick"
        @summary="inspectTools.summary"
        @clear="inspectTools.clear"
        @reconnect="inspectTools.ready"
    /></a-drawer>
  </div>
</template>
<style scoped>
.workspace {
  display: grid;
  min-width: 0;
  container-type: inline-size;
  container-name: prototype-workspace;
  height: 100dvh;
  grid-template-rows: auto minmax(0, 1fr);
}
.workspace-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-2) var(--space-3);
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}
.workspace-context {
  position: relative;
  min-width: 0;
  padding-inline-start: 46px;
}
.workspace-name > :deep(.ant-btn) {
  position: absolute;
  inset-inline-start: 0;
  top: 50%;
  transform: translateY(-50%);
}
.workspace-name,
.workspace-controls,
.workspace-actions {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--space-2);
}
.workspace-name strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.workspace-name > .muted {
  flex: none;
  max-width: 30%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.workspace-name :deep(.ant-btn),
.workspace-controls {
  flex: none;
}
.workspace-current {
  display: flex;
  min-width: 0;
  gap: var(--space-2);
  color: var(--color-muted);
  font-size: var(--text-small);
}
.workspace-current span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.workspace-current .current-path {
  flex: 1;
}
.workspace-actions {
  justify-content: flex-end;
}
.workspace-actions:empty {
  display: none;
}
.workspace-body {
  position: relative;
  display: grid;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr);
}
.workspace-body.has-nav {
  grid-template-columns: var(--workspace-nav-width) minmax(0, 1fr);
}
.workspace-body.has-inspector {
  grid-template-columns: minmax(0, 1fr) var(--layout-inspector);
}
.workspace-body.has-nav.has-inspector {
  grid-template-columns: var(--workspace-nav-width) minmax(0, 1fr) var(--layout-inspector);
}
.workspace-nav {
  min-width: 0;
  overflow: auto;
  padding: var(--space-3);
  background: var(--color-surface);
  border-right: 1px solid var(--color-border);
}
.workspace-nav h2 {
  font-size: var(--text-body);
}
.frame-stage {
  position: relative;
  min-width: 0;
  min-height: 0;
  padding: var(--space-3);
}
.frame-stage iframe {
  width: 100%;
  height: 100%;
  border: 0;
  background: var(--color-surface);
}
.anchor-tools {
  position: absolute;
  inset-inline: var(--space-2);
  bottom: var(--space-2);
  z-index: 2;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}
.anchor-tools :deep(.ant-alert) {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.anchor-tools :deep(.ant-btn) {
  height: auto;
  white-space: normal;
}
.frame-spinner {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: var(--layer-overlay);
}
@container prototype-workspace (max-width: 1440px) {
  .workspace-copy-label {
    display: none;
  }
}
@container prototype-workspace (max-width: 1100px) {
  .workspace-header {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-2);
  }
  .workspace-actions {
    grid-column: 1 / -1;
  }
  .workspace-current .current-path {
    display: none;
  }
}
@container prototype-workspace (max-width: 760px) {
  .workspace-header {
    padding: var(--space-2);
  }
  .workspace-context {
    grid-column: 1 / -1;
  }
  .workspace-controls {
    grid-column: 1 / -1;
    justify-content: space-between;
  }
  .workspace-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .workspace-actions :deep(.ant-btn) {
    width: 100%;
    height: auto;
    min-height: 44px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .workspace-actions:empty {
    display: none;
  }
  .workspace-name strong {
    flex: 1;
  }
  .frame-stage {
    padding: var(--space-1);
  }
}
</style>
