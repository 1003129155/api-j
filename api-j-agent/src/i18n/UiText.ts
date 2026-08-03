import { parseLocale, SupportedLocale } from "./Locale";

export interface UiText {
  preparingMcp: string;
  searchPrompt: string;
  searchPlaceholder: string;
  vscodeMcpRegistered: string;
  authorizeBeforeSync(name: string): string;
  authorizeAndContinue: string;
  syncTitle: string;
  collectionPrompt: string;
  analyzing: string;
  collectionUpToDate: string;
  keepLocal: string;
  useGenerated: string;
  resolveConflict(summary: string): string;
  writeConfirmation(count: number): string;
  applySync: string;
  syncComplete(count: number): string;
  syncFailed(message: string): string;
  cliTerminalDescription: string;
  mcpReady(host: string): string;
  mcpStartFailed(message: string): string;
  viewLogs: string;
  openWorkspaceFirst: string;
  selectSpringProject: string;
  collectionPathEmpty: string;
  collectionMustBeInside: string;
  authorizeQuestion(name: string): string;
  authorizeWorkspace: string;
  ungrouped: string;
  sourceNotFound: string;
  openSourceFailed(error: string): string;
  apiDocsTitle: string;
  apiDocsHeading: string;
  parameters: string;
  none: string;
  returnType: string;
  undeclared: string;
  required: string;
  optional: string;
  kiroEnableQuestion: string;
  enableMcp: string;
  kiroConnected: string;
  kiroUpToDate: string;
  ok: string;
  vscodeMcpUnsupported: string;
  previewTitle: string;
  planId: string;
  created: string;
  updated: string;
  orphaned: string;
  conflicts: string;
  unchanged: string;
  pendingWrites: string;
  orphanedKept: string;
}

export function uiLocale(value: string): SupportedLocale {
  try { return parseLocale(value, "en-US"); }
  catch { return "en-US"; }
}

export function currentUiText(value: string): UiText {
  return TEXT[uiLocale(value)];
}

export function uiText(locale: SupportedLocale): UiText {
  return TEXT[locale];
}

