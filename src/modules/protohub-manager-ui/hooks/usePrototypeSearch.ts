import type { Query, QueryTerm } from '@/shared/api/types'
import { cloneQueryTerms } from '@/shared/utils/query-model'
import { computed, ref, watch, type Ref } from 'vue'
import { useSession } from '@/app/stores/session'
import { useResource } from '@/shared/composables/useResource'
import { t } from '@/shared/i18n'
import { singleSearchTerm } from '../utils/search'
import { prototypeSearchApi } from '../api/search'
import { projectPermissionKeys } from '@/app/modules/project-types'
import type { PrototypeSearchPage, SearchScope, SearchType } from '../types/search'

/** One submitted keyword owns its server page; scope/identity changes discard prior results. */
export function usePrototypeSearch(scope: Readonly<Ref<SearchScope | null>>) {
  const session = useSession()
  const submittedTerms = ref<QueryTerm[]>()
  const hasSubmitted = computed(() => !!submitted.value || !!submittedTerms.value?.length)
  const keyword = ref(''),
    submitted = ref(''),
    invalid = ref('')
  const type = ref<SearchType>('COPY'),
    pageIndex = ref(0),
    pageSize = ref(20)
  const canQuery = computed(() => session.can(projectPermissionKeys('version')))
  const resource = useResource<PrototypeSearchPage | undefined>(async (signal) => {
    resource.data.value = undefined
    if (!canQuery.value || scope.value === null || !hasSubmitted.value) return undefined
    return prototypeSearchApi.query(
      {
        ...scope.value,
        type: type.value,
        ...(submittedTerms.value
          ? { terms: cloneQueryTerms(submittedTerms.value) }
          : { keyword: submitted.value }),
        pageIndex: pageIndex.value,
        pageSize: pageSize.value,
      },
      { signal, silent: true },
    )
  }, undefined)
  function submit(input?: Query) {
    if (input) {
      const text = singleSearchTerm(input.terms || [])?.value
      if (!input.terms?.length || (text !== undefined && !text.trim())) {
        invalid.value = t('proto.searchInvalidQuery')
        return false
      }
      submittedTerms.value = cloneQueryTerms(input.terms)
      submitted.value = text || ''
      invalid.value = ''
      pageIndex.value = 0
      void resource.load()
      return true
    }
    submittedTerms.value = undefined
    const value = keyword.value.trim()
    invalid.value = value.length < 1 || value.length > 100 ? t('proto.searchInvalidKeyword') : ''
    if (invalid.value) return false
    submitted.value = value
    pageIndex.value = 0
    void resource.load()
    return true
  }
  function paginate(page: number, size: number) {
    pageIndex.value = size === pageSize.value ? page - 1 : 0
    pageSize.value = size
    void resource.load()
  }
  function reset(keepSource = false) {
    submittedTerms.value = undefined
    keyword.value = submitted.value = invalid.value = ''
    pageIndex.value = 0
    if (!keepSource) type.value = 'COPY'
    resource.data.value = undefined
    // An empty submitted query aborts the old read without issuing another HTTP request.
    void resource.load()
  }
  watch(
    keyword,
    () => {
      invalid.value = ''
    },
    { flush: 'sync' },
  )
  watch(type, () => reset(true))
  watch(scope, () => {
    pageIndex.value = 0
    void resource.load()
  })
  watch(
    [() => session.user?.id, () => [...session.permissions].sort().join(',')],
    () => {
      submittedTerms.value = undefined
      keyword.value = submitted.value = invalid.value = ''
      pageIndex.value = 0
      resource.data.value = undefined
      void resource.load()
    },
    { flush: 'sync' },
  )
  return {
    keyword,
    submitted,
    invalid,
    type,
    pageIndex,
    pageSize,
    canQuery,
    hasSubmitted,
    resource,
    submit,
    paginate,
    reset,
  }
}
