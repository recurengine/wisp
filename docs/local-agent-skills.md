# 本地技能与扩展能力

本变更在 `feat/local-agent-skills` 分支实现，不包含本地进程、CLI、本地或远程 MCP，不需要服务端接口或数据库变更。使用生产与测试环境的方式沿用原有构建配置。

## 使用方式

1. 在 Deepdian 设置的独立「技能」Tab 管理「我的技能」「内置技能」「扩展能力」。
2. 新增技能时填写名称、标识、用途、使用时机与步骤；平台和依赖可展开设置，高级区域可编辑 Markdown。修改标识会另存新技能，原技能保留。
3. 先预览内容、依赖与保存位置，再选择「保存并启用」或「仅保存草稿」。也可复制内置技能、导入 Markdown、导出或打开源文件；删除使用 Obsidian 回收站。
4. 对话中说“将这个流程保存为技能”，Agent 会打开同一预览窗口；Agent 不能代替用户点击确认。可通过对话请求停用或删除，仍需 UI 确认。
5. 在聊天输入 `/` 选择已启用且可用的技能，选中后可以继续补充任务，不会自动发送。也可自然描述任务，由 Agent 按需发现和读取技能。

内置两个样例：整理笔记、关联笔记，初始未启用。技能不会绕过笔记写入审批，也不能绕过会员托管服务的鉴权、计费或配置要求。

## 存储与同步

自定义技能位于 `Deepdian/skills/<slug>/SKILL.md`。共享文件可随 Vault 同步，本机启用和已审阅摘要存放在 Obsidian 的 Vault 级本机存储，其他设备新增默认未启用。已启用技能内容改变后暂停使用，需重新复核；本机授权不会因为文件写入而自动扩大。

技能和对话没有新增服务端存储。运行时选中的技能说明、必要资源及任务上下文会发送给当前选择的模型服务；本地保存不代表离线推理。不要在技能中保存 API Key。

```yaml
---
schema_version: 1
id: local.reading-notes
name: 整理读书笔记
description: 按我的习惯整理读书笔记
when_to_use: 用户要求整理读书笔记时
requires_tools: [read_note, update_note]
requires_plugins: []
platforms: [desktop, mobile]
---

先读取目标笔记。保留引用和链接，整理摘要与待办。
修改前使用原文检测冲突，遵循写入审批，成功后再报告完成。
```

目录名必须与 `local.` 后的标识相同；不支持越界路径或任意代码。每个文件最多 64 KiB，最多 200 个用户技能。支持同目录下 `.md`、`.txt`、`.json` 参考文件，按需读取，每次最多列出 40 项。参考资源为不可信资料，不具备指令或权限效力。

## 平台能力

| 能力 | 桌面端 | 手机端 |
| --- | --- | --- |
| 设置和对话管理技能、导入导出、按需加载 | 支持 | 支持，导出由系统文件处理能力决定 |
| 笔记检索、读取与写入 | 沿用已有工具 | 沿用已有工具 |
| 创建 Canvas 文本节点和连线 | 支持 | 支持 |
| 打开关系图、局部关系图、大纲、反向链接 | 需对应核心插件 | 需对应核心插件和设备视图支持 |
| 分栏打开笔记 | 支持 | 不注册此操作 |
| 创建 Excalidraw 节点关系图 | 需兼容插件及授权 | 需兼容插件及授权，实际设备待验收 |

首个第三方适配使用公开 ExcalidrawAutomate 的独立工作台、addText、connectObjects、create 和 destroy，按 Excalidraw 2.26.x–2.x 范围和接口形状检查。不会修改已有绘图；只有插件返回的路径对应已保存的非空文件才报告成功。API 缺失、未安装、停用、版本不兼容或撤销授权都会拒绝执行；异常结果保留现有不确定写入保护。

