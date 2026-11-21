import { defineConfig } from "@vscode/test-cli"

const shared = {
  files: "out/test/**/*.test.js",
  // A realistic RTK Query project to run go-to-definition against
  workspaceFolder: "../rtk-query-playground",
  mocha: { timeout: 120_000 },
}

export default defineConfig([
  // Default VS Code: JavaScript tsserver (TS <= 6), so the tsserver plugin is active
  // (installExtensions below shares the extensions folder, so TypeScript Go must be disabled here)
  {
    ...shared,
    label: "tsserver",
    launchArgs: ["--disable-extension", "TypeScriptTeam.native-preview"],
  },
  // TypeScript 7 (native Go port): no tsserver plugins, only the DefinitionProvider can help
  {
    ...shared,
    label: "tsgo",
    installExtensions: ["TypeScriptTeam.native-preview"],
    launchArgs: ["--user-data-dir", ".vscode-test/user-data-tsgo"],
    env: { RTK_TEST_ENGINE: "tsgo" },
  },
])
