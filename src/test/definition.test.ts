// Integration tests against ../rtk-query-playground (opened as the workspace by .vscode-test.mjs).
import * as assert from "assert"
import * as path from "path"

import * as vscode from "vscode"

type Def = vscode.Location | vscode.LocationLink

const root = () => {
  const folder = vscode.workspace.workspaceFolders?.[0]
  if (!folder) {
    throw new Error("Open ../rtk-query-playground as the test workspace")
  }
  return folder.uri
}

async function definitionsAt(file: string, needle: string): Promise<string[]> {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root(), file))
  await vscode.window.showTextDocument(doc)
  const index = doc.getText().indexOf(needle)
  assert.ok(index >= 0, `"${needle}" not found in ${file}`)
  // Put the cursor inside the hook name (skipping e.g. a leading "api.")
  const position = doc.positionAt(index + needle.indexOf("use") + 1)
  // The TypeScript server needs a while to load the project on first use.
  for (let attempt = 0; attempt < 60; attempt++) {
    const defs = await vscode.commands.executeCommand<Def[] | undefined>(
      "vscode.executeDefinitionProvider",
      doc.uri,
      position,
    )
    if (defs && defs.length > 0) {
      return dedupe(defs.map(describe))
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  return []
}

function describe(def: Def): string {
  const uri = "targetUri" in def ? def.targetUri : def.uri
  const range = "targetUri" in def ? (def.targetSelectionRange ?? def.targetRange) : def.range
  return `${path.relative(root().fsPath, uri.fsPath)}:${range.start.line + 1}`
}

// VS Code merges identical locations before showing them, so we do too.
const dedupe = (items: string[]) => [...new Set(items)]

const COMPONENTS = "src/components"

// Set by the "tsgo" profile in .vscode-test.mjs. With TypeScript 7 the tsserver plugin can't load,
// so TypeScript's own answer (the hook's destructuring) is returned next to ours.
const IS_TSGO = process.env.RTK_TEST_ENGINE === "tsgo"

const cases: [file: string, needle: string, expected: string][] = [
  ["01-HappyPath.tsx", "useGetPostsQuery()", "src/api/postsApi.ts:13"],
  ["01-HappyPath.tsx", "useGetPostQuery(1)", "src/api/postsApi.ts:17"],
  ["01-HappyPath.tsx", "useLazyGetPostsQuery()", "src/api/postsApi.ts:13"],
  ["01-HappyPath.tsx", "useAddPostMutation()", "src/api/postsApi.ts:21"],
  ["02-ImportStyles.tsx", "useGetTodosQuery()", "src/api/todosApi.ts:7"],
  ["02-ImportStyles.tsx", "api.useGetPostQuery", "src/api/postsApi.ts:17"],
  ["03-TrickyNames.tsx", "useSearchUsersQuery('a')", "src/api/trickyApi.ts:43"],
  ["03-TrickyNames.tsx", "useGetUserSettingsQuery(1)", "src/api/trickyApi.ts:51"],
]

suite("Go to definition on RTK Query hooks", () => {
  for (const [file, needle, expected] of cases) {
    test(`${file}: ${needle}`, async () => {
      const defs = await definitionsAt(`${COMPONENTS}/${file}`, needle)
      if (IS_TSGO) {
        assert.strictEqual(defs[0], expected, `got ${defs.join(", ")}`)
      } else {
        assert.deepStrictEqual(defs, [expected])
      }
    }).timeout(90_000)
  }

  test("non-RTK hooks are left alone", async () => {
    const defs = await definitionsAt(`${COMPONENTS}/05-NotRtk.tsx`, "useDebouncedMutation((")
    assert.deepStrictEqual(defs, ["src/hooks/useSearchQuery.ts:11"])
  }).timeout(90_000)
})
