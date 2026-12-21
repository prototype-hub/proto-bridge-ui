import type { ServerMenu } from '@/shared/auth/types'
import { extensions, projectMenuCode } from './extensions'

export interface InstalledProjectType {
  value: string
  labelKey: string
  available: boolean
}

/** Historical projects without a type retain their HTML prototype tools. */
export function isPrototypeProjectType(value?: string | null) {
  return (value || 'prototype') === 'prototype'
}

/** Creation exposes only types supported by both this build and the current server. */
export function availableProjectTypes(installed: InstalledProjectType[]) {
  const registered = new Map([
    ['prototype', 'proto.projectTypePrototype'],
    ...extensions.projectTypes.map((type) => [type.value, type.labelKey] as const),
  ])
  return installed
    .filter((type) => type.available && registered.has(type.value))
    .map((type) => ({ value: type.value, labelKey: registered.get(type.value)! }))
}

/** Stored menu rows can outlive a module. Hide stale content entries without changing grants. */
export async function installedProjectMenus(
  menus: ServerMenu[],
  loadTypes: () => Promise<InstalledProjectType[]>,
) {
  const codes = new Set(extensions.projectTypes.map((type) => projectMenuCode(type.value)))
  const hasEntry = (items: ServerMenu[]): boolean =>
    items.some((menu) => codes.has(menu.code) || (menu.children && hasEntry(menu.children)))
  if (!codes.size || !hasEntry(menus)) return menus
  const active = await loadTypes().catch(() => [])
  for (const type of active) if (type.available) codes.delete(projectMenuCode(type.value))
  if (!codes.size) return menus
  function filter(items: ServerMenu[]): ServerMenu[] {
    return items
      .filter((menu) => !codes.has(menu.code))
      .map((menu) => (menu.children ? { ...menu, children: filter(menu.children) } : menu))
  }
  return filter(menus)
}
