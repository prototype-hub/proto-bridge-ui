import { expect, it, vi } from 'vitest'
import {
  guardWorkspaceToolNavigation,
  workspaceToolPages,
  type WorkspaceNavigationScope,
} from '@/app/modules/workspace-tools'
import type { WorkspaceContext } from '@/modules/protohub-manager-ui/types'
const context = (): WorkspaceContext => ({
  revisionId: 'r1',
  title: 'Prototype',
  versionName: 'V1',
  entryFile: 'index.html',
  runtimeBaseUrl: '/runtime/v1/key',
  pages: [
    {
      name: 'Folder',
      folder: true,
      pageId: 'folder',
      children: [{ name: 'Home', path: 'index.html', pageId: 'home' }],
    },
    { name: 'Child', path: 'child.html', pageId: 'child' },
    { name: 'Duplicate', path: 'other.html', pageId: 'dup' },
    { name: 'Duplicate 2', path: 'else.html', pageId: 'dup' },
    { name: 'Escape', path: '../secret', pageId: 'escape' },
  ],
})
it('offers only unique, real navigable manifest pages including children', () => {
  expect(workspaceToolPages(context()).map((page) => page.pageId)).toEqual(['home', 'child'])
})
it('awaits confirmation and rejects stale actor/grant scope before committing', async () => {
  let scope: WorkspaceNavigationScope | undefined = {
    key: 'actor-a',
    context: context(),
    pageId: 'home',
    blocked: false,
    guarded: true,
  }
  let confirm!: (value: boolean) => void
  const commit = vi.fn().mockResolvedValue(true)
  const navigate = guardWorkspaceToolNavigation(
    () => scope,
    () =>
      new Promise((resolve) => {
        confirm = resolve
      }),
    commit,
  )
  const pending = navigate({ revisionId: 'r1', pageId: 'child' })
  scope = { ...scope!, key: 'actor-b' }
  confirm(true)
  expect(await pending).toBe(false)
  expect(commit).not.toHaveBeenCalled()
})
it('does not bypass busy, denied, cross-revision, folder or duplicate page guards', async () => {
  const scope: WorkspaceNavigationScope = {
    key: 'grant-a',
    context: context(),
    pageId: 'home',
    blocked: false,
    guarded: false,
  }
  const commit = vi.fn().mockResolvedValue(true)
  const navigate = guardWorkspaceToolNavigation(
    () => scope,
    async () => false,
    commit,
  )
  for (const target of [
    { revisionId: 'r2', pageId: 'child' },
    { revisionId: 'r1', pageId: 'folder' },
    { revisionId: 'r1', pageId: 'dup' },
  ])
    expect(await navigate(target)).toBe(false)
  scope.blocked = true
  expect(await navigate({ revisionId: 'r1', pageId: 'child' })).toBe(false)
  scope.blocked = false
  scope.guarded = true
  expect(await navigate({ revisionId: 'r1', pageId: 'child' })).toBe(false)
  expect(commit).not.toHaveBeenCalled()
})
it('requires committed current-page identity, and preserves same-page runtime state', async () => {
  const scope: WorkspaceNavigationScope = {
    key: 'actor-a',
    context: context(),
    pageId: 'home',
    blocked: false,
    guarded: false,
  }
  const commit = vi.fn(async ({ pageId }) => {
    scope.pageId = pageId
    return true
  })
  const navigate = guardWorkspaceToolNavigation(
    () => scope,
    async () => true,
    commit,
  )
  expect(await navigate({ revisionId: 'r1', pageId: 'home' })).toBe(true)
  expect(commit).not.toHaveBeenCalled()
  expect(await navigate({ revisionId: 'r1', pageId: 'child' })).toBe(true)
  commit.mockImplementationOnce(async () => false)
  expect(await navigate({ revisionId: 'r1', pageId: 'home' })).toBe(false)
})
