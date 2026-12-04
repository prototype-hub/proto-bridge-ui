import { extensions } from './extensions'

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
