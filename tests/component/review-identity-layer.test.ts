import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import ReviewIdentityDrawer from '@/modules/protohub-manager-ui/views/share/components/ReviewIdentityDrawer.vue'
import { useReviewIdentity } from '@/modules/protohub-manager-ui/views/share/hooks/useReviewIdentity'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
vi.mock('@/modules/protohub-manager-ui/api/review', () => ({
  reviewApi: {
    context: vi.fn(async () => ({
      revisionId: 'r1',
      enabled: true,
      csrfToken: 'csrf',
      mailAvailable: false,
      allowUnverified: true,
      session: null,
    })),
  },
}))
let wrapper: VueWrapper | undefined
beforeEach(() => {
  i18n.global.mergeLocaleMessage('zh', { proto: protoLocales.zh })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }))
})
afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})
it('places the whole identity drawer and its mask above a suspended study, preserving the ordinary default layer', async () => {
  const layer = ref<number | undefined>(1300)
  const study = document.createElement('div')
  study.style.zIndex = '1200'
  study.inert = true
  document.body.append(study)
  wrapper = mount(
    defineComponent({
      setup() {
        const state = useReviewIdentity(
          ref({
            token: 'share',
            revisionId: 'r1',
            accessKey: 'grant',
            revisionMode: 'fixed',
            projectName: 'P',
            versionName: 'V',
            passwordRequired: false,
            reviewEnabled: true,
          }),
          ref(true),
        )
        return () => h(ReviewIdentityDrawer, { open: true, state, zIndex: layer.value })
      },
    }),
    { attachTo: document.body, global: { plugins: [i18n] } },
  )
  await flushPromises()
  const drawer = document.querySelector<HTMLElement>('.ant-drawer')!
  expect(Number(window.getComputedStyle(drawer).zIndex)).toBeGreaterThan(Number(study.style.zIndex))
  expect(drawer.closest('[inert]')).toBeNull()
  expect(drawer.querySelector('.ant-drawer-mask')).not.toBeNull()
  layer.value = undefined
  await flushPromises()
  expect(drawer.style.zIndex).toBe('')
})
