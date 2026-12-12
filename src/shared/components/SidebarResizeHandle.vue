<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    width: number
    min: number
    max: number
    label: string
    reserve?: number
    reservedPanel?: HTMLElement
  }>(),
  { reserve: 320, reservedPanel: undefined },
)
const emit = defineEmits<{ 'update:width': [width: number] }>()
const handle = ref<HTMLElement>()
const available = ref(props.max)
const maximum = computed(() => Math.max(props.min, Math.min(props.max, available.value)))
const width = computed(() => Math.max(props.min, Math.min(maximum.value, props.width)))
const dragging = ref(false)
let drag: { id: number; x: number; width: number; target: HTMLElement } | undefined
let observer: ResizeObserver | undefined

function update(value: number) {
  emit('update:width', Math.max(props.min, Math.min(maximum.value, value)))
}
function stop(event?: PointerEvent) {
  if (event && drag?.id !== event.pointerId) return
  const previous = drag
  drag = undefined
  dragging.value = false
  window.removeEventListener('pointermove', move)
  window.removeEventListener('pointerup', stop)
  window.removeEventListener('pointercancel', stop)
  window.removeEventListener('blur', blur)
  if (previous?.target.hasPointerCapture?.(previous.id))
    previous.target.releasePointerCapture(previous.id)
}
function blur() {
  stop()
}
function move(event: PointerEvent) {
  if (drag?.id === event.pointerId) update(drag.width + event.clientX - drag.x)
}
function start(event: PointerEvent) {
  if (event.button !== 0 || event.isPrimary === false) return
  event.preventDefault()
  stop()
  const target = event.currentTarget as HTMLElement
  target.focus({ preventScroll: true })
  drag = { id: event.pointerId, x: event.clientX, width: width.value, target }
  dragging.value = true
  target.setPointerCapture?.(event.pointerId)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
  window.addEventListener('blur', blur)
}
function keyboard(event: KeyboardEvent) {
  const value =
    event.key === 'ArrowLeft'
      ? width.value - 16
      : event.key === 'ArrowRight'
        ? width.value + 16
        : event.key === 'Home'
          ? props.min
          : event.key === 'End'
            ? maximum.value
            : undefined
  if (value === undefined) return
  event.preventDefault()
  update(value)
}
function measure() {
  const element = handle.value
  const area = element?.parentElement
  if (!element || !area?.clientWidth) return
  if (getComputedStyle(element).display === 'none') {
    stop()
    return
  }
  available.value = area.clientWidth - props.reserve - (props.reservedPanel?.offsetWidth || 0)
  if (width.value !== props.width) update(width.value)
}
watch(
  () => [props.reserve, props.reservedPanel],
  () => nextTick(measure),
)
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    if (handle.value?.parentElement) observer.observe(handle.value.parentElement)
  }
  window.addEventListener('resize', measure)
  measure()
})
onScopeDispose(() => {
  stop()
  observer?.disconnect()
  window.removeEventListener('resize', measure)
})
</script>
<template>
  <div
    ref="handle"
    class="sidebar-resize-handle"
    :class="{ 'is-dragging': dragging }"
    :style="{ left: `${width}px` }"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="label"
    :title="label"
    :aria-valuemin="min"
    :aria-valuemax="maximum"
    :aria-valuenow="width"
    @pointerdown.stop="start"
    @lostpointercapture="stop"
    @keydown.stop="keyboard"
  />
  <teleport to="body">
    <div v-if="dragging" class="sidebar-resize-overlay" aria-hidden="true" />
  </teleport>
</template>
<style scoped>
.sidebar-resize-handle {
  position: absolute;
  z-index: 3;
  top: 0;
  bottom: 0;
  width: 8px;
  transform: translateX(-50%);
  cursor: col-resize;
  touch-action: none;
  user-select: none;
}
.sidebar-resize-handle::after {
  position: absolute;
  top: calc(50% - 20px);
  left: 3px;
  width: 2px;
  height: 40px;
  border-radius: 1px;
  background: var(--color-muted);
  content: '';
}
.sidebar-resize-handle:hover::after,
.sidebar-resize-handle:focus-visible::after,
.sidebar-resize-handle.is-dragging::after {
  top: 0;
  bottom: 0;
  height: auto;
  background: var(--color-primary);
}
.sidebar-resize-handle:focus-visible {
  outline-offset: -2px;
}
.sidebar-resize-overlay {
  position: fixed;
  z-index: 1100;
  inset: 0;
  cursor: col-resize;
  user-select: none;
}
</style>
