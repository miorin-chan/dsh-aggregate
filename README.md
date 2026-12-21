# @miorin/dsh-aggregate

> [!WARNING]
> **Retired & Archived (2026-12-21).** Static secondary Atlas aggregate bundles have been retired in favor of standalone `@miorin/dsh-*` leaf plugins managed on demand by [**@miorin/dsh-atlas-atlas**](https://github.com/miorin-chan/dsh-atlas-atlas) and [**@miorin/dsh-atlas-profile**](https://github.com/miorin-chan/dsh-atlas-profile). This tooling and runtime package is archived and no longer maintained.

Shared TypeScript runtime and manifest generator for DeepSeek Harness aggregate plugin bundles.

Each aggregate plugin repository stays a standard TypeScript plugin with thin generated entries
under `src/host/index.ts` and `src/client/index.ts`, backed by `@miorin/dsh-aggregate/client`,
while its browser script is built at package time using `scripts/build.mjs`.

## Usage

```sh
dsh-aggregate generate .
dsh-aggregate check .
dsh-aggregate verify-release .
```

See [README.zh.md](README.zh.md) for the Chinese overview.
