import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { webcrypto } from 'node:crypto'
import { useSession } from '@/app/stores/session'
import { ApiError } from '@/shared/api/errors'
import { licenseApi } from '@/modules/protohub-manager-ui/api/license'
import { useLicense } from '@/modules/protohub-manager-ui/views/license/hooks/useLicense'
import { licenseFingerprint } from '@/modules/protohub-manager-ui/utils/license'
import { displayLicenseFeatures } from '@/modules/protohub-manager-ui/utils/licenseFeatures'
import type { PrototypeLicenseFeatureCatalog } from '@/modules/protohub-manager-ui/types/license'
import { hookHarness } from '../fixtures/hook-harness'
import { fixtureLicense, fixtureAcceptedLicense, fixtureLicenseDocument } from '../fixtures/license'
import { i18n } from '@/shared/i18n'
import { protoLocales } from '@/modules/protohub-manager-ui/locales'
import LicenseView from '@/modules/protohub-manager-ui/views/license/index.vue'

vi.mock('@/modules/protohub-manager-ui/api/license', () => ({
  licenseApi: { get: vi.fn(), import: vi.fn(), features: vi.fn() },
}))
const catalog: PrototypeLicenseFeatureCatalog = {
  schemaVersion: 1,
  moduleAvailable: true,
  features: [
    {
      id: 'example-feature',
      name: '示例功能',
      nameEn: 'Example feature',
      legacyIds: ['old-example'],
    },
    {
      id: 'another-feature',
      name: '另一功能',
      nameEn: 'Another feature',
      legacyIds: ['old-another'],
    },
  ],
}
const harnesses: VueWrapper[] = []
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('crypto', webcrypto)
  setActivePinia(createPinia())
  i18n.global.setLocaleMessage('zh', { ...i18n.global.messages.value.zh, proto: protoLocales.zh })
  i18n.global.locale.value = 'zh'
  const session = useSession()
  session.user = { id: 'admin', username: 'admin', name: 'Admin' }
  session.permissions = new Set(['prototype-hub-license:query', 'prototype-hub-license:save'])
  vi.mocked(licenseApi.get).mockResolvedValue(fixtureLicense())
  vi.mocked(licenseApi.features).mockResolvedValue(catalog)
})
afterEach(() => {
  harnesses.splice(0).forEach((h) => h.unmount())
  vi.unstubAllGlobals()
})
async function state() {
  let result!: ReturnType<typeof useLicense>
  harnesses.push(
    mount(
      hookHarness(() => {
        result = useLicense()
      }),
    ),
  )
  await flushPromises()
  return result
}
it('keeps license status refresh available when an extension replaces the capacity overview', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }))
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/license', component: LicenseView }],
  })
  await router.push('/license')
  const wrapper = mount(LicenseView, {
    global: { plugins: [router, i18n] },
    slots: {
      overview: '<div data-capacity-overview>Capacity overview</div>',
      installation: '<div />',
    },
  })
  harnesses.push(wrapper)
  await flushPromises()
  expect(wrapper.find('[data-capacity-overview]').exists()).toBe(true)
  const reads = vi.mocked(licenseApi.get).mock.calls.length
  await wrapper.get('.license-advanced button.ant-btn').trigger('click')
  await flushPromises()
  expect(licenseApi.get).toHaveBeenCalledTimes(reads + 1)
})
it('fingerprints sorted Unicode JSON without treating it as signature verification', async () => {
  expect(await licenseFingerprint('{"z":1,"a":{"中":"文","b":2}}')).toBe(
    await licenseFingerprint('{"a":{"b":2,"中":"文"},"z":1}'),
  )
  expect(await licenseFingerprint('{"a":[1,2]}')).not.toBe(await licenseFingerprint('{"a":[2,1]}'))
})
it('does not load or submit installation data without the independent action', async () => {
  useSession().permissions.clear()
  const s = await state()
  expect(licenseApi.get).not.toHaveBeenCalled()
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  expect(await s.submit()).toBe(false)
  expect(licenseApi.import).not.toHaveBeenCalled()
})
it('retains invalid contents and prevents empty or oversized input from reaching the server', async () => {
  const s = await state()
  expect(await s.submit()).toBe(false)
  s.document.value = '中'.repeat(22000)
  expect(await s.submit()).toBe(false)
  expect(licenseApi.import).not.toHaveBeenCalled()
  s.document.value = '{broken'
  expect(await s.submit()).toBe(false)
  expect(s.document.value).toBe('{broken')
})
it('imports the original document once and keeps verified claims separate from enforced limits', async () => {
  const s = await state()
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  const fingerprint = await licenseFingerprint(s.document.value)
  vi.mocked(licenseApi.import).mockResolvedValue({
    result: 'imported',
    status: fixtureAcceptedLicense(fingerprint!),
  })
  expect(await s.submit()).toBe(true)
  expect(licenseApi.import).toHaveBeenCalledTimes(1)
  expect(s.data.value?.verifiedEntitlements?.maxProjects).toBe(10)
  expect(s.data.value?.enforcedCapacity.projectLimit).toBe(5)
  expect(s.document.value).toBe('')
})
it('discards a refresh started before import and does not load a stale record during submission', async () => {
  const s = await state()
  let resolveLoad!: (result: ReturnType<typeof fixtureLicense>) => void
  vi.mocked(licenseApi.get).mockReturnValueOnce(
    new Promise((resolve) => {
      resolveLoad = resolve
    }),
  )
  const refresh = s.load()
  let resolveImport!: (result: {
    result: 'imported'
    status: ReturnType<typeof fixtureAcceptedLicense>
  }) => void
  vi.mocked(licenseApi.import).mockReturnValueOnce(
    new Promise((resolve) => {
      resolveImport = resolve
    }),
  )
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  const importing = s.submit()
  await flushPromises()
  await s.load()
  expect(licenseApi.get).toHaveBeenCalledTimes(2)
  const accepted = fixtureAcceptedLicense('accepted-fingerprint')
  resolveImport({ result: 'imported', status: accepted })
  expect(await importing).toBe(true)
  resolveLoad(fixtureLicense())
  await refresh
  expect(s.data.value?.acceptedCredential?.fingerprint).toBe('accepted-fingerprint')
  expect(s.loading.value).toBe(false)
})
it('keeps the same document for an unknown POST, checks first, then permits an explicit same-document retry', async () => {
  const s = await state(),
    original = JSON.stringify(fixtureLicenseDocument)
  s.document.value = original
  vi.mocked(licenseApi.import).mockRejectedValue(new ApiError('Network failure', 0))
  await s.submit()
  expect(s.unknown.value).toBe(true)
  expect(s.document.value).toBe(original)
  await s.submit()
  expect(licenseApi.import).toHaveBeenCalledTimes(1)
  await s.load()
  expect(s.checked.value).toBe(true)
  expect(s.unknown.value).toBe(true)
  expect(s.document.value).toBe(original)
  await s.submit()
  expect(licenseApi.import).toHaveBeenNthCalledWith(2, original, { silent: true })
})
it('reconciles matching accepted contents after an unknown response without auto-resubmission', async () => {
  const s = await state()
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  const fingerprint = await licenseFingerprint(s.document.value)
  vi.mocked(licenseApi.import).mockRejectedValue(new ApiError('Network failure', 0))
  await s.submit()
  vi.mocked(licenseApi.get).mockResolvedValue(fixtureAcceptedLicense(fingerprint!))
  await s.load()
  expect(s.success.value).toBe('licenseConfirmed')
  expect(s.unknown.value).toBe(false)
  expect(licenseApi.import).toHaveBeenCalledTimes(1)
})
it('does not mark a definite verification failure as an unknown result', async () => {
  const s = await state()
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  vi.mocked(licenseApi.import).mockRejectedValue(new ApiError('Signature invalid', 400))
  await s.submit()
  expect(s.inputError.value).toBe('Signature invalid')
  expect(s.unknown.value).toBe(false)
  expect(s.document.value).not.toBe('')
})
it('allows server verification without WebCrypto on plain HTTP and does not falsely reconcile an unknown result', async () => {
  vi.stubGlobal('crypto', {})
  const s = await state()
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  vi.mocked(licenseApi.import).mockResolvedValueOnce({
    result: 'imported',
    status: fixtureAcceptedLicense('server-digest'),
  })
  expect(await s.submit()).toBe(true)
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  vi.mocked(licenseApi.import).mockRejectedValueOnce(new ApiError('Network failure', 0))
  await s.submit()
  vi.mocked(licenseApi.get).mockResolvedValue(fixtureAcceptedLicense('server-digest'))
  await s.load()
  expect(s.unknown.value).toBe(true)
  expect(s.checked.value).toBe(true)
  expect(s.document.value).not.toBe('')
})
it('clears sensitive data on authorization failure and ignores an old identity response', async () => {
  const s = await state()
  let resolve!: (result: ReturnType<typeof fixtureLicense>) => void
  vi.mocked(licenseApi.get).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  const flight = s.load()
  s.document.value = 'private draft'
  useSession().permissions = new Set()
  await flushPromises()
  resolve(fixtureLicense())
  await flight
  expect(s.data.value).toBeUndefined()
  expect(s.document.value).toBe('')
})

