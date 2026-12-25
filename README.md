# Dawn Community

简体中文 | [English](README.en.md)

本地优先的 macOS 个人与开发者助手。Swift 负责原生桌面窗口、菜单栏常驻、钥匙串与系统代理，Node.js 22 标准库负责对话、记忆、待办、定时任务、本地智能体调度与 GitHub 协作——零重型运行时依赖，所有数据留在你的本机。

![Dawn Community 主界面预览](docs/preview.png)

## 核心能力

- **多模型流式对话**：支持 OpenAI、Gemini、百炼、DeepSeek、LM Studio 及本地兼容接口；独立会话、全局与会话级系统提示词、会话级模型记忆、重新生成、Markdown 导出、单轮图片与文本附件、调用诊断与可选故障切换。
- **长期记忆、待办与自然语言计划**：按相关性召回记忆、支持置顶与停用；待办自动推荐优先级；本地解析「明天下午2点 查收材料」「工作日 09:00 站会」「每月15日 10:00 报销」「in 10 minutes rest」等自然语言定时任务，支持失败重试与重启恢复。
- **隔离副本的智能体任务**：内置 `codex`、`claude`、`gemini` 并支持在设置中添加任意**自定义本地 CLI 智能体**（如 OpenCode、Aider）；支持指定源分支与并发排队、多轮修改、分文件查看累计差异、**导出 `.patch`**、经审批**安全导入为原仓库新分支**，以及在「数据管理」一键清理已结束副本。
- **GitHub 仓库协作**：多仓库手动或后台定时自动同步 PR/Issue、关注 Issue 变更推送与桌面通知、生成带风险与验证建议的 PR 评审草稿，并在发布评论前重新核对 PR 版本。
- **macOS 原生常驻与数据安全**：菜单栏快速输入（`⌃⌥D`）、开机自启、休眠唤醒立即补偿检查、隐私保护桌面通知；SQLite + FTS5 全文搜索、macOS 钥匙串保管凭据、每日自动备份、恢复预览与历史消息清理。

## 安装

需要 **macOS 13 (Ventura) 或更高版本**。

### 方式一：下载 Release 安装包（推荐，内置 Node 22）

前往 [GitHub Releases](https://github.com/cclouds/dawn-community/releases) 下载对应架构的 `.dmg`（Apple Silicon 选 `arm64`，Intel 选 `x86_64`），核对 `SHA256SUMS.txt` 后将 `Dawn Community.app` 拖入「应用程序」即可双击运行，无需预先安装 Node.js 或 Xcode Command Line Tools。

> 提示：社区发行版当前使用本地临时签名（ad-hoc signing），未做 Apple Developer 公证。首次打开若被 macOS 拦截，可在「系统设置 → 隐私与安全性」中选择「仍要打开」，或执行 `xattr -dr com.apple.quarantine "/Applications/Dawn Community.app"`。

### 方式二：Homebrew Cask

```sh
brew install --cask cclouds/tap/dawn-community
```

### 方式三：从源码构建

需要 macOS 13+、Xcode Command Line Tools、Git 和 Node.js 22.19+：

```sh
npm ci
npm start
```

调试网页端可直接执行 `npm run web`，在浏览器打开其输出的本机临时链接（含会话凭据，请勿分享）。构建可移植 `.dmg` 安装包可执行 `npm run release`。

## 快速上手

1. 首次启动可直接在「待我处理」中新建待办，或点击「连接模型」填写模型 ID 与 API Key，并在「设置」中测试连接。
2. 关闭窗口后应用继续在后台常驻，点击 Dock 或菜单栏日出图标重新打开；可在菜单栏开启「登录时启动」与「桌面通知」，通过菜单或 `⌘Q` 完全退出。
3. 模型可独立配置直连、系统代理、HTTP 或 SOCKS5 代理（代理设置仅影响模型请求）。

## 接入本地智能体 CLI

应用会自动从 `PATH` 查找 `codex`、`claude`、`gemini`，也支持在项目目录私有安装（各 CLI 需单独完成登录认证）：

```sh
npm install --prefix .tools @openai/codex @anthropic-ai/claude-code @google/gemini-cli
npm start
```

> 仅对可信仓库派发任务。副本只隔离工作目录，CLI 仍继承当前用户的系统权限与网络配置。

## 本机数据与隐私

- 数据目录：`~/Library/Application Support/Dawn Community/`（可用环境变量 `COMMUNITY_HOME` 指定隔离目录）。
- 凭据：模型 API Key 与 GitHub Token 保存在本机 macOS 钥匙串中，不写入 SQLite 或导出备份。
- 数据库与备份：`community.sqlite` 权限为 `0600`（未加密），导出备份为明文 JSON，请妥善保管。
- 更多安全边界请参阅 [SECURITY.md](SECURITY.md)。

## 验证与开发

```sh
npm ci
npx playwright install chromium
npm run build
npm test
npm run ui
LIVE_GITHUB=1 npm run ui
```

- 功能清单与验收说明：[docs/features.md](docs/features.md)
- 版本变更记录：[CHANGELOG.md](CHANGELOG.md)
- 参与贡献：[CONTRIBUTING.md](CONTRIBUTING.md)
- 开源协议：[MIT License](LICENSE)
