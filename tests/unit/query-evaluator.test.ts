import { describe, expect, it } from 'vitest'
import { compileQueryPredicate, type LocalQueryField } from '@/shared/utils/query-evaluator'
import type { QueryTerm } from '@/shared/api/types'

import fixture from '../fixtures/prototype-query-ast-fixture.json'

// Shared backend fixture SHA256: 6c4f968c566a2704e0138922881cc023d3ce3e4af21fb84eac07e8d456c026a9.
const fields = fixture.fields as Record<string, LocalQueryField>
describe('shared server and full-collection query contract', () => {
  it('bounds local query text before compiling patterns while allowing draft LIKE wrappers and long row values', () => {
    const fields: Record<string, LocalQueryField> = {
      keyword: { type: 'text', operators: ['like', 'eq'], maxLength: 160 },
    }
    expect(() =>
      compileQueryPredicate(
        [{ column: 'keyword', termType: 'like', value: `%${'a'.repeat(161)}%` }],
        fields,
      ),
    ).toThrow('Invalid query')
    expect(() =>
      compileQueryPredicate(
        [{ column: 'keyword', termType: 'eq', value: 'a'.repeat(161) }],
        fields,
      ),
    ).toThrow('Invalid query')
    expect(
      compileQueryPredicate(
        [{ column: 'keyword', termType: 'like', value: `%${'a'.repeat(160)}%` }],
        fields,
      )({ keyword: 'a'.repeat(600) }),
    ).toBe(true)
    expect(
      compileQueryPredicate(
        [{ column: 'keyword', termType: 'like', value: '%a%' }],
        fields,
      )({ keyword: 'a'.repeat(600) }),
    ).toBe(true)
  })
  it.each(fixture.cases)('$id', (entry) => {
    const authorized = 'authorizedIds' in entry ? entry.authorizedIds : undefined
    const matches = compileQueryPredicate(
      (entry.query as { terms?: QueryTerm[] | null }).terms,
      fields,
    )
    const rows = fixture.rows.filter((row) => !authorized || authorized.includes(row.id))
    expect(rows.filter(matches).map((row) => row.id)).toEqual(entry.expectedIds)
  })
  it.each(fixture.invalidCases)('rejects $id before any filtering', (entry) => {
    expect(() =>
      compileQueryPredicate((entry.query as { terms?: QueryTerm[] }).terms, fields),
    ).toThrow('Invalid query')
  })
  it('prunes framework empty groups and rejects non-null operands on null operators', () => {
    expect(compileQueryPredicate([{}], fields)({})).toBe(true)
    expect(() =>
      compileQueryPredicate([{ column: 'name', termType: 'isnull', value: 'x' }], fields),
    ).toThrow('Invalid query')
  })
  it('counts empty raw nodes before pruning and rejects mixed or malformed structures', () => {
    for (const terms of [
      Array.from({ length: 129 }, () => ({ terms: [] })),
      [{ column: 'name', value: 'alpha', terms: [{ column: 'name', value: 'alpha' }] }],
      [{ column: 'name', value: 'alpha', type: 'xor' }],
      [{ terms: 'invalid' }],
      [{ column: 'name', value: 'alpha', options: ['ignore-case'] }],
    ])
      expect(() => compileQueryPredicate(terms as QueryTerm[], fields)).toThrow('Invalid query')
  })
  it('accepts framework eq and empty-terms defaults without changing groups', () => {
    const matches = compileQueryPredicate(
      [{ termType: 'eq', terms: [{ column: 'name', value: 'alpha', terms: [] }] }],
      fields,
    )
    expect(fixture.rows.filter(matches).map((row) => row.id)).toEqual(['a'])
  })
  it('uses SQL code-point underscores and literal escapes instead of user regular expressions', () => {
    const matches = compileQueryPredicate(
      [{ column: 'name', termType: 'like', value: '一_\\%%' }],
      fields,
    )
    expect(matches({ name: '一😀%value' })).toBe(true)
    expect(matches({ name: '一😀xvalue' })).toBe(false)
    expect(() =>
      compileQueryPredicate([{ column: 'name', termType: 'like', value: 'a\\' }], fields),
    ).toThrow('Invalid query')
  })
  it('evaluates total boolean and virtual membership fields without scalar coercion', () => {
    const fields: Record<string, LocalQueryField> = {
      entry: { type: 'boolean', operators: ['eq', 'not', 'in', 'nin'] },
      group: {
        type: 'select',
        operators: ['eq', 'not', 'in', 'nin'],
        values: ['a', 'b', 'c'],
        membership: true,
      },
    }
    const matches = compileQueryPredicate(
      [
        { column: 'entry', value: false },
        { column: 'group', termType: 'in', value: ['b', 'c'] },
      ],
      fields,
    )
    expect(matches({ entry: false, group: ['a', 'b'] })).toBe(true)
    expect(matches({ entry: true, group: ['b'] })).toBe(false)
    expect(matches({ entry: false, group: [] })).toBe(false)
    expect(() => compileQueryPredicate([{ column: 'entry', value: 'false' }], fields)).toThrow(
      'Invalid query',
    )
    expect(
      compileQueryPredicate(
        [{ column: 'group', termType: 'nin', value: ['b'] }],
        fields,
      )({ group: ['a'] }),
    ).toBe(true)
  })
})
