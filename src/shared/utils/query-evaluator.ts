import type { QueryTerm } from '@/shared/api/types'

export interface LocalQueryField {
  type: 'text' | 'select' | 'boolean'
  operators: readonly string[]
  values?: readonly (string | boolean)[]
  membership?: boolean
  maxLength?: number
}
type Projection = Record<string, unknown>
type Predicate = (row: Projection) => boolean
type Node = { relation: 'and' | 'or'; matches: Predicate }
const invalid = (): never => {
  throw new Error('Invalid query')
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** SQL LIKE matching uses code points and a linear-memory wildcard scan, without user regexes. */
function like(pattern: string): (value: string) => boolean {
  const tokens: { kind: 'literal' | 'one' | 'many'; value?: string }[] = []
  const chars = [...pattern]
  for (let index = 0; index < chars.length; index++) {
    const char = chars[index]!
    if (char === '\\') {
      if (++index === chars.length) return invalid()
      tokens.push({ kind: 'literal', value: chars[index] })
    } else
      tokens.push({ kind: char === '%' ? 'many' : char === '_' ? 'one' : 'literal', value: char })
  }
  return (value) => {
    const chars = [...value]
    let row = [true, ...Array<boolean>(chars.length).fill(false)]
    for (const token of tokens) {
      const next = Array<boolean>(chars.length + 1).fill(false)
      next[0] = token.kind === 'many' && row[0]!
      for (let index = 1; index <= chars.length; index++)
        next[index] =
          token.kind === 'many'
            ? row[index]! || next[index - 1]!
            : row[index - 1]! && (token.kind === 'one' || token.value === chars[index - 1])
      row = next
    }
    return row[chars.length]!
  }
}

/** Compile once, then filter a complete authorized projection before computing totals or pages. */
export function compileQueryPredicate(
  terms: QueryTerm[] | null | undefined,
  fields: Record<string, LocalQueryField>,
): Predicate {
  let nodes = 0,
    leaves = 0
  function compile(value: unknown, depth: number): Node[] {
    if (!Array.isArray(value)) return invalid()
    return value.flatMap((term): Node[] => {
      if (!record(term) || ++nodes > 128 || depth > 8) return invalid()
      if (term.type !== undefined && term.type !== 'and' && term.type !== 'or') return invalid()
      if (term.options !== undefined && (!Array.isArray(term.options) || term.options.length))
        return invalid()
      const relation = term.type === 'or' ? 'or' : 'and'
      if (term.terms !== undefined && !Array.isArray(term.terms)) return invalid()
      if (
        (!term.column && term.terms === undefined) ||
        (Array.isArray(term.terms) && (!term.column || term.terms.length))
      ) {
        if (
          term.column !== undefined ||
          term.value !== undefined ||
          (term.termType !== undefined && term.termType !== 'eq')
        )
          return invalid()
        const children = compile(term.terms || [], depth + 1)
        return children.length ? [{ relation, matches: evaluate(children) }] : []
      }
      if (++leaves > 64 || typeof term.column !== 'string' || !Object.hasOwn(fields, term.column))
        return invalid()
      const key = term.column,
        field = fields[key]!,
        operator = term.termType ?? 'eq'
      if (typeof operator !== 'string' || !field.operators.includes(operator)) return invalid()
      if (operator === 'isnull' || operator === 'notnull') {
        if (term.value != null) return invalid()
        return [
          {
            relation,
            matches: (row) => (operator === 'isnull' ? row[key] == null : row[key] != null),
          },
        ]
      }
      const scalar = (value: unknown): value is string | boolean =>
        (field.type === 'boolean' ? typeof value === 'boolean' : typeof value === 'string') &&
        (!field.values || field.values.includes(value as string | boolean))
      const validOperand = (value: unknown) =>
        scalar(value) &&
        (typeof value !== 'string' ||
          field.maxLength === undefined ||
          value.length <=
            field.maxLength +
              (['like', 'nlike'].includes(operator) && value.startsWith('%') && value.endsWith('%')
                ? 2
                : 0))
      const multiple = operator === 'in' || operator === 'nin'
      if (
        multiple
          ? !Array.isArray(term.value) ||
            !term.value.length ||
            term.value.length > 64 ||
            !term.value.every(validOperand)
          : !validOperand(term.value)
      )
        return invalid()
      const operand = Array.isArray(term.value) ? [...term.value] : term.value
      const values = Array.isArray(operand) ? operand : [operand]
      const pattern =
        operator === 'like' || operator === 'nlike' ? like(operand as string) : undefined
      const membership = field.membership
      return [
        {
          relation,
          matches: (row) => {
            const value = row[key]
            if (value == null) return false
            if (membership) {
              if (!Array.isArray(value)) return false
              const included = values.some((item) => value.includes(item))
              return operator === 'not' || operator === 'nin' ? !included : included
            }
            if (!scalar(value)) return false
            switch (operator) {
              case 'eq':
                return value === operand
              case 'not':
                return value !== operand
              case 'in':
                return values.includes(value)
              case 'nin':
                return !values.includes(value)
              case 'like':
                return pattern!(value as string)
              case 'nlike':
                return !pattern!(value as string)
              default:
                return invalid()
            }
          },
        },
      ]
    })
  }
  // AND binds more tightly than OR among siblings, matching the backend ORM's SQL parentheses.
  function evaluate(nodes: Node[]): Predicate {
    return (row) => {
      let any = false,
        conjunction = true
      nodes.forEach((node, index) => {
        if (index && node.relation === 'or') {
          any ||= conjunction
          conjunction = node.matches(row)
        } else conjunction &&= node.matches(row)
      })
      return any || conjunction
    }
  }
  return evaluate(compile(terms == null ? [] : terms, 1))
}
