# AGENTS.local

本仓库维护 `@miorin/dsh-aggregate`，
为 DeepSeek Harness 聚合插件包提供共享的 TypeScript 客户端/宿主运行时与清单生成器（`dsh-aggregate` CLI）。

## 文档分工

- [DESIGN.md](DESIGN.md) 是本包的设计入口，记录定位、要解决的问题、目标体验、边界与可观察的成功标准；
  修改对外行为或生成规则前先阅读它，成功标准只描述预期目标，不标为已实现或已通过。
- [README.md](README.md) 与 [README.zh.md](README.zh.md) 是面向维护者与消费方的安装和命令行使用说明。
- [CHANGELOG.md](CHANGELOG.md) 按版本记录改动；进度、排期与调试记录留在任务记录，
  任务收尾前将已确认的长期设计决定写回 [DESIGN.md](DESIGN.md) 并在任务记录中留链接。

## 开发与校验

- 安装依赖：`pnpm install --frozen-lockfile --ignore-scripts`
- 构建编译：`npm run build`（编译 `dist/runtime/*.{js,d.ts}` 与自包含 `dist/cli.mjs`）
- 完整检查：`npm run check`（包含 `build`、`tsc`、`node --test` 与产物一致性检查）
- 发布产物仅包含 `dist/`、文档与许可证；`dist/runtime/*.d.ts` 不得向消费端泄漏 `react` 或 `@deepseek-ai/*` 环境声明。
- 修改文档后按通用规则保持段落围绕 90–120 字符换行。
- 保持 [AGENTS.md](AGENTS.md) 与工作区模板同步。
