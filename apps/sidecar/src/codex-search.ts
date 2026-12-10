// Where the sidecar entry's app-server read looks for a `codex` binary
// (#801, ADR-0152 §5): settings.json's `codexBinary` when set, else `PATH`,
// then the known install locations (`@maxprice/usage-core/codex-binary`).
//
// The one seam is build-time, as the Headless client's is
// (`apps/cli/src/codex-search.ts`). A harness's spawn of the entry (`bun
// --define`, as scripts/acceptance/sidecar-process.ts's spawns do) replaces
// this identifier with {path, known} JSON, the only places it then searches,
// so no test or rig ever finds and starts a real Codex. The production build
// (scripts/build-binaries.ts) defines it as `undefined`, so the lookup folds
// away and the binary searches the machine; so does `tauri dev`, whose
// binaries that script builds. Keep this file small: Bun's runtime
// transpiler cache keeps only large files, so a define from source always
// reaches this one.
declare const MAXPRICE_TEST_CODEX_SEARCH: { path: string[]; known: string[] } | undefined;

export const CODEX_SEARCH: { path: string[]; known: string[] } | undefined =
  typeof MAXPRICE_TEST_CODEX_SEARCH === "undefined" ? undefined : MAXPRICE_TEST_CODEX_SEARCH;
