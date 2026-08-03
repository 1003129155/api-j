export const SUPPORTED_LOCALES = ["zh-CN", "en-US", "ja-JP"] as const;

export type SupportedLocale = typeof SUPPORTED_LOCALES[number];

export const DEFAULT_LOCALE: SupportedLocale = "zh-CN";

const ALIASES: Record<string, SupportedLocale> = {
  zh: "zh-CN",
  "zh-cn": "zh-CN",
  "zh-hans": "zh-CN",
  en: "en-US",
  "en-us": "en-US",
  ja: "ja-JP",
  "ja-jp": "ja-JP",
};

export function parseLocale(value: unknown, fallback: SupportedLocale = DEFAULT_LOCALE): SupportedLocale {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") throw new Error("API_J_LOCALE_INVALID: locale must be zh-CN, en-US, or ja-JP");
  const locale = ALIASES[value.trim().toLowerCase()];
  if (!locale) throw new Error(`API_J_LOCALE_INVALID: unsupported locale ${value}; expected zh-CN, en-US, or ja-JP`);
  return locale;
}

export function draftLanguageInstruction(locale: SupportedLocale): string {
  if (locale === "zh-CN") return "使用简体中文编写 request.name 和所有 assertion.description；HTTP 方法、URL、参数名、JSON 字段名及源码标识保持原样。";
  if (locale === "ja-JP") return "request.name とすべての assertion.description は日本語で記述し、HTTP メソッド、URL、パラメーター名、JSON フィールド名、ソース識別子は原文のまま保持してください。";
  return "Write request.name and every assertion.description in English; preserve HTTP methods, URLs, parameter names, JSON field names, and source identifiers verbatim.";
}

type AssertionKind = "status" | "schema" | "required" | "boundary" | "auth-failure";

export function defaultAssertionDescription(locale: SupportedLocale, kind: AssertionKind): string {
  const messages: Record<SupportedLocale, Record<AssertionKind, string>> = {
    "zh-CN": {
      status: "AI 草稿状态码断言",
      schema: "AI 草稿响应结构断言",
      required: "AI 草稿必填字段断言",
      boundary: "AI 草稿边界值断言",
      "auth-failure": "AI 草稿鉴权失败断言",
    },
    "en-US": {
      status: "AI draft status assertion",
      schema: "AI draft response schema assertion",
      required: "AI draft required field assertion",
      boundary: "AI draft boundary assertion",
      "auth-failure": "AI draft authentication failure assertion",
    },
    "ja-JP": {
      status: "AIドラフトのステータスコードアサーション",
      schema: "AIドラフトのレスポンス構造アサーション",
      required: "AIドラフトの必須フィールドアサーション",
      boundary: "AIドラフトの境界値アサーション",
      "auth-failure": "AIドラフトの認証失敗アサーション",
    },
  };
  return messages[locale][kind];
}

const ACTIONS: Record<string, Record<SupportedLocale, string>> = {
  get: { "zh-CN": "获取", "en-US": "Get", "ja-JP": "を取得" },
  find: { "zh-CN": "查找", "en-US": "Find", "ja-JP": "を検索" },
  query: { "zh-CN": "查询", "en-US": "Query", "ja-JP": "を照会" },
  list: { "zh-CN": "列表", "en-US": "List", "ja-JP": "一覧" },
  add: { "zh-CN": "添加", "en-US": "Add", "ja-JP": "を追加" },
  create: { "zh-CN": "创建", "en-US": "Create", "ja-JP": "を作成" },
  save: { "zh-CN": "保存", "en-US": "Save", "ja-JP": "を保存" },
  update: { "zh-CN": "更新", "en-US": "Update", "ja-JP": "を更新" },
  modify: { "zh-CN": "修改", "en-US": "Modify", "ja-JP": "を変更" },
  edit: { "zh-CN": "编辑", "en-US": "Edit", "ja-JP": "を編集" },
  delete: { "zh-CN": "删除", "en-US": "Delete", "ja-JP": "を削除" },
  remove: { "zh-CN": "移除", "en-US": "Remove", "ja-JP": "を除去" },
  batch: { "zh-CN": "批量", "en-US": "Batch", "ja-JP": "一括処理" },
  export: { "zh-CN": "导出", "en-US": "Export", "ja-JP": "をエクスポート" },
  import: { "zh-CN": "导入", "en-US": "Import", "ja-JP": "をインポート" },
  upload: { "zh-CN": "上传", "en-US": "Upload", "ja-JP": "をアップロード" },
  download: { "zh-CN": "下载", "en-US": "Download", "ja-JP": "をダウンロード" },
  check: { "zh-CN": "检查", "en-US": "Check", "ja-JP": "を確認" },
  verify: { "zh-CN": "验证", "en-US": "Verify", "ja-JP": "を検証" },
  validate: { "zh-CN": "校验", "en-US": "Validate", "ja-JP": "を検証" },
  send: { "zh-CN": "发送", "en-US": "Send", "ja-JP": "を送信" },
  receive: { "zh-CN": "接收", "en-US": "Receive", "ja-JP": "を受信" },
  process: { "zh-CN": "处理", "en-US": "Process", "ja-JP": "を処理" },
  execute: { "zh-CN": "执行", "en-US": "Execute", "ja-JP": "を実行" },
  run: { "zh-CN": "运行", "en-US": "Run", "ja-JP": "を実行" },
  start: { "zh-CN": "启动", "en-US": "Start", "ja-JP": "を開始" },
  stop: { "zh-CN": "停止", "en-US": "Stop", "ja-JP": "を停止" },
  enable: { "zh-CN": "启用", "en-US": "Enable", "ja-JP": "を有効化" },
  disable: { "zh-CN": "禁用", "en-US": "Disable", "ja-JP": "を無効化" },
  login: { "zh-CN": "登录", "en-US": "Log in", "ja-JP": "ログイン" },
  logout: { "zh-CN": "登出", "en-US": "Log out", "ja-JP": "ログアウト" },
  register: { "zh-CN": "注册", "en-US": "Register", "ja-JP": "を登録" },
  reset: { "zh-CN": "重置", "en-US": "Reset", "ja-JP": "をリセット" },
};

export function describeMethodName(methodName: string, locale: SupportedLocale): string {
  const words = splitIdentifier(methodName);
  if (!words.length) return "";
  const action = ACTIONS[words[0]]?.[locale];
  if (!action) return titleWords(words);
  const subject = titleWords(words.slice(1));
  if (locale === "en-US") return subject ? `${action} ${subject}` : action;
  if (locale === "ja-JP") return subject ? `${subject}${action}` : action.replace(/^を/, "");
  return subject ? `${action}${subject.replace(/\s+/g, "")}` : action;
}

function splitIdentifier(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function titleWords(words: string[]): string {
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}
