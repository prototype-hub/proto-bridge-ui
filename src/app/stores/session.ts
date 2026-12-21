import { installedProjectMenus } from '@/app/modules/project-types'
import { projectsApi } from '@/modules/protohub-manager-ui/api/project'
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { token } from '@/shared/auth/token'
import { ApiError } from '@/shared/api/errors'
import { request, resetUnauthorized } from '@/shared/api/client'
import { permissionSet, hasPermission } from '@/shared/auth/permissions'
import { sessionApi } from '@/modules/authentication-manager-ui'
import type { User, ServerMenu, ResourcePermission } from '@/shared/auth/types'
import { t } from '@/shared/i18n'
export const useSession = defineStore('session', () => {
  const user = shallowRef<User>()
  const menus = shallowRef<ServerMenu[]>([])
  const permissions = shallowRef(new Set<string>())
  const initialized = ref(false)
  const menusReady = ref(false)
  let generation = 0
  let sessionFlight: Promise<void> | undefined
  let menuFlight: Promise<void> | undefined
  let refreshFlight: Promise<void> | undefined
  const routeCleanups = new Set<() => void>()
  let resources: ResourcePermission[] = []
  function clear() {
    generation++
    token.clear()
    request.cancelAll()
    routeCleanups.forEach((remove) => remove())
    routeCleanups.clear()
    user.value = undefined
    menus.value = []
    permissions.value = new Set()
    resources = []
    initialized.value = false
    menusReady.value = false
    sessionFlight = undefined
    menuFlight = undefined
    refreshFlight = undefined
  }
  function registerRoutes(remove: () => void) {
    routeCleanups.add(remove)
  }
  async function loadMenus() {
    return installedProjectMenus(await sessionApi.menus(), () =>
      projectsApi.types({ silent: true }),
    )
  }
  async function initialize(withMenus = true) {
    const epoch = generation
    if (!initialized.value) {
      sessionFlight ||= (async () => {
        const [profile, auth] = await Promise.all([sessionApi.user(), sessionApi.authorization()])
        if (epoch !== generation) throw new ApiError(t('common.sessionExpired'), 401)
        if (profile.status === 0 || profile.status === -1 || profile.status === 'disabled') {
          clear()
          throw new ApiError(t('common.accountDisabled'), 401)
        }
        user.value = profile
        resources = auth.permissions || []
        permissions.value = permissionSet([], resources)
        initialized.value = true
      })().finally(() => {
        if (epoch === generation) sessionFlight = undefined
      })
      await sessionFlight
    }
    if (withMenus && !menusReady.value) {
      menuFlight ||= loadMenus()
        .then((result) => {
          if (epoch !== generation) throw new ApiError(t('common.sessionExpired'), 401)
          menus.value = result
          permissions.value = permissionSet(result, resources)
          menusReady.value = true
        })
        .finally(() => {
          if (epoch === generation) menuFlight = undefined
        })
      await menuFlight
    }
  }
  /** Every sign-in method uses the same generation check before publishing a credential. */
  async function authenticate(
    loadToken: () => Promise<{ token: string }>,
    options: { rememberMe?: boolean } = {},
  ) {
    clear()
    const epoch = generation
    const expectedToken = token.get()
    const result = await loadToken()
    // A local logout, newer sign-in or replacement shared credential invalidates this response.
    if (epoch !== generation || token.get() !== expectedToken)
      throw new ApiError(t('common.sessionExpired'), 401)
    token.set(result.token, options.rememberMe)
    resetUnauthorized()
  }
  function login(
    input: Parameters<typeof sessionApi.login>[0],
    options: { rememberMe?: boolean } = {},
  ) {
    return authenticate(() => sessionApi.login(input), options)
  }
  async function refreshMenus() {
    const epoch = generation
    const previous = refreshFlight
    const flight = (async () => {
      // Each save needs a snapshot requested after it, even when an older refresh is pending.
      if (previous) await previous.catch(() => {})
      if (epoch !== generation) throw new ApiError(t('common.sessionExpired'), 401)
      await initialize(false)
      if (menuFlight) await menuFlight
      if (epoch !== generation) throw new ApiError(t('common.sessionExpired'), 401)
      menusReady.value = false
      // Menu edits can change resource grants; publish both server snapshots together.
      menuFlight = Promise.all([sessionApi.authorization(), loadMenus()])
        .then(([auth, result]) => {
          if (epoch !== generation) throw new ApiError(t('common.sessionExpired'), 401)
          resources = auth.permissions || []
          menus.value = result
          permissions.value = permissionSet(result, resources)
          menusReady.value = true
        })
        .finally(() => {
          if (epoch === generation) menuFlight = undefined
        })
      await menuFlight
    })()
    refreshFlight = flight
    try {
      await flight
    } finally {
      if (refreshFlight === flight) refreshFlight = undefined
    }
  }
  async function logout() {
    try {
      await sessionApi.logout()
    } finally {
      clear()
    }
  }
  const can = (value: string | string[]) => hasPermission(permissions.value, value)
  return {
    user,
    menus,
    permissions,
    initialized,
    menusReady,
    initialize,
    refreshMenus,
    login,
    authenticate,
    logout,
    clear,
    can,
    registerRoutes,
  }
})
