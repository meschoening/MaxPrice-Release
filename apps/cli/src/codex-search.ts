// Where `serve`'s app-server read looks for a `codex` binary (#830, ADR-0152
// §5): settings.json's `codex-binary` when set, else `PATH`, then the known
// install locations (`@maxprice/usage-core/codex-binary`).
//
// The one seam is build-time, as `update-channel.ts`'s is. A test's spawn
// (`bun --define` from source, as test-utils' spawns do) or a rig's test
// build replaces this identifier with {path, known} JSON, the only places it
// then searches, so no test ever finds and starts a real Codex. The
// production build (scripts/build-binary.ts) defines it as `undefined`, so
// the lookup folds away and the binary searches the machine. Keep this file
// small, and the only one in src that names the identifier: Bun's runtime
// transpiler cache keeps only large files, so a define from source always
// reaches this one.
declare const MAXPRICE_TEST_CODEX_SEARCH: { path: string[]; known: string[] } | undefined;

export const CODEX_SEARCH: { path: string[]; known: string[] } | undefined =
  typeof MAXPRICE_TEST_CODEX_SEARCH === "undefined" ? undefined : MAXPRICE_TEST_CODEX_SEARCH;
