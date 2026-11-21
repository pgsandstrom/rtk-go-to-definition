# TODO

## TypeScript 7 (native Go port)

### Where we are (November 2026)

- The extension has two mechanisms for go-to-definition:
  1. **tsserver plugin** (`my-plugin/`): rewrites TypeScript's own definition result. Only works with
     the JavaScript tsserver, i.e. **TypeScript ≤ 6**. TS 7 has no plugin API.
  2. **VS Code `DefinitionProvider`** (`src/extension.ts`): asks VS Code for the normal definition and
     searches that file for the endpoint key. Works with **any** TypeScript engine.
- **TS ≤ 6:** both return the same location and VS Code merges them, so F12 jumps straight to the endpoint.
- **TS 7:** only the provider works, and TypeScript's own result (the `export const { useFooQuery } = api`
  line) is still returned too. F12 shows a **two-item peek list** with the endpoint first, not a direct jump.
- VS Code 1.147 still bundles TS 6.0.3. TS 7 is opt-in through the
  [TypeScript 7 extension](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview),
  which makes itself the default as soon as it's installed. Some users are already on TS 7.
- At the 7.0 launch (2026-07-08) Microsoft said built-in VS Code support would ship "in the coming
  weeks". That hasn't happened yet. The likely blocker is language server plugins (Vue, Svelte, Angular,
  Astro, MDX all still need TS 6). Microsoft says TS 7.1 will ship "a new (and different) API".
  Guess: built-in default in H1 2027 at the earliest.
  - https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
  - https://code.visualstudio.com/blogs/2026/06/26/iterating-faster-with-ts-7

### Things to watch

- [ ] **The TS 7.1 API.** Check whether it allows intercepting go-to-definition the way the tsserver
      plugin does today. If so, port `my-plugin` to it and TS 7 users get the direct jump back.
- [ ] **VS Code release notes:** TS 7 becoming the built-in default is the signal to start dropping TS ≤ 6.
      Users can still go back with "Disable TypeScript 7 Language Server", so decide whether we
      still care about them.

### Decide: TS 7 peek list vs direct jump

Two options to get a direct jump on TS 7 without the plugin:

1. Contribute `configurationDefaults` with `editor.gotoLocation.multipleDefinitions: "goto"` for
   `[typescript]` and `[typescriptreact]`. Fixes F12 and Ctrl+Click (our result sorts first), but also
   changes other cases with several definitions, such as overloads. Users can override it.
2. Bind F12 to our own command that jumps straight to the endpoint. Ctrl+Click would still peek.

### When we drop TypeScript ≤ 6, delete

- [ ] `my-plugin/` (keep `util.ts` and its unit tests: move them to `src/`)
- [ ] `contributes.typescriptServerPlugins` and the `my-plugin` dependency (tarball) in `package.json`
- [ ] The `compile-and-load-plugin` script, and the tarball/caching section in `README.md`
- [ ] The `my-plugin` rules in `.vscodeignore`
- [ ] `src/my-plugin.d.ts`, and import `util.ts` directly
- [ ] The duplicated hook-name regex (`src/extension.ts` and `my-plugin/src/index.ts`)
- [ ] The `tsserver` test profile in `.vscode-test.mjs` (keep `tsgo`, or make it the only one)

## Bugs

- [ ] **Go-to-definition lands on the last letter of the endpoint name** (`getPos|t`) instead of the
      start. In `firstWholeWordIndex` (`my-plugin/src/util.ts`), `m.index` is the separator before the
      name, but the code adds the name's length. Fix: `return m.index + m[0].indexOf(m[1])`. Unit tests
      only check line numbers; make them check the exact offset.

## Go-to-definition limitations

See `../rtk-query-playground/src/components/04-KnownLimitations.tsx`.

- [ ] Infinite queries: `useGetFeedInfiniteQuery` looks for `getFeedInfinite`. Add `InfiniteQuery` to the
      hook pattern (before `Query`).
- [ ] Quoted (`'banUser':`) and computed (`['unbanUser']:`) keys are masked as strings.
- [ ] Capitalised endpoint names (`GetLegacyUser`) are searched as `getLegacyUser`.
- [ ] Hooks exported from a different file than the endpoints. The reference provider already handles
      this with workspace symbol search; the same trick could work here in reverse.
- [ ] False positives: type members (`interface Session { currentUser }`) and non-RTK hooks named like
      RTK hooks (`useSearchQuery`) can win the text search.

## Peek references on endpoints (`src/references.ts`)

Done: References on an endpoint key (e.g. `deletePost:`) lists every **call** of its generated hooks,
including through renamed imports (`useFooQuery as useFoo`) and the api object (`api.useFooQuery()`).
On purpose, imports, re-exports and the `export const { … } = api` destructuring are left out.

TypeScript's own results for the key are shown as they are, and we can't filter them: the key itself,
and property accesses like `api.endpoints.deletePost.useMutation()` / `.initiate()`.

Follow-ups:

- [ ] A hook passed around without being called (`const hook = useFooQuery`) is dropped by the
      "calls only" filter. Probably fine.
- [ ] Cost: one workspace symbol search + one reference search per generated hook (two for queries).
      Fine so far; check on a large project.
