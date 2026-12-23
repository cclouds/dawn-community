# Dawn Community

本地优先的 macOS 个人助手。Swift 负责应用窗口和系统代理，Node.js 负责对话、任务和 GitHub 接入。运行时使用系统框架和 Node.js 标准库。

## 开始

需要 macOS、Xcode Command Line Tools、Git 和 Node.js 22.19 或更高版本。从项目根目录启动。

```sh
npm ci
npm start
```

生成的 `build/Dawn Community.app` 使用构建机的 Node 路径。安装位置变化后请重新构建。关闭窗口会结束社区版后台。调试时可单独执行 `npm run web`，在本机浏览器打开它输出的临时链接。链接含会话凭据，请勿分享。

首次使用可直接在「待我处理」中新建待办。点击「连接模型」，选择 OpenAI、Gemini、百炼或本地兼容接口，按账号实际权限填写模型 ID 和 Key。在「设置」中测试连接。模型可独立配置直连、系统代理、HTTP 或 SOCKS5 代理。代理设置只影响模型请求。

## 四个入口

- **V0.1** 主会话支持流式回复、停止生成、切换模型和清空历史。模型请求带最近 16 条用户与助手消息。设置中可分别管理智能体执行、PR 交给模型、GitHub 评论和定时任务权限。
- **V0.2** 从消息保存长期记忆或创建待办。手动维护记忆，普通聊天最多使用最近 30 条启用记录和 6000 字符。定时任务支持单次、每日、每周，本机时区，结果进入主会话。窗口关闭时暂停，下次启动每个错过的计划补一次。
- **V0.3** 从待办或「智能体任务」选择本地仓库和已登录的 CLI。每次执行克隆仓库 HEAD 并移除 origin，保留独立副本。任务最长一小时，可取消和重新派发。主会话接收结果，验收会完成关联待办。变更由用户从副本取回，验收不合入代码。
- **V0.4** 在 GitHub 页输入 owner/repo。按需同步开放的 PR 和 Issue，支持转待办、派任务、生成 PR 评审草稿和发布普通评审评论。评论发布前重新核对 PR 版本。公开只读无需 Token，私有仓库和发布需在设置中单独授权。

## 智能体

从 PATH 查找 codex、claude、gemini，也支持本项目私有的可选安装。各 CLI 需要自己的认证。只安装想用的包即可。

```sh
npm install --prefix .tools @openai/codex @anthropic-ai/claude-code @google/gemini-cli
npm start
```

只选择可信仓库。副本只隔离工作目录，CLI 继承当前用户的系统权限、环境和工具配置，可能读取额外文件或向其服务商传输代码。代码量较大时克隆需要额外空间。重新派发从原仓库当前 HEAD 开始。

## 本机数据

数据目录为 `~/Library/Application Support/Dawn Community/`。个人数据文件 community.json 包含对话、记忆、任务、评审、Key 和 Token，权限为 0600，未加密。jobs/ 存储任务副本，按需手工清理。请勿上传或共享该目录。用 COMMUNITY_HOME 可以指定独立测试目录。同一目录只允许一个服务进程运行。无开机自启、系统代理修改或自动导入。

普通模型对话、模型定时任务和 PR 智能评审会把相应输入交给选择的模型。GitHub 评审只取前 100 个文件和最多 60000 字符的完整文件补丁，界面提示跳过数。Issue 接口每次读取 50 条并排除 PR。使用结果时留意覆盖范围。

## 验证

```sh
npm ci
npx playwright install chromium
npm run build
npm test
npm run ui
LIVE_GITHUB=1 npm run ui
```

[功能地图](docs/features.md) 说明验证范围。界面用例会输出临时证据目录。测试使用隔离数据和临时仓库，最后一条命令额外访问公开的 nodejs/node。发布评论的测试只使用本地 HTTP 服务。
