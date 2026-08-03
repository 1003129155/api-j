# api-J Agent

api-J Agent 是 api-J 的 IDE 扩展。当前版本只在本机分析 Spring Controller，
展示接口列表并生成接口文档，不上传源码、接口定义或凭据到第三方服务。

## 当前能力

- 扫描工作区中的 Spring Controller。
- 通过纯文件系统分析核心生成稳定接口模型和 OpenAPI 3.0.1。
- 支持 `@PatchMapping`、请求 Header、路径参数、请求体和常用 DTO Schema。
- 单个 Java 文件语法错误不会中断项目分析，并返回错误码和源码位置。
- 将分析结果转换为 OpenCollection YAML，并在写入前生成可审查同步计划。
- 重复同步零文本变化；人工断言可保留，同字段冲突、orphan 和过期计划受到保护。
- 提供 IDE 内同步预览、逐项冲突决策和最终写入确认；冲突可选择保留本地或采用生成内容。
- 展示并搜索接口路径、HTTP 方法、描述和分组。
- 从接口列表跳转到 Java 源码。
- 在只读 Webview 中展示生成的接口文档。
- 提供 7 个本地 stdio MCP 工具：Spring 分析、同步预览、应用并生成测试、统一 Runner 和脱敏报告。
- 只允许 MCP 访问用户在 IDE 中明确授权的工作区，工作区外路径会被拒绝。
- VS Code 通过官方 MCP Provider API 自动注册；Kiro 在一次确认后定向合并用户级 `mcp.json`。
- VSIX 内含独立 `api-j-cli.exe`，同时提供 IDE 终端命令和 stdio MCP，不依赖全局 Node.js。
- CLI 目录只加入新建的 IDE 集成终端 PATH，不修改 Windows 全局 PATH。
- MCP 和 CLI 直接使用同一个无窗口本地 Runner，不启动 Electron、桌面 Bridge 或后台 GUI。
- AI 生成测试经过本地校验后直接写入正式 OpenCollection YAML，不再需要二次草稿审批。
- 生成测试来源记录写入 `.api-testing/generated-tests`，报告写入 `.api-testing/reports`；旧草稿目录仅保留只读迁移兼容。
- 生成测试支持状态码、JSON Schema、必填字段、边界和鉴权失败断言；Prompt 和明文凭据字段会被拒绝。
- 生成内容支持 `zh-CN`、`en-US`、`ja-JP`。项目语言保存在 `.api-testing/project.json`；源码注释保持原文，缺少注释的接口名和缺少描述的断言按项目语言生成。
- 内含 `skills/api-j-test-workflow`，规定分析、计划、同步并生成、执行和脱敏报告流程。

扩展不包含第三方 API 平台上传、云 Runner 或通用 Shell。

## 构建

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run verify:cli
npm.cmd run verify:mcp
npm.cmd run package:vsix
```

构建产物为 `api-j-win32-x64.vsix`。`verify:cli` 验证无窗口分析、同步和真实 HTTP
执行；`verify:mcp` 启动同一个 CLI 的 `mcp` 子命令，执行 T01 → T02 → T03
完整链路并检查 7 个 MCP 工具。分析器测试读取 `api-j-integration/fixtures`
下的 Spring 工程。

安装扩展并新建 IDE 终端后可直接运行：

```powershell
api-j-cli analyze --project . --locale zh-CN --json
api-j-cli sync --project . --collection api-tests --locale zh-CN --apply --json
api-j-cli run --collection api-tests --request requests/get-users.yml --environment local --json
```

`--locale` 支持 `zh-CN`、`en-US`、`ja-JP`。首次同步后可以省略，CLI 和 MCP 会继续读取项目中保存的语言。切换语言不会翻译 Java 标识、URL、参数名或 JSON 字段名。

扩展设置 `apiJ.locale` 控制生成到项目中的内容语言；扩展界面跟随 VS Code/Kiro 的显示语言。界面支持简体中文、英语和日语，其他显示语言回退到英语。

桌面端是单独的可选便携客户端，不在 VSIX 内，也不是 CLI/MCP 的运行依赖。

## 隐私边界

分析、同步和测试生成工具不发起网络请求，也不在工作区中保存 API Key。Runner 只访问
用户选择的测试目标。分析输入仅来自用户明确授权工作区中的 Java 源文件；MCP 返回
摘要、本地资源路径和脱敏运行结果，不返回完整源码。