it('names and deduplicates business IDs and aliases without changing the signed input', () => {
  const ids = Object.freeze([
    'example-feature',
    'old-example',
    'unknown-right',
    'old-another',
    'another-feature',
  ])
  expect(displayLicenseFeatures(ids, catalog.features, 'zh')).toEqual([
    { key: 'feature:example-feature', label: '示例功能' },
    { key: 'raw:unknown-right', label: 'unknown-right' },
    { key: 'feature:another-feature', label: '另一功能' },
  ])
  expect(
    displayLicenseFeatures(['old-example', 'example-feature'], catalog.features, 'en-US'),
  ).toEqual([{ key: 'feature:example-feature', label: 'Example feature' }])
  expect(displayLicenseFeatures(['old-example'], catalog.features, 'zh-CN')[0]?.label).toBe(
    '示例功能',
  )
  expect(ids).toEqual([
    'example-feature',
    'old-example',
    'unknown-right',
    'old-another',
    'another-feature',
  ])
})
it('preserves unknown IDs and distinct IDs that have the same business name', () => {
  const sameName = catalog.features.map((feature) => ({ ...feature, name: '相同名称' }))
  expect(displayLicenseFeatures(['example-feature', 'another-feature'], sameName, 'zh')).toEqual([
    { key: 'feature:example-feature', label: '相同名称' },
    { key: 'feature:another-feature', label: '相同名称' },
  ])
  expect(displayLicenseFeatures(['old-example', 'unknown', 'old-example'], [], 'zh')).toEqual([
    { key: 'raw:old-example', label: 'old-example' },
    { key: 'raw:unknown', label: 'unknown' },
  ])
})
it('keeps conflicting aliases explicit rather than merging unrelated rights', () => {
  const ambiguous = catalog.features.map((feature) => ({ ...feature, legacyIds: ['shared-alias'] }))
  expect(
    displayLicenseFeatures(['shared-alias', 'example-feature', 'another-feature'], ambiguous, 'en'),
  ).toEqual([
    { key: 'raw:shared-alias', label: 'shared-alias' },
    { key: 'feature:example-feature', label: 'Example feature' },
    { key: 'feature:another-feature', label: 'Another feature' },
  ])
  const canonicalCollision = [
    { ...catalog.features[0]!, legacyIds: ['safe-alias'] },
    { ...catalog.features[1]!, legacyIds: ['example-feature'] },
  ]
  expect(
    displayLicenseFeatures(['example-feature', 'safe-alias'], canonicalCollision, 'en'),
  ).toEqual([
    { key: 'raw:example-feature', label: 'example-feature' },
    { key: 'feature:example-feature', label: 'Example feature' },
  ])
})
it('loads module display metadata independently from verified and enforced rights', async () => {
  const accepted = fixtureAcceptedLicense('fingerprint')
  accepted.advancedEntitlements = {
    moduleAvailable: true,
    status: 'permanent',
    features: ['example-feature', 'old-example'],
  }
  vi.mocked(licenseApi.get).mockResolvedValueOnce(accepted)
  const s = await state()
  expect(licenseApi.features).toHaveBeenCalledWith({
    signal: expect.any(AbortSignal),
    silent: true,
  })
  expect(s.featureCatalog.value).toEqual(catalog.features)
  expect(s.data.value?.advancedEntitlements.features).toEqual(['example-feature', 'old-example'])
  expect(s.data.value?.verifiedEntitlements?.features).toEqual(['example-feature'])
})
it.each([
  new ApiError('Older server', 404),
  new ApiError('Unavailable', 500),
  new Error('Offline'),
])('keeps state loading and import available when optional metadata fails: %s', async (cause) => {
  vi.mocked(licenseApi.features).mockRejectedValue(cause)
  const s = await state()
  expect(s.data.value?.installationId).toBe(fixtureLicense().installationId)
  expect(s.featureCatalog.value).toEqual([])
  expect(s.loadError.value).toBe('')
  expect(s.denied.value).toBe(false)
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  vi.mocked(licenseApi.import).mockResolvedValueOnce({
    result: 'imported',
    status: fixtureAcceptedLicense('accepted'),
  })
  expect(await s.submit()).toBe(true)
  expect(s.success.value).toBe('licenseImported')
  expect(s.featureCatalog.value).toEqual([])
})
it('falls back to raw labels without a module and does not query metadata without permission', async () => {
  vi.mocked(licenseApi.features).mockResolvedValueOnce({ ...catalog, moduleAvailable: false })
  const s = await state()
  expect(s.featureCatalog.value).toEqual([])
  useSession().permissions = new Set()
  await flushPromises()
  expect(s.featureCatalog.value).toEqual([])
  vi.mocked(licenseApi.features).mockClear()
  await s.load()
  expect(licenseApi.features).not.toHaveBeenCalled()
})
it('discards a delayed catalog when identity changes or query permission is removed', async () => {
  let resolve!: (result: PrototypeLicenseFeatureCatalog) => void
  vi.mocked(licenseApi.features).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  const s = await state()
  const originalSignal = vi.mocked(licenseApi.features).mock.calls[0]![0]!.signal!
  vi.mocked(licenseApi.features).mockResolvedValueOnce({
    ...catalog,
    features: [catalog.features[1]!],
  })
  useSession().user = { id: 'another-admin', username: 'other', name: 'Other' }
  await flushPromises()
  expect(originalSignal.aborted).toBe(true)
  expect(s.featureCatalog.value).toEqual([catalog.features[1]])
  resolve(catalog)
  await flushPromises()
  expect(s.featureCatalog.value).toEqual([catalog.features[1]])
  vi.mocked(licenseApi.features).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  await s.load()
  useSession().permissions = new Set()
  expect(s.featureCatalog.value).toEqual([])
  resolve(catalog)
  await flushPromises()
  expect(s.featureCatalog.value).toEqual([])
  expect(s.data.value).toBeUndefined()
})
it('keeps the newest refresh metadata after an earlier catalog returns late', async () => {
  let finishOld!: (result: PrototypeLicenseFeatureCatalog) => void
  vi.mocked(licenseApi.features).mockReturnValueOnce(
    new Promise((done) => {
      finishOld = done
    }),
  )
  const s = await state()
  const signal = vi.mocked(licenseApi.features).mock.calls[0]![0]!.signal!
  const latest = { ...catalog, features: [catalog.features[1]!] }
  vi.mocked(licenseApi.features).mockResolvedValueOnce(latest)
  await s.load()
  expect(signal.aborted).toBe(true)
  expect(s.featureCatalog.value).toEqual(latest.features)
  finishOld(catalog)
  await flushPromises()
  expect(s.featureCatalog.value).toEqual(latest.features)
})
it('replaces pre-import metadata in the new import epoch and ignores the old response', async () => {
  let finishOld!: (result: PrototypeLicenseFeatureCatalog) => void
  vi.mocked(licenseApi.features).mockReturnValueOnce(
    new Promise((done) => {
      finishOld = done
    }),
  )
  const s = await state()
  const signal = vi.mocked(licenseApi.features).mock.calls[0]![0]!.signal!
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  const latest = { ...catalog, features: [catalog.features[1]!] }
  vi.mocked(licenseApi.features).mockResolvedValueOnce(latest)
  vi.mocked(licenseApi.import).mockResolvedValueOnce({
    result: 'imported',
    status: fixtureAcceptedLicense('after-import'),
  })
  expect(await s.submit()).toBe(true)
  expect(signal.aborted).toBe(true)
  expect(s.featureCatalog.value).toEqual(latest.features)
  finishOld(catalog)
  await flushPromises()
  expect(s.featureCatalog.value).toEqual(latest.features)
  expect(s.data.value?.acceptedCredential?.fingerprint).toBe('after-import')
})
it('clears metadata when the status request is denied and ignores its delayed companion read', async () => {
  let resolve!: (result: PrototypeLicenseFeatureCatalog) => void
  vi.mocked(licenseApi.features).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  vi.mocked(licenseApi.get).mockRejectedValueOnce(new ApiError('Forbidden', 403))
  const s = await state()
  expect(s.denied.value).toBe(true)
  resolve(catalog)
  await flushPromises()
  expect(s.featureCatalog.value).toEqual([])
  expect(s.data.value).toBeUndefined()
})
it('reconciles an uncertain import even when optional metadata stays unavailable', async () => {
  vi.mocked(licenseApi.features).mockRejectedValue(new ApiError('Older server', 404))
  const s = await state()
  s.document.value = JSON.stringify(fixtureLicenseDocument)
  const fingerprint = await licenseFingerprint(s.document.value)
  vi.mocked(licenseApi.import).mockRejectedValueOnce(new ApiError('Network', 0))
  await s.submit()
  vi.mocked(licenseApi.get).mockResolvedValueOnce(fixtureAcceptedLicense(fingerprint!))
  await s.load()
  expect(s.unknown.value).toBe(false)
  expect(s.success.value).toBe('licenseConfirmed')
  expect(s.featureCatalog.value).toEqual([])
})
it('does not restore catalog metadata after the view is disposed', async () => {
  let resolve!: (result: PrototypeLicenseFeatureCatalog) => void
  vi.mocked(licenseApi.features).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  const s = await state()
  harnesses.splice(0).forEach((h) => h.unmount())
  resolve(catalog)
  await flushPromises()
  expect(s.featureCatalog.value).toEqual([])
})

it('falls back to raw IDs for malformed optional metadata without breaking license state', async () => {
  const s = await state()
  for (const result of [
    null,
    { ...catalog, schemaVersion: 2 },
    { ...catalog, moduleAvailable: 'true' },
    { ...catalog, features: null },
    { ...catalog, features: {} },
    { ...catalog, features: [null] },
    { ...catalog, features: [{ ...catalog.features[0], legacyIds: undefined }] },
    { ...catalog, features: [{ ...catalog.features[0], nameEn: null }] },
    { ...catalog, features: [{ ...catalog.features[0], legacyIds: [null] }] },
  ]) {
    vi.mocked(licenseApi.features).mockResolvedValueOnce(
      result as unknown as PrototypeLicenseFeatureCatalog,
    )
    await s.load()
    expect(s.featureCatalog.value).toEqual([])
    expect(s.data.value?.installationId).toBe(fixtureLicense().installationId)
    expect(s.loadError.value).toBe('')
    expect(s.denied.value).toBe(false)
  }
})
