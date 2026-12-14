import { expect, it, vi } from 'vitest'
import { searchResponse } from '../fixtures/search'
import type { Project, Revision, Version } from '@/modules/protohub-manager-ui/types'

vi.mock('../fixtures/copy-inventory', () => ({
  searchableCopy: () => [{ id: 'c1', revisionId: 'r1', text: 'Alpha', note: 'Beta' }],
}))
function search(input: Record<string, unknown>) {
  return searchResponse(
    { type: 'COPY', ...input },
    new Map([['r1', { projectId: 'p1', versionId: 'v1' } as Revision]]),
    () => ({ id: 'p1' }) as Project,
    () => ({ id: 'v1' }) as Version,
    false,
  )
}
it('applies grouped terms and keyword together and identifies only unambiguous matches', () => {
  const note = { column: 'note', termType: 'like', value: '%Beta%' }
  const other = { column: 'text', termType: 'eq', value: 'Other' }
  expect(search({ terms: [note] })?.data[0]).toMatchObject({ matchField: 'note', snippet: 'Beta' })
  expect(search({ terms: [note], keyword: 'alpha' })?.data[0].matchField).toBe('text')
  expect(search({ terms: [other], keyword: 'alpha' })?.total).toBe(0)
  expect(
    search({ terms: [{ terms: [other] }, { type: 'or', terms: [note] }] })?.data[0].matchField,
  ).toBe('conditions')
  expect(search({ terms: [] })).toBeUndefined()
  expect(search({ terms: [{ terms: [] }] })).toBeUndefined()
  expect(search({ terms: [{ ...note, column: 'sourceUrl' }] })).toBeUndefined()
})
