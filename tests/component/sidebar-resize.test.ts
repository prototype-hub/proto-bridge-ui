import { afterEach, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import SidebarResizeHandle from '@/shared/components/SidebarResizeHandle.vue'

const wrappers: VueWrapper[] = []
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
})
async function render() {
  const width = ref(208)
  const reserve = ref(320)
  const panel = document.createElement('aside')
  let panelWidth = 0
  let areaWidth = 1000
  let observe!: () => void
  const disconnect = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observe = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  Object.defineProperty(panel, 'offsetWidth', { get: () => panelWidth })
  const wrapper = mount(
    defineComponent(
      () => () =>
        h('div', [
          h(SidebarResizeHandle, {
            width: width.value,
            min: 168,
            max: 480,
            label: 'Resize sidebar',
            reserve: reserve.value,
            reservedPanel: panel,
            'onUpdate:width': (value: number) => {
              width.value = value
            },
          }),
          h('iframe'),
        ]),
    ),
    { attachTo: document.body },
  )
  wrappers.push(wrapper)
  Object.defineProperty(wrapper.element, 'clientWidth', { get: () => areaWidth })
  const separator = wrapper.get<HTMLElement>('[role=separator]')
  let captured = false
  Object.assign(separator.element, {
    setPointerCapture: vi.fn(() => {
      captured = true
    }),
    hasPointerCapture: () => captured,
    releasePointerCapture: vi.fn(() => {
      captured = false
    }),
  })
  observe()
  await nextTick()
  return {
    wrapper,
    separator,
    width,
    reserve,
    disconnect,
    async resize(area: number, reserved = panelWidth) {
      areaWidth = area
      panelWidth = reserved
      observe()
      await nextTick()
    },
  }
}
function pointer(target: EventTarget, type: string, x = 208, id = 1) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x })
  Object.defineProperty(event, 'pointerId', { value: id })
  target.dispatchEvent(event)
}
it('continues dragging across the iframe-covering overlay and clamps both limits', async () => {
  const { separator, width } = await render()
  pointer(separator.element, 'pointerdown')
  await nextTick()
  expect(separator.element.setPointerCapture).toHaveBeenCalledWith(1)
  const overlay = document.querySelector('.sidebar-resize-overlay')!
  expect(overlay).not.toBeNull()
  pointer(overlay, 'pointermove', 400, 2)
  expect(width.value).toBe(208)
  pointer(overlay, 'pointermove', 400)
  await nextTick()
  expect(width.value).toBe(400)
  expect(separator.attributes('aria-valuenow')).toBe('400')
  pointer(overlay, 'pointermove', 900)
  expect(width.value).toBe(480)
  pointer(overlay, 'pointermove', 0)
  expect(width.value).toBe(168)
  pointer(overlay, 'pointerup')
  await nextTick()
  expect(document.querySelector('.sidebar-resize-overlay')).toBeNull()
  expect(separator.element.releasePointerCapture).toHaveBeenCalledWith(1)
})
it('supports the keyboard and recomputes limits for the actual container and visible right panel', async () => {
  const { separator, width, reserve, resize } = await render()
  await separator.trigger('keydown', { key: 'ArrowRight' })
  expect(width.value).toBe(224)
  await separator.trigger('keydown', { key: 'ArrowLeft' })
  expect(width.value).toBe(208)
  await separator.trigger('keydown', { key: 'End' })
  expect(width.value).toBe(480)
  await resize(850, 260)
  expect(width.value).toBe(270)
  expect(separator.attributes('aria-valuemax')).toBe('270')
  await separator.trigger('keydown', { key: 'Home' })
  expect(width.value).toBe(168)
  await resize(850, 0)
  await separator.trigger('keydown', { key: 'End' })
  expect(width.value).toBe(480)
  reserve.value = 600
  await nextTick()
  await nextTick()
  expect(width.value).toBe(250)
})
it.each(['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'unmount'])(
  'cleans up the drag after %s',
  async (reason) => {
    const { wrapper, separator, width, disconnect } = await render()
    pointer(separator.element, 'pointerdown')
    await nextTick()
    if (reason === 'unmount') wrapper.unmount()
    else if (reason === 'blur') window.dispatchEvent(new Event('blur'))
    else pointer(reason === 'lostpointercapture' ? separator.element : window, reason)
    await nextTick()
    expect(document.querySelector('.sidebar-resize-overlay')).toBeNull()
    pointer(window, 'pointermove', 450)
    expect(width.value).toBe(208)
    if (reason === 'unmount') expect(disconnect).toHaveBeenCalledOnce()
  },
)
it('ends an active drag when the responsive layout hides the handle', async () => {
  const { separator, width } = await render()
  pointer(separator.element, 'pointerdown')
  await nextTick()
  separator.element.style.display = 'none'
  window.dispatchEvent(new Event('resize'))
  await nextTick()
  expect(document.querySelector('.sidebar-resize-overlay')).toBeNull()
  pointer(window, 'pointermove', 400)
  expect(width.value).toBe(208)
})
