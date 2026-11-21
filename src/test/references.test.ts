// "Find/Peek References" on an endpoint key should list the usages of its generated hooks.
// Runs against ../rtk-query-playground (see .vscode-test.mjs).
import * as assert from "assert"
import * as path from "path"

import * as vscode from "vscode"

const root = () => {
  const folder = vscode.workspace.workspaceFolders?.[0]
  if (!folder) {
    throw new Error("Open ../rtk-query-playground as the test workspace")
  }
  return folder.uri
}

async function open(file: string) {
  return vscode.workspace.openTextDocument(vscode.Uri.joinPath(root(), file))
}

// "file:line" of the first occurrence of needle
async function locate(file: string, needle: string): Promise<string> {
  const doc = await open(file)
  const index = doc.getText().indexOf(needle)
  assert.ok(index >= 0, `"${needle}" not found in ${file}`)
  return `${file}:${doc.positionAt(index).line + 1}`
}

async function referencesAt(file: string, needle: string): Promise<string[]> {
  const doc = await open(file)
  await vscode.window.showTextDocument(doc)
  const index = doc.getText().indexOf(needle)
  assert.ok(index >= 0, `"${needle}" not found in ${file}`)
  const position = doc.positionAt(index + 1)
  // Wait until the TypeScript server has loaded the project (more than the key itself is found)
  let refs: vscode.Location[] = []
  for (let attempt = 0; attempt < 60; attempt++) {
    refs =
      (await vscode.commands.executeCommand<vscode.Location[] | undefined>(
        "vscode.executeReferenceProvider",
        doc.uri,
        position,
      )) ?? []
    if (refs.length > 1) {
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  return refs.map((r) => `${path.relative(root().fsPath, r.uri.fsPath)}:${r.range.start.line + 1}`)
}

const C = "src/components"
const API = "src/api"

// For each endpoint key: the exact references expected. Besides the key itself (TypeScript's own
// result), only hook *calls* may show up: no imports, re-exports or the hook destructuring.
const cases: [file: string, key: string, usages: [file: string, needle: string][]][] = [
  [`${API}/postsApi.ts`, "deletePost:", [[`${C}/01-HappyPath.tsx`, "useDeletePostMutation()"]]],
  [
    `${API}/postsApi.ts`,
    "getPosts:",
    [
      [`${C}/01-HappyPath.tsx`, "useGetPostsQuery()"],
      [`${C}/01-HappyPath.tsx`, "useLazyGetPostsQuery()"],
      // import { useGetPostsQuery as usePosts }: the alias is followed
      [`${C}/02-ImportStyles.tsx`, "usePosts()"],
      // the hook called through the api object
      [`${C}/04-KnownLimitations.tsx`, "postsApi.useGetPostsQuery()"],
      // TypeScript's own result for the key (we don't touch it)
      [`${C}/04-KnownLimitations.tsx`, "postsApi.endpoints.getPosts.useQuery()"],
    ],
  ],
  [
    `${API}/postsApi.ts`,
    "getFeed:",
    [[`${C}/04-KnownLimitations.tsx`, "useGetFeedInfiniteQuery()"]],
  ],
  // injectEndpoints, used through the barrel file
  [`${API}/todosApi.ts`, "getTodos:", [[`${C}/02-ImportStyles.tsx`, "useGetTodosQuery()"]]],
  // hooks are exported from usersHooks.ts, not from the file with the endpoint
  [`${API}/usersApi.ts`, "getUser:", [[`${C}/04-KnownLimitations.tsx`, "useGetUserQuery(1)"]]],
  // quoted key
  [`${API}/trickyApi.ts`, "'banUser'", [[`${C}/04-KnownLimitations.tsx`, "useBanUserMutation()"]]],
]

suite("References on RTK Query endpoints", () => {
  for (const [file, key, usages] of cases) {
    test(`${path.basename(file)}: ${key}`, async () => {
      const refs = await referencesAt(file, key)
      const expected = [await locate(file, key)]
      for (const [usageFile, needle] of usages) {
        expected.push(await locate(usageFile, needle))
      }
      assert.deepStrictEqual([...refs].sort(), expected.sort())
    }).timeout(90_000)
  }

  test("ordinary identifiers are left alone", async () => {
    // TypeScript's own results (RTK's types, other APIs) are fine; we must not add hook usages
    const refs = await referencesAt(`${API}/postsApi.ts`, "reducerPath:")
    assert.deepStrictEqual(
      refs.filter((r) => r.startsWith(C)),
      [],
    )
  }).timeout(90_000)
})
