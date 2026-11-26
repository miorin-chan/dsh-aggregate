# @miorin/dsh-aggregate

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
