import type { PrototypeLicenseFeature } from '../types/license'

/** Name only rights already present in the input; aliases share a display key, never new entitlements. */
export function displayLicenseFeatures(
  ids: readonly string[],
  catalog: readonly PrototypeLicenseFeature[],
  locale: string,
): { key: string; label: string }[] {
  const owners = new Map<string, PrototypeLicenseFeature | null>()
  for (const feature of catalog) {
    for (const id of [feature.id, ...feature.legacyIds]) {
      if (!owners.has(id)) owners.set(id, feature)
      else if (owners.get(id)?.id !== feature.id) owners.set(id, null)
    }
  }
  const seen = new Set<string>()
  return ids.flatMap((id) => {
    // Ambiguous aliases remain explicit raw IDs rather than being assigned to an arbitrary feature.
    const feature = owners.get(id)
    const key = feature ? `feature:${feature.id}` : `raw:${id}`
    if (seen.has(key)) return []
    seen.add(key)
    return [
      { key, label: feature ? (locale.startsWith('zh') ? feature.name : feature.nameEn) : id },
    ]
  })
}
