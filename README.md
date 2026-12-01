# Deepdian Agent

**让笔记里的知识，真正为你所用。**

[简体中文](README.md) · [English](README.en.md) · [官网](https://deepdian.rrecurengine.com) · [下载插件](https://github.com/recurengine/wisp/releases/latest)

<img src="assets/deepdian-logo.png" alt="Deepdian Agent 鲸鱼标志" width="160">

Deepdian Agent 是你的 Obsidian 知识库助手。在电脑和手机上，用自然语言查找笔记、串联资料、整理任务，把对话中的想法保存成自己的文章。

可以登录使用 Deepdian 会员服务，也可以在 **BYOK** 中配置自己的模型。账户与自备密钥分开管理。

## 看它怎么做

一句话，把会议记录整理为可执行的行动表：**读取笔记 → 确认写入 → 保存并打开**。

<img src="assets/deepdian-demo.gif" alt="真实桌面操作：Deepdian 读取会议、请求写入确认并生成本地行动表" width="100%">

[查看清晰版演示视频](assets/deepdian-demo.mp4)

演示使用 1.2.0 客户端、测试环境与虚构笔记。视频经过剪辑与加速，省略等待时间；笔记检索、写入确认和保存均为真实操作。

### 从会议到行动

<img src="assets/deepdian-desktop.png" alt="Deepdian 将会议待办整理为带来源链接的本地行动表，并展示执行记录" width="100%">

### 记得内容，就能找回笔记

“找一下我最近一次做三文鱼的日记。”无需记住文件名，助手查找内容并打开对应笔记。

<img src="assets/deepdian-search.png" alt="用自然语言检索生活日记，并打开正确的本地笔记" width="100%">

## 你可以用它做什么

| 你想做的事 | Deepdian 可以帮你 |
| --- | --- |
| 找回一条记忆 | 搜索全文、最近笔记、链接与元数据，打开目标笔记 |
| 理清一个项目 | 读取相关资料，汇总进展、分歧、待办和来源 |
| 把讨论变成行动 | 提取任务、负责人和截止时间，创建或更新笔记 |
| 整理知识库 | 查找附件及引用，复制、移动文件，定位目录树 |
| 随手记下想法 | 语音转写、图片附件，以及多个持久会话 |
| 补充外部信息 | 联网搜索；整理小红书、抖音链接中的可获取内容 |

修改知识库的操作会请求确认。媒体下载显示进度，并遵守服务器配置的设备大小限制；下载地址不直接暴露在对话中。

## 两种使用方式

### 登录使用会员服务

在 **设置 → Deepdian Agent → 账户** 中使用邮箱验证码登录。符合试用条件的新账户会自动开启试用，具体方案与权益以[官网](https://deepdian.rrecurengine.com/pricing)为准。

会员统一提供 AI 对话、语音转写、联网搜索和内容整理技能，无需分别配置服务商。插件内可查看会员状态、剩余额度百分比与订阅记录，并购买会员。

### 使用自己的模型（BYOK）

在 **BYOK** 标签中选择服务商，填写模型、接口地址和密钥并保存。支持 Claude Messages API 和 OpenAI 兼容接口；语音与联网搜索也可分别配置。

- 密钥保存在 Obsidian SecretStorage，不写入插件的 `data.json`。
- 使用识图需要模型本身支持图片输入。
- 会员托管与 BYOK 的费用、服务条款分别由对应服务商决定。

## 安装

需要 **Obsidian 1.13.0 或更新版本**，支持桌面端与移动端。

### 社区插件

打开 **设置 → 第三方插件 → 社区插件 → 浏览**，搜索 **Deepdian Agent**。社区目录若仍显示原名称，请搜索 **Wisp**，并确认仓库为 `recurengine/wisp`，安装后启用。

### 手动安装

从 [GitHub Releases](https://github.com/recurengine/wisp/releases/latest) 下载 `main.js`、`manifest.json` 和 `styles.css`，放到：

```text
<你的知识库>/.obsidian/plugins/wisp/
```

重新加载插件并启用 **Deepdian Agent**。插件 ID 保持 `wisp`，从旧版本更新无需更换目录。

[查看安装指南](https://deepdian.rrecurengine.com/guide)

## 使用小技巧

- 先打开一篇笔记，再问“把当前笔记整理成行动清单”。
- 用 **Ctrl / Command + Enter** 发送消息。
- 不同项目使用独立会话，方便保留上下文。
- 在“关于”标签中扫码联系官方；截图或分享诊断信息前请检查隐私内容。

## 数据与隐私

笔记保存在自己的知识库。回答需要的笔记片段会发送给所选模型或 Deepdian 托管服务；语音、联网搜索和内容整理会按所用功能请求相应服务。请勿将插件理解为完全离线工具。

本项目没有笔记后台同步或遥测功能。诊断信息会对常见密钥和令牌脱敏，分享前仍应自行检查。

跨设备同步可配合 [PickPen](https://www.pickpen.net/) 使用；同步由 PickPen 独立提供。

## 开发

生产插件使用 Obsidian API 和浏览器 API，无需本地服务器或桌面 CLI。开发环境使用 Node.js 18+。

```bash
git clone https://github.com/recurengine/wisp.git
cd wisp
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

持续构建使用 `npm run dev`。正式包通过 `npm run check:release` 检查公开配置和敏感信息。发布使用 `./scripts/release.sh <版本号>`，它会验证、构建、提交所有未忽略改动，并推送分支、标签和 Release；运行前请审阅工作区。

普通 HTTP 使用 Obsidian `requestUrl`；托管 SSE 和媒体下载因需要增量读取与取消，使用仅限受控端点的浏览器流式传输。运行时不引入 Node.js 或 Electron API。

- [会员集成说明](docs/membership-integration.md)
- [测试说明](docs/TESTING.md)
- [参与贡献](CONTRIBUTING.md) · [安全反馈](SECURITY.md)

## 许可

[MIT License](LICENSE)
