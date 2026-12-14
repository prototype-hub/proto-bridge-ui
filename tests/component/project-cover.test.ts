import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { projectTestPinia } from '../fixtures/project-session'
import ProjectCover from '@/modules/protohub-manager-ui/views/project/components/ProjectCover.vue'
import { projectsApi } from '@/modules/protohub-manager-ui/api'
import { useSession } from '@/app/stores/session'
import { i18n } from '@/shared/i18n'

vi.mock('@/modules/protohub-manager-ui/api', () => ({ projectsApi: { coverImage: vi.fn() } }))
const wrappers: VueWrapper[] = []
beforeEach(() => {
  vi.mocked(projectsApi.coverImage)
    .mockReset()
    .mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:private-cover')
      static revokeObjectURL = vi.fn()
    },
  )
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
})
function render(value: string) {
  const pinia = projectTestPinia()
  const wrapper = mount(ProjectCover, {
    props: { value, name: 'Project' },
    global: { plugins: [i18n, pinia], stubs: { AModal: true } },
  })
  wrappers.push(wrapper)
  return { wrapper, session: useSession(pinia) }
}

it('loads a private cover through authenticated API and releases its blob after the actor changes', async () => {
  const { wrapper, session } = render('/prototype-hub/projects/p1/cover/c1')
  await flushPromises()
  expect(projectsApi.coverImage).toHaveBeenCalledWith('p1', 'c1', {
    signal: expect.any(AbortSignal),
    silent: true,
  })
  expect(wrapper.get('img').attributes('src')).toBe('blob:private-cover')
  session.user = undefined
  await flushPromises()
  expect(wrapper.find('img').exists()).toBe(false)
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private-cover')
})

it('keeps legacy external covers out of the authenticated API', async () => {
  const { wrapper } = render('https://images.example/cover.png')
  await flushPromises()
  expect(projectsApi.coverImage).not.toHaveBeenCalled()
  expect(wrapper.get('img').attributes('src')).toBe('https://images.example/cover.png')
  expect(wrapper.get('img').attributes('referrerpolicy')).toBe('no-referrer')
})

it('defers private requests until the current cover is near the viewport', async () => {
  const observers: { notify: (visible: boolean) => void; disconnect: ReturnType<typeof vi.fn> }[] =
    []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      disconnect = vi.fn()
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        observers.push({
          notify: (isIntersecting) => this.callback([{ isIntersecting }]),
          disconnect: this.disconnect,
        })
      }
    },
  )
  const { wrapper } = render('/prototype-hub/projects/p1/cover/c1')
  await flushPromises()
  expect(projectsApi.coverImage).not.toHaveBeenCalled()
  observers[0]!.notify(false)
  await wrapper.setProps({ value: '/prototype-hub/projects/p1/cover/c2' })
  expect(observers[0]!.disconnect).toHaveBeenCalled()
  observers[0]!.notify(true)
  await flushPromises()
  expect(projectsApi.coverImage).not.toHaveBeenCalled()
  observers[1]!.notify(true)
  observers[1]!.notify(true)
  await flushPromises()
  expect(projectsApi.coverImage).toHaveBeenCalledExactlyOnceWith('p1', 'c2', expect.anything())
  expect(observers[1]!.disconnect).toHaveBeenCalled()
  expect(wrapper.get('img').attributes('src')).toBe('blob:private-cover')
  await wrapper.setProps({ value: '/prototype-hub/projects/p1/cover/c3' })
  wrapper.unmount()
  expect(observers[2]!.disconnect).toHaveBeenCalled()
  observers[2]!.notify(true)
  await flushPromises()
  expect(projectsApi.coverImage).toHaveBeenCalledTimes(1)
})
