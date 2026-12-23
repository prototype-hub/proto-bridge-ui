function actions(resource: string) {
  return { query: resource + ':query', save: resource + ':save', delete: resource + ':delete' }
}

/** Only historical, untyped projects share the original prototype resource IDs. */
export function projectPermissions(type?: string | null) {
  const name = type === 'ui_design' ? 'design' : type
  const prefix = !name || name === 'prototype' ? 'prototype-hub' : 'prototype-hub-' + name
  return {
    project: actions(prefix + '-project'),
    version: actions(prefix + '-version'),
    share: actions(prefix + '-share'),
  }
}

export const protoPermissions = {
  diagnostics: { query: 'prototype-hub-diagnostics:query' },
  license: {
    query: 'prototype-hub-license:query',
    save: 'prototype-hub-license:save',
  },
  ...projectPermissions(),
} as const