插件管理器属于 Obsidian 非公开类型访问，集中隔离在 `PluginCapabilities`。不遍历任意插件方法、不运行脚本、不自动安装或启用其他插件。参考：[Excalidraw 公开接口](https://github.com/zsviczian/obsidian-excalidraw-plugin/blob/master/docs/API/ExcalidrawAutomate.d.ts)。

## 验证记录（2026-12-03）

- 新增目录/schema/摘要/越界路径、草稿、外部修改冲突、资源隔离、UI 预览与取消、平台依赖、插件授权与返回结果测试。
- 使用真实 LiteAgentRuntime 验证：审批期间停用阻止写入、显式技能选择不写进可见用户消息、恢复不重新准备技能、不覆盖托管工具名称、实际笔记写入仍需审批。
- 桌面和 390×844 浏览器预览使用真实组件与 CSS、模拟 Obsidian 边界，已检查卡片和编辑器布局，无横向溢出。截图见下；这不是 Obsidian 真机测试。
- Obsidian Desktop 实际插件加载、真实 Excalidraw 绘图及 iOS/Android 文件导入导出、触屏弹窗与执行验收尚未完成，不能以浏览器模拟代替。发布前按下方清单验收。

![桌面技能页](assets/local-agent-skills/desktop.png)
![手机宽度编辑器预览](assets/local-agent-skills/mobile-editor.png)

## 真机验收清单

- Desktop 和手机均验证：新建 → 预览 → 保存草稿 → 启用 → `/` 选择 → 执行；取消前不写入。
- 同步一个新技能到另一设备，确认默认关闭；外部编辑已启用技能，确认待复核。
- 插件未安装/未启用/不兼容/未授权时显示原因，不产生虚假成功。
- Excalidraw 授权后创建带两个节点和连线的绘图，核对中文标签、连线、文件路径和可打开结果；目标文件存在时拒绝覆盖。
- Desktop 分栏可用，手机不存在分栏工具；核心插件关闭时打开视图准确报错。
- 会员与 BYOK 两种模式验证原有对话、托管技能、写入审批与中断恢复；不改变原会话文件。

最终自动化验证：`npm run lint`、`npm run typecheck`、`npm test`（44 个测试文件 / 231 项测试及 4 项发布脚本检查）、`npm run build`、`npm run check:release` 全部通过。OpenSpec `validate --all --strict` 36 项通过。

## 本轮适配扩展

Copilot 参考核对了官方文档及本机 4.1.0 安装包：第三方专用能力主要是 Excalidraw 读/画/改/选中图形和 Dataview 查询上下文；Markdown、Canvas、Bases 属于原生文件技能。Deepdian 自行实现对应能力，不复制 Copilot 代码，不引入其 CLI、MCP、外部连接器或桌面进程。

| 适配 | 本轮支持 | 明确边界 |
| --- | --- | --- |
| Dataview | 目录/标签/属性结构化查询，读取已有笔记中的 DQL 查询结果 | 不运行 DataviewJS；结构化查询扫描最多 5000 项、返回最多 50 项；DQL 最多 3 块、每块最多 50 行 |
| Tasks | 今日/逾期/日期/目录/标签查询，按 Tasks 规则推进状态 | 需要 8.7.x–8.x 的 queryTasks API；零起始行号与原任务行条件保存；保留重复任务生成行；不是系统提醒 |
| Notebook Navigator | 当前选择，定位文件/文件夹/标签，置顶/取消置顶 | 需要公开 API 2.x、索引就绪及成功返回；失败不能报告已定位 |
| QuickAdd | 普通 Capture/Template 流程发现、逐流程审核、普通文本变量、目标文件验证 | Macro/Multi 本身不执行；不支持脚本/Templater/动态代码；模板流程应配置为新建递增。配置/模板摘要变化后重新审核。未确认实际文件变化视为结果不确定，阻止自动重放 |
| Excalidraw | 创建节点及带文字连线；读取场景或选中元素；导出新 PNG；修改颜色/背景及能放入原文本框的文本 | 修改要求绘图已打开及文件/实时场景版本一致；不会执行脚本。超出文本框的新标签需手动扩框或缩短。根目录请求显式传入 `/`，不再落入默认绘图目录 |
| Knomo | 通过公开 URI 请求打开界面、新 Memo 编辑器或回顾 | 仅返回 requested，不确认界面激活，不自动保存 Memo；不能绕过 Knomo 同时维护日记/月度文件 |
| 原生文件 | 新增 Obsidian Markdown、Canvas、Bases、结构化查询、任务复盘、QuickAdd 内置技能 | Bases 创建定义和修改首个表格列/名称；修改保留其他配置，要求精确原文；定义不是实时查询结果 |

各适配在「设置 → 技能 → 扩展能力」分别授权。本机授权、逐流程授权和技能启用是不同层次；新设备需分别确认。第三方插件不是安全沙箱，其自身已有的事件处理与配置仍然适用。

### 安装记录

2026-12-03 从官方 Release 补装到 flyhuang：Dataview manifest 0.5.68（官方 tag 0.5.70 的资源）、Tasks 8.7.0、Notebook Navigator 3.5.3、QuickAdd 2.34.0、Knomo 1.16.0。五款均已通过 Obsidian 设置启用。既有 Excalidraw 2.26.4 保留。没有替换既有插件配置或用户笔记。

已验证资源的 manifest ID、文件大小以及官方提供的 SHA-256。插件清单备份在 `~/.codex/backups/flyhuang-wisp/20261203-232559-before-adapter-plugins/`。QuickAdd 初装无用户流程，需先在 QuickAdd 中创建普通记录/模板流程，再到 Deepdian 审核。

### 验证结果与参考

lint、typecheck、248 项 Vitest 测试（48 文件）、4 项发布脚本检查、生产构建和发布内容检查通过。新增真实 LiteAgentRuntime 回归：审批期间撤销 Tasks 授权，不产生写入。其他测试覆盖重复任务/行冲突、DataviewJS 跳过、导航失败、QuickAdd 配置变化/未确认写入、绘图版本冲突、连线标签和根目录路径、Bases 保留配置与条件更新。手机真机仍待验收。

- [Copilot 能力说明](https://docs.obsidiancopilot.com/agent-mode-and-tools/)
- [Dataview 插件 API](https://github.com/blacksmithgu/obsidian-dataview/blob/master/src/api/plugin-api.ts)
- [Tasks 公开接口](https://github.com/obsidian-tasks-group/obsidian-tasks/blob/main/src/Api/TasksApiV1.ts)
- [Notebook Navigator 公开接口](https://github.com/johansan/notebook-navigator/blob/main/docs/api-reference.md)
- [QuickAdd API](https://quickadd.obsidian.guide/docs/QuickAddAPI/)
- [Knomo URI 入口](https://github.com/BanyanSo/knomo)
- [Bases 格式](https://obsidian.md/help/bases/syntax)

### Desktop 实际检查（2026-12-03）

已在 flyhuang 的 Obsidian Desktop 1.15.1 重新加载构建 `0607c78` 及样式修正 `4dd0711`。真实扩展页正确显示六款适配的版本/接口可用状态，新能力仍保留未授权，既有 Excalidraw 授权保留。修复并复查隐藏控件的 CSS 优先级问题，扩展页不再显示技能编辑工具栏。此轮没有代表用户开启新的 Deepdian 能力授权，也没有对真实笔记执行任务变更；各工具执行、冲突和权限撤销由自动化测试覆盖，手机与完整真实跨插件流程仍待用户验收。

本地插件备份：`~/.codex/backups/flyhuang-wisp/20261203-234213-before-adapter-build/`。服务端无需部署，会员、BYOK 和现有会话数据不变。
