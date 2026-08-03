# Changelog

## 0.2.0

- 将 VSIX 重构为 CLI-first 主产品，内置单一 `api-j-cli.exe`。
- MCP 与 CLI 直接使用无窗口本地 Runner，移除 Desktop Bridge、Named Pipe 和凭据生命周期。
- 桌面端从 VSIX 移出，保留为读取同一 Collection 的可选客户端。
- 生成中间状态和报告收敛到项目根 `.api-testing`；MCP 测试校验后直接可运行，移除人工审批命令。
- 新增 analyze、sync、run 和 mcp CLI 子命令及真实 EXE 验收。
- 生成链路与扩展界面新增简体中文、英语、日语三语支持；项目 locale 由 CLI、MCP、同步器和 AI 草稿统一传递。

## 0.1.1

- 完成 WP80 离线安全验收、拒绝事件脱敏审计和供应链清单。
- 移除未使用的遥测组件与公网推广入口。
- 更新桌面生产依赖并加入签名、内部发布和安装生命周期门禁。
- 验证 Spring 分析、OpenCollection 同步、人工运行和 AI 审批运行闭环。

## 0.1.0

- 将扩展标识更新为 api-J。
- 保留本地 Spring Controller 分析、接口列表、搜索、源码跳转和文档展示。
- 删除第三方 API 平台上传、明文 API Key 配置、HTTP 发送占位和 Mock 占位代码。
- 删除未使用的旧 Swagger/OpenAPI 转换器和 `axios` 网络依赖。
- 禁用 Webview 脚本并对展示内容进行 HTML 转义。
- 将 Spring 分析核心与 VS Code API 解耦，并删除旧适配器中的未使用正则解析代码。
- 增加稳定的 `sourceKey`、`operationId`、结构化诊断和确定性 OpenAPI 3.0.1 输出。
- 增加 `@PatchMapping`、Header 参数、Java Record、嵌套/List/Map DTO Schema 支持。
- 增加 Spring 固定样例、语法错误恢复和独立 Node 测试。
- 增加 OpenCollection YAML 转换、环境模板、项目元数据和同步状态。
- 增加只读同步计划、原子写入、备份回滚、三方字段合并、冲突与过期计划保护。
- 增加重复同步、人工断言、orphan 和桌面端集合加载验收。
- 增加 MCP 2025-11-25 stdio 服务及 `analyze_spring_project`、`plan_api_workspace_sync`、`apply_api_workspace_sync`。
- 增加共享工作区授权清单和工作区外路径拒绝。
- 增加 VS Code MCP Provider 与 Kiro 用户级配置的备份、定向合并和原子替换。
- 增加稳定 `%LOCALAPPDATA%\api-J\current\` 资源路径、状态栏、日志和授权命令。
- 增加不依赖全局 Node.js 的 Windows x64 MCP 可执行文件，并随 VSIX 携带桌面便携包。
- 将扩展运行代码打成单文件，最终 VSIX 只保留 11 个必要文件。
- 增加 IDE 内同步计划预览、写入前二次确认和逐项冲突决策。
- MCP T03 支持对每个冲突选择保留本地或使用生成内容，并在决策后推进同步基线。

上游导入版本与许可证记录见 `UPSTREAM_BASELINE.md`。
