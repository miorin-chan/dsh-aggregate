# @miorin/dsh-aggregate

> [!WARNING]
> **已退役并归档（2026-12-21）。** 静态次级 Atlas 聚合包已全面退场，改由 [**@miorin/dsh-atlas-atlas**](https://github.com/miorin-chan/dsh-atlas-atlas) 与 [**@miorin/dsh-atlas-profile**](https://github.com/miorin-chan/dsh-atlas-profile) 按需管理独立的 `@miorin/dsh-*` 插件。本聚合运行时与生成工具包同步归档，不再维护。

DeepSeek Harness 聚合插件包的共享 TypeScript 运行时与清单生成器（`dsh-aggregate` CLI）。

通过将公共设置面板提取、原生 `Modal`/`Button` 恢复默认操作以及 `SlotFactory` 控制器抽取为独立包，
各 Atlas 聚合包只需维护声明文件 `aggregate.yml` 与极薄的生成源码入口 `src/host/index.ts`、`src/client/index.ts`，
构建与发包流程与标准 TypeScript 插件完全一致。

## 导出入口

- `@miorin/dsh-aggregate/client`：提供 `createAggregateClient({ bundleName, members, defaults })`。
- `@miorin/dsh-aggregate/controller`：纯逻辑控制器与状态辅助函数。
- `@miorin/dsh-aggregate/host`：提供轻量宿主辅助函数 `createAggregateHost(bundleName)`。
- `dsh-aggregate`（CLI）：`generate`、`check`、`verify-release`。