const TEXT: Record<SupportedLocale, UiText> = {
  "en-US": {
    preparingMcp: "Preparing the local MCP server",
    searchPrompt: "Enter an API path, method, description, or group",
    searchPlaceholder: "Search APIs",
    vscodeMcpRegistered: "VS Code registered api-J MCP automatically through the official Provider API.",
    authorizeBeforeSync: (name) => `api-J needs access to “${name}” before synchronization.`,
    authorizeAndContinue: "Authorize and continue",
    syncTitle: "api-J API workspace synchronization",
    collectionPrompt: "Enter the Collection path relative to the project",
    analyzing: "$(loading~spin) api-J analyzing",
    collectionUpToDate: "api-J: The current Collection is up to date; no files need to be written.",
    keepLocal: "Keep local",
    useGenerated: "Use generated content",
    resolveConflict: (summary) => `Resolve conflict: ${summary}`,
    writeConfirmation: (count) => `${count} files will be written. Existing files are backed up first, and stale plans are rejected.`,
    applySync: "Apply synchronization",
    syncComplete: (count) => `api-J synchronization completed: ${count} files written.`,
    syncFailed: (message) => `api-J synchronization failed: ${message}`,
    cliTerminalDescription: "api-J CLI (available to newly created IDE integrated terminals)",
    mcpReady: (host) => `${host} local MCP is ready`,
    mcpStartFailed: (message) => `api-J MCP startup failed: ${message}`,
    viewLogs: "View logs",
    openWorkspaceFirst: "Open a Spring project workspace first.",
    selectSpringProject: "Select the Spring project to synchronize",
    collectionPathEmpty: "Collection path cannot be empty.",
    collectionMustBeInside: "Collection must be inside the current project.",
    authorizeQuestion: (name) => `Allow api-J MCP to access workspace “${name}”? Only this directory and its descendants will be authorized.`,
    authorizeWorkspace: "Authorize workspace",
    ungrouped: "Ungrouped",
    sourceNotFound: "The source location for this API could not be found.",
    openSourceFailed: (error) => `Unable to open the API source file: ${error}`,
    apiDocsTitle: "api-J API Documentation",
    apiDocsHeading: "API Documentation",
    parameters: "Parameters",
    none: "None",
    returnType: "Return type",
    undeclared: "Undeclared",
    required: "Required",
    optional: "Optional",
    kiroEnableQuestion: "api-J needs to merge its local MCP server safely into the Kiro user configuration. Enable it?",
    enableMcp: "Enable api-J MCP",
    kiroConnected: "api-J MCP is connected to Kiro.",
    kiroUpToDate: "api-J MCP configuration is up to date.",
    ok: "OK",
    vscodeMcpUnsupported: "This VS Code version does not support the MCP Server Definition Provider API.",
    previewTitle: "api-J Synchronization Preview",
    planId: "Plan ID",
    created: "Created",
    updated: "Updated",
    orphaned: "Orphaned",
    conflicts: "Conflicts",
    unchanged: "Unchanged",
    pendingWrites: "Files to write",
    orphanedKept: "Orphaned and kept",
  },
  "zh-CN": {
    preparingMcp: "正在准备本地 MCP Server",
    searchPrompt: "输入接口路径、方法、描述或分组",
    searchPlaceholder: "搜索 API",
    vscodeMcpRegistered: "VS Code 已通过官方 Provider API 自动注册 api-J MCP。",
    authorizeBeforeSync: (name) => `同步前需要授权 api-J 访问“${name}”。`,
    authorizeAndContinue: "授权并继续",
    syncTitle: "api-J API 工作区同步",
    collectionPrompt: "输入项目内的 Collection 相对路径",
    analyzing: "$(loading~spin) api-J 分析",
    collectionUpToDate: "api-J：当前 Collection 已是最新，无需写入。",
    keepLocal: "保留本地",
    useGenerated: "使用生成内容",
    resolveConflict: (summary) => `解决冲突：${summary}`,
    writeConfirmation: (count) => `将写入 ${count} 个文件。已有文件会先备份，计划过期时会拒绝写入。`,
    applySync: "应用同步",
    syncComplete: (count) => `api-J 同步完成：写入 ${count} 个文件。`,
    syncFailed: (message) => `api-J 同步失败：${message}`,
    cliTerminalDescription: "api-J CLI（仅对新建的 IDE 集成终端生效）",
    mcpReady: (host) => `${host} 本地 MCP 已就绪`,
    mcpStartFailed: (message) => `api-J MCP 启动失败：${message}`,
    viewLogs: "查看日志",
    openWorkspaceFirst: "请先打开一个 Spring 项目工作区。",
    selectSpringProject: "选择要同步的 Spring 项目",
    collectionPathEmpty: "Collection 路径不能为空。",
    collectionMustBeInside: "Collection 必须位于当前项目内。",
    authorizeQuestion: (name) => `是否允许 api-J MCP 访问工作区“${name}”？只会授权该目录及其子目录。`,
    authorizeWorkspace: "授权工作区",
    ungrouped: "未分组",
    sourceNotFound: "找不到对应的 API 源码位置",
    openSourceFailed: (error) => `无法打开 API 源文件：${error}`,
    apiDocsTitle: "api-J 接口文档",
    apiDocsHeading: "接口文档",
    parameters: "参数",
    none: "无",
    returnType: "返回类型",
    undeclared: "未声明",
    required: "必填",
    optional: "可选",
    kiroEnableQuestion: "api-J 需要把本地 MCP Server 安全合并到 Kiro 用户配置。是否启用？",
    enableMcp: "启用 api-J MCP",
    kiroConnected: "api-J MCP 已接入 Kiro。",
    kiroUpToDate: "api-J MCP 配置已是最新。",
    ok: "确定",
    vscodeMcpUnsupported: "当前 VS Code 版本不支持 MCP Server Definition Provider API。",
    previewTitle: "api-J 同步预览",
    planId: "计划 ID",
    created: "新增",
    updated: "更新",
    orphaned: "失效",
    conflicts: "冲突",
    unchanged: "无变化",
    pendingWrites: "待写文件",
    orphanedKept: "失效但保留",
  },
  "ja-JP": {
    preparingMcp: "ローカルMCP Serverを準備しています",
    searchPrompt: "APIのパス、メソッド、説明、またはグループを入力",
    searchPlaceholder: "APIを検索",
    vscodeMcpRegistered: "VS Codeは公式Provider APIを通じてapi-J MCPを自動登録しました。",
    authorizeBeforeSync: (name) => `同期前にapi-Jによる「${name}」へのアクセスを許可してください。`,
    authorizeAndContinue: "許可して続行",
    syncTitle: "api-J APIワークスペース同期",
    collectionPrompt: "プロジェクト内のCollection相対パスを入力",
    analyzing: "$(loading~spin) api-J 解析中",
    collectionUpToDate: "api-J：現在のCollectionは最新です。書き込みは不要です。",
    keepLocal: "ローカルを保持",
    useGenerated: "生成内容を使用",
    resolveConflict: (summary) => `競合を解決：${summary}`,
    writeConfirmation: (count) => `${count}個のファイルを書き込みます。既存ファイルは先にバックアップされ、古い計画は拒否されます。`,
    applySync: "同期を適用",
    syncComplete: (count) => `api-J同期完了：${count}個のファイルを書き込みました。`,
    syncFailed: (message) => `api-J同期に失敗しました：${message}`,
    cliTerminalDescription: "api-J CLI（新しく作成したIDE統合ターミナルで有効）",
    mcpReady: (host) => `${host}のローカルMCPは準備完了です`,
    mcpStartFailed: (message) => `api-J MCPの起動に失敗しました：${message}`,
    viewLogs: "ログを表示",
    openWorkspaceFirst: "先にSpringプロジェクトのワークスペースを開いてください。",
    selectSpringProject: "同期するSpringプロジェクトを選択",
    collectionPathEmpty: "Collectionパスは空にできません。",
    collectionMustBeInside: "Collectionは現在のプロジェクト内に配置してください。",
    authorizeQuestion: (name) => `api-J MCPによるワークスペース「${name}」へのアクセスを許可しますか？このディレクトリと子ディレクトリのみ許可されます。`,
    authorizeWorkspace: "ワークスペースを許可",
    ungrouped: "未分類",
    sourceNotFound: "このAPIのソース位置が見つかりません。",
    openSourceFailed: (error) => `APIソースファイルを開けません：${error}`,
    apiDocsTitle: "api-J APIドキュメント",
    apiDocsHeading: "APIドキュメント",
    parameters: "パラメーター",
    none: "なし",
    returnType: "戻り値の型",
    undeclared: "未宣言",
    required: "必須",
    optional: "任意",
    kiroEnableQuestion: "api-JのローカルMCP ServerをKiroのユーザー設定へ安全にマージする必要があります。有効にしますか？",
    enableMcp: "api-J MCPを有効化",
    kiroConnected: "api-J MCPをKiroに接続しました。",
    kiroUpToDate: "api-J MCPの設定は最新です。",
    ok: "OK",
    vscodeMcpUnsupported: "このVS CodeバージョンはMCP Server Definition Provider APIに対応していません。",
    previewTitle: "api-J同期プレビュー",
    planId: "計画ID",
    created: "新規",
    updated: "更新",
    orphaned: "無効",
    conflicts: "競合",
    unchanged: "変更なし",
    pendingWrites: "書き込み予定",
    orphanedKept: "無効（保持）",
  },
};
