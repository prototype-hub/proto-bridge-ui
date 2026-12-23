import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { useSession } from '@/app/stores/session'
import { token } from '@/shared/auth/token'
import { adaptMenus } from './menu-adapter'
import { defaultPage } from './navigation'
import { i18n } from '@/shared/i18n'
import { watch } from 'vue'
import { protectedRoutes, independentRoutes } from '@/modules/protohub-manager-ui'
import { publicAuthRoutes, accountRoutes } from '@/modules/authentication-manager-ui'
if (window.location.hash.startsWith('#/')) {
  window.history.replaceState(
    null,
    '',
    import.meta.env.BASE_URL.replace(/\/$/, '') + window.location.hash.slice(1),
  )
}
export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    ...independentRoutes,
    ...publicAuthRoutes,
    { path: '/403', component: () => import('../views/ErrorView.vue') },
    { path: '/404', component: () => import('../views/ErrorView.vue'), meta: { public: true } },
    {
      path: '/',
      name: 'admin',
      component: () => import('../layouts/AdminLayout.vue'),
      children: [...protectedRoutes, ...accountRoutes],
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('../views/ErrorView.vue'),
    },
  ],
})
let watchingMenus = false
function watchMenuRoutes(session: ReturnType<typeof useSession>) {
  const installed = new Map<string, { route: RouteRecordRaw; remove: () => void }>()
  const stop = watch(
    [() => session.menus, i18n.global.locale],
    ([menus, locale]) => {
      const { routes, links } = adaptMenus(menus, locale)
      const current = router.currentRoute.value
      const next = new Map(routes.map((route) => [route.name, route]))
      let rematch = false
      for (const [name, entry] of installed) {
        const route = next.get(name)
        if (
          route &&
          route.path === entry.route.path &&
          route.component === entry.route.component &&
          JSON.stringify(route.alias) === JSON.stringify(entry.route.alias)
        ) {
          Object.assign(entry.route.meta!, route.meta)
          continue
        }
        if (current.name === name) rematch = true
        entry.remove()
        installed.delete(name)
      }
      for (const route of routes) {
        if (typeof route.name !== 'string' || router.hasRoute(route.name)) continue
        installed.set(route.name, { route, remove: router.addRoute('admin', route) })
      }
      if (rematch) {
        void router.replace(
          current.name && installed.has(String(current.name))
            ? {
                name: current.name,
                params: current.params,
                query: current.query,
                hash: current.hash,
              }
            : defaultPage(links),
        )
      }
    },
    { immediate: true },
  )
  watchingMenus = true
  session.registerRoutes(() => {
    stop()
    for (const entry of installed.values()) entry.remove()
    watchingMenus = false
  })
  return installed.size > 0
}
router.beforeEach(async (to) => {
  if (to.meta.public) return true
  if (!token.get()) return { path: '/login', query: { redirect: to.fullPath } }
  const session = useSession()
  try {
    const neededMenus = !to.meta.standalone
    await session.initialize(neededMenus)
    if (neededMenus) {
      if (!watchingMenus && watchMenuRoutes(session)) return to.fullPath
      if (to.path === '/')
        return defaultPage(adaptMenus(session.menus, i18n.global.locale.value).links)
    }
    const permission = to.meta.permission
    if ((typeof permission === 'string' || Array.isArray(permission)) && !session.can(permission))
      return '/403'
    return true
  } catch {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
})
