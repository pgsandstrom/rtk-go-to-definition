import * as vscode from 'vscode'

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

type EndpointKind = 'query' | 'mutation' | 'infiniteQuery'

export class RtkReferenceProvider implements vscode.ReferenceProvider {
  async provideReferences(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.ReferenceContext,
    token: vscode.CancellationToken,
  ): Promise<vscode.Location[] | undefined> {
    const endpoint = findEndpointAt(document, position)
    if (!endpoint) {
      return undefined
    }

    const locations: vscode.Location[] = []
    for (const hook of hookNames(endpoint.name, endpoint.kind)) {
      for (const declaration of await findDeclarations(hook)) {
        if (token.isCancellationRequested) {
          return undefined
        }
        const references = await vscode.commands.executeCommand<vscode.Location[] | undefined>(
          'vscode.executeReferenceProvider',
          declaration.uri,
          declaration.range.start,
        )
        for (const reference of references ?? []) {
          const isDeclaration = reference.range.contains(declaration.range.start)
          if (context.includeDeclaration || !isDeclaration) {
            locations.push(reference)
          }
        }
      }
    }
    return locations
  }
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
    case 'query':
      return [`use${base}Query`, `useLazy${base}Query`]
    case 'mutation':
      return [`use${base}Mutation`]
    case 'infiniteQuery':
      return [`use${base}InfiniteQuery`]
  }
}

// Where a hook is declared, typically `export const { useFooQuery } = api`.
async function findDeclarations(hook: string): Promise<vscode.Location[]> {
  const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>(
    'vscode.executeWorkspaceSymbolProvider',
    hook,
  )
  return (symbols ?? []).filter((symbol) => symbol.name === hook).map((symbol) => symbol.location)
}
