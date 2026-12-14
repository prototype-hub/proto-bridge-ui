import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { router } from '@/app/router'
import { useSession } from '@/app/stores/session'
import { sessionApi } from '@/modules/authentication-manager-ui'
import { token } from '@/shared/auth/token'
import { i18n } from '@/shared/i18n'

vi.mock('@/modules/authentication-manager-ui/views/role/index.vue', () => ({ default: {} }))
vi.mock('@/modules/authentication-manager-ui/views/account/index.vue', () => ({ default: {} }))

const project = { id: 'p', code: 'prototype-hub/Project', name: 'Projects', url: '/old' }
const role = { id: 'r', code: 'system/Role', name: 'Roles', url: '/roles' }

beforeEach(async () => {
  setActivePinia(createPinia())
  token.set('menu-route-test')
  vi.spyOn(sessionApi, 'user').mockResolvedValue({ id: 'u', name: 'User', username: 'user' })
  vi.spyOn(sessionApi, 'authorization').mockResolvedValue({ permissions: [] })
  vi.spyOn(sessionApi, 'menus').mockResolvedValue([project, role])
  await router.push({ path: '/403', force: true })
})
afterEach(() => {
  i18n.global.locale.value = 'zh'
  useSession().clear()
  vi.restoreAllMocks()
})

it('replaces changed menu paths, aliases and components and removes retired detail routes', async () => {
  const session = useSession()
  expect(router.resolve('/old').name).toBe('menu:p')
  expect(router.resolve('/protohub').name).toBe('menu:p')
  expect(router.resolve('/roles/Detail/1').name).toBe('menu:r:Detail/:id')
  vi.mocked(sessionApi.menus).mockResolvedValue([
    { ...project, url: '/new', i18nMessages: { name: { en: 'New projects' } } },
    { ...role, code: 'system/User' },
  ])
  await session.refreshMenus()
  expect(router.resolve('/old').name).toBe('not-found')
  expect(router.resolve('/new').name).toBe('menu:p')
  expect(router.resolve('/protohub').name).toBe('menu:p')
  expect(router.resolve('/roles').meta.menuComponentCode).toBe('system/User')
  expect(router.resolve('/roles/Detail/1').name).toBe('not-found')
  i18n.global.locale.value = 'en'
  await nextTick()
  expect(router.resolve('/protohub').meta.title).toBe('New projects')
  vi.mocked(sessionApi.menus).mockResolvedValue([{ ...role, code: 'system/User' }])
  await session.refreshMenus()
  expect(router.resolve('/protohub').name).toBe('not-found')
  expect(router.resolve('/new').name).toBe('not-found')
  session.clear()
  expect(router.resolve('/roles').name).toBe('not-found')
  expect(router.resolve('/prototype-hub/search').name).toBe('PrototypeHub-search')
  expect(router.resolve('/protohub/projects/p1').name).toBe('project-detail')
})

it('keeps the installed snapshot on a failed refresh', async () => {
  vi.mocked(sessionApi.menus).mockResolvedValue([])
  vi.mocked(sessionApi.authorization).mockRejectedValueOnce(new Error('offline'))
  await expect(useSession().refreshMenus()).rejects.toThrow('offline')
  expect(router.resolve('/old').name).toBe('menu:p')
  expect(router.resolve('/roles/Detail/1').name).toBe('menu:r:Detail/:id')
})

it('follows the active detail route when moved and leaves it when removed', async () => {
  await router.push('/roles/Detail/1?tab=users#members')
  vi.mocked(sessionApi.menus).mockResolvedValue([{ ...role, url: '/moved' }])
  await useSession().refreshMenus()
  await vi.waitFor(() =>
    expect(router.currentRoute.value.fullPath).toBe('/moved/Detail/1?tab=users#members'),
  )
  vi.mocked(sessionApi.menus).mockResolvedValue([])
  await useSession().refreshMenus()
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/account/center'))
})
