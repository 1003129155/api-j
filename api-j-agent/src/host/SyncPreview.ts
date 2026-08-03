import { SyncConflictDecision, SyncPlan } from "../sync/types";
import { SupportedLocale } from "../i18n/Locale";
import { uiText } from "../i18n/UiText";

export function formatSyncPlanPreview(plan: SyncPlan): string {
  const text = uiText(plan.locale ?? "zh-CN");
  const lines = [
    `# ${text.previewTitle}`,
    "",
    `${text.planId}：\`${plan.planId}\``,
    `Collection：\`${plan.collectionPath}\``,
    "",
    `| ${text.created} | ${text.updated} | ${text.orphaned} | ${text.conflicts} | ${text.unchanged} | ${text.pendingWrites} |`,
    "| ---: | ---: | ---: | ---: | ---: | ---: |",
    `| ${plan.created.length} | ${plan.updated.length} | ${plan.orphaned.length} | ${plan.conflicts.length} | ${plan.unchanged.length} | ${plan.writes.length} |`,
    "",
  ];
  appendSection(lines, text.created, plan.created);
  appendSection(lines, text.updated, plan.updated);
  appendSection(lines, text.orphanedKept, plan.orphaned);
  appendSection(lines, text.conflicts, plan.conflicts.map((item) => ({ ...item, summary: `${item.summary} (${item.fields.join(", ")})` })));
  appendSection(lines, text.unchanged, plan.unchanged);
  return `${lines.join("\n")}\n`;
}

export function conflictChoiceToDecision(choice: string, locale: SupportedLocale = "zh-CN"): SyncConflictDecision | undefined {
  const text = uiText(locale);
  if (choice === text.keepLocal) return "local";
  if (choice === text.useGenerated) return "generated";
  return undefined;
}

function appendSection(
  lines: string[],
  title: string,
  items: Array<{ operationId: string; relativeFile: string; summary: string }>
): void {
  if (!items.length) return;
  lines.push(`## ${title}`, "");
  for (const item of items) {
    lines.push(`- \`${item.operationId}\` — ${item.summary} — \`${item.relativeFile}\``);
  }
  lines.push("");
}
