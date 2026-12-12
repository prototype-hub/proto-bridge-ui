import { request } from '@/shared/api/client'
import type { RequestOptions } from '@/shared/api/types'
import type {
  PrototypeLicenseFeatureCatalog,
  PrototypeLicenseImport,
  PrototypeLicenseStatus,
} from '../types/license'

export const licenseApi = {
  features: async (options?: RequestOptions) =>
    (
      await request.get<PrototypeLicenseFeatureCatalog>(
        '/prototype-hub/license/features',
        undefined,
        options,
      )
    ).result,
  get: async (options?: RequestOptions) =>
    (await request.get<PrototypeLicenseStatus>('/prototype-hub/license', undefined, options))
      .result,
  import: async (document: string, options?: RequestOptions) =>
    (
      await request.post<PrototypeLicenseImport>(
        '/prototype-hub/license/_import',
        { document },
        options,
      )
    ).result,
}
