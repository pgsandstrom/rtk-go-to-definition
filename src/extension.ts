import { firstWholeWordIndex } from "my-plugin/out/util"
import * as vscode from "vscode"

import { RtkReferenceProvider } from "./references"

// Engine-independent version of the tsserver plugin in my-plugin/.
//
// The tsserver plugin only works with the JavaScript TypeScript server (TS <= 6). TypeScript 7
// (the native Go port) has no plugin API, so this DefinitionProvider does the same job through the
// VS Code API instead: ask VS Code for the normal definition (whichever TS engine answers), then
// search that file for the endpoint key.
//
// When the tsserver plugin IS active, both return the exact same location and VS Code merges the
// duplicates, so the user still gets a single jump.

// Keep in sync with the pattern in my-plugin/src/index.ts.
const HOOK_PATTERN = /^(useLazy|use)(.+?)(Query|Mutation)$/
const IDENTIFIER = /[A-Za-z_$][A-Za-z0-9_$]*/

const SELECTOR: vscode.DocumentSelector = [
  { language: "typescript" },
  { language: "typescriptreact" },
]

export function activate(ctx: vscode.ExtensionContext) {
  ctx.subscriptions.push(
    vscode.languages.registerDefinitionProvider(SELECTOR, new RtkDefinitionProvider()),
    vscode.languages.registerReferenceProvider(SELECTOR, new RtkReferenceProvider()),
  )
}

export function deactivate() {}

class RtkDefinitionProvider implements vscode.DefinitionProvider {
  // We call vscode.executeDefinitionProvider, which calls every definition provider, including
  // this one. Requests listed here are our own nested calls and must be ignored.
  private readonly inFlight = new Set<string>()

  async provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.LocationLink[] | undefined> {
    const hook = findHookAt(document, position)
    if (!hook) {
      return undefined
    }

    const key = `${document.uri.toString()}#${document.offsetAt(position)}`
    if (this.inFlight.has(key)) {
      return undefined
    }

    let normalResult: (vscode.Location | vscode.LocationLink)[] | undefined
    this.inFlight.add(key)
    try {
      normalResult = await vscode.commands.executeCommand<
        (vscode.Location | vscode.LocationLink)[] | undefined
      >("vscode.executeDefinitionProvider", document.uri, position)
    } finally {
      this.inFlight.delete(key)
    }

    const first = normalResult?.[0]
    if (token.isCancellationRequested || !first) {
      return undefined
    }

    // Same as the tsserver plugin: search the file the hook itself is defined in.
    const targetUri = "targetUri" in first ? first.targetUri : first.uri
    const target = await vscode.workspace.openTextDocument(targetUri)
    const index = firstWholeWordIndex(target.getText(), hook.endpoint)
    if (index < 0) {
      return undefined
    }

    const range = new vscode.Range(
      target.positionAt(index),
      target.positionAt(index + hook.endpoint.length),
    )
    return [
      {
        originSelectionRange: hook.range,
        targetUri,
        targetRange: range,
        targetSelectionRange: range,
      },
    ]
  }
}

function findHookAt(
  document: vscode.TextDocument,
  position: vscode.Position,
): { range: vscode.Range; endpoint: string } | undefined {
  // Also matches when the cursor is right after the identifier, e.g. on the "(" of useFooQuery(
  const range = document.getWordRangeAtPosition(position, IDENTIFIER)
  if (!range) {
    return undefined
  }
  const match = HOOK_PATTERN.exec(document.getText(range))
  const base = match?.[2]
  if (base === undefined) {
    return undefined
  }
  return { range, endpoint: base.charAt(0).toLowerCase() + base.slice(1) }
}
