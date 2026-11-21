import * as vscode from "vscode"

// "Find/Peek References" on an endpoint key, e.g. `deletePost: builder.mutation(...)`.
//
// TypeScript can't link `deletePost` to `useDeletePostMutation`: RTK builds the hook names with
// template literal types. So by default References on an endpoint key only finds the key itself.
// This provider derives the hook names, finds where they're declared (workspace symbol search,
// so hooks exported from another file work too) and returns the references to those hooks.
// Only the VS Code API is used, so it works with both TS <= 6 and TS 7.

const IDENTIFIER = /[A-Za-z_$][A-Za-z0-9_$]*/

// What may follow an endpoint name: optional closing quote/bracket ('foo': and ['foo']:), the
// colon, then `<anything>.query|mutation|infiniteQuery` (the builder parameter can be named
// anything). Newlines are allowed between the parts.
const ENDPOINT_SUFFIX = /^['"`]?\]?\s*:\s*[A-Za-z_$][\w$]*\s*\.\s*(query|mutation|infiniteQuery)\b/

type EndpointKind = "query" | "mutation" | "infiniteQuery"

export class RtkReferenceProvider implements vscode.ReferenceProvider {
  async provideReferences(
    document: vscode.TextDocument,
    position: vscode.Position,
    _context: vscode.ReferenceContext,
    token: vscode.CancellationToken,
  ): Promise<vscode.Location[] | undefined> {
    const endpoint = findEndpointAt(document, position)
    if (!endpoint) {
      return undefined
    }

    // Not technically "all references": we only return places where a hook is called, and skip
    // imports, re-exports and the `export const { useFooQuery } = api` destructuring.
    // (That makes context.includeDeclaration irrelevant: the declaration is never a call.)
    const calls = new Map<string, vscode.Location>()
    const visited = new Set<string>()
    const pending = await Promise.all(hookNames(endpoint.name, endpoint.kind).map(findDeclarations))
    const queue = pending.flat()

    while (queue.length > 0) {
      const start = queue.shift()
      if (!start || token.isCancellationRequested) {
        break
      }
      const startKey = locationKey(start)
      if (visited.has(startKey)) {
        continue
      }
      visited.add(startKey)

      const references = await vscode.commands.executeCommand<vscode.Location[] | undefined>(
        "vscode.executeReferenceProvider",
        start.uri,
        start.range.start,
      )
      for (const reference of references ?? []) {
        const usage = await classify(reference)
        if (usage.kind === "call") {
          calls.set(locationKey(reference), reference)
        } else if (usage.kind === "alias") {
          // `import { useFooQuery as useFoo }`: follow the alias to find `useFoo()` calls
          queue.push(usage.alias)
        }
      }
    }

    return token.isCancellationRequested ? undefined : [...calls.values()]
  }
}

const locationKey = (location: vscode.Location) =>
  `${location.uri.toString()}#${location.range.start.line}:${location.range.start.character}`

// After the hook name: optional whitespace, then `(` or explicit generics `<`
const CALL_SUFFIX = /^\s*[(<]/
// After the hook name in an import or export specifier: `as theAlias`
const ALIAS_SUFFIX = /^(\s+as\s+)([A-Za-z_$][\w$]*)/

type Usage = { kind: "call" } | { kind: "alias"; alias: vscode.Location } | { kind: "other" }

async function classify(reference: vscode.Location): Promise<Usage> {
  const document = await vscode.workspace.openTextDocument(reference.uri)
  const end = document.offsetAt(reference.range.end)
  const after = document.getText().slice(end, end + 200)
  if (CALL_SUFFIX.test(after)) {
    return { kind: "call" }
  }
  const alias = ALIAS_SUFFIX.exec(after)
  if (alias) {
    const aliasStart = document.positionAt(end + alias[1].length)
    const aliasRange = new vscode.Range(aliasStart, aliasStart.translate(0, alias[2].length))
    return { kind: "alias", alias: new vscode.Location(reference.uri, aliasRange) }
  }
  return { kind: "other" }
}

export function findEndpointAt(
  document: vscode.TextDocument,
  position: vscode.Position,
): { name: string; kind: EndpointKind } | undefined {
  const range = document.getWordRangeAtPosition(position, IDENTIFIER)
  if (!range) {
    return undefined
  }
  const end = document.offsetAt(range.end)
  const after = document.getText().slice(end, end + 200)
  const match = ENDPOINT_SUFFIX.exec(after)
  if (!match) {
    return undefined
  }
  return { name: document.getText(range), kind: match[1] as EndpointKind }
}

// The hook names RTK Query generates for an endpoint.
export function hookNames(endpoint: string, kind: EndpointKind): string[] {
  const base = endpoint.charAt(0).toUpperCase() + endpoint.slice(1)
  switch (kind) {
    case "query":
      return [`use${base}Query`, `useLazy${base}Query`]
    case "mutation":
      return [`use${base}Mutation`]
    case "infiniteQuery":
      return [`use${base}InfiniteQuery`]
  }
}

// Where a hook is declared, typically `export const { useFooQuery } = api`.
async function findDeclarations(hook: string): Promise<vscode.Location[]> {
  const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>(
    "vscode.executeWorkspaceSymbolProvider",
    hook,
  )
  return (symbols ?? []).filter((symbol) => symbol.name === hook).map((symbol) => symbol.location)
}
