import type { AuditReport, AuditRow, Category } from "./audit.js";

export type ReceiptAction =
  | "keep"
  | "consider_disable"
  | "document_external_source"
  | "review_hallucination";

export interface SkillUseReceipt {
  invokeName: string;
  category: Category;
  installed: boolean;
  invoked: boolean;
  invocationObserved: boolean;
  actedOnObserved: null;
  actedOnObservation: "not_observable_from_claude_skill_logs";
  source: {
    kind: "user" | "agents" | "plugin" | "project" | "missing";
    ref: string | null;
  };
  usage: {
    totalCalls: number;
    erroredCalls: number;
    uniqueSessions: number;
    firstCallAt: string | null;
    lastCallAt: string | null;
  };
  action: ReceiptAction;
}

export interface SkillUseReceiptReport {
  schema: "skill_graveyard.skill_use_receipt.v1";
  generatedAt: string;
  sourceTool: {
    name: "skill-graveyard";
    version: string;
  };
  observation: {
    kind: "claude_code_skill_logs";
    windowDays: number;
    sessionsAnalyzed: number;
    filesAnalyzed: number;
    totalSkillCalls: number;
    totalErroredCalls: number;
  };
  counts: {
    installed: number;
    active: number;
    dead: number;
    missing: number;
    hallucinated: number;
  };
  skills: SkillUseReceipt[];
  limits: {
    doesNotStorePrompts: true;
    doesNotStoreToolOutputs: true;
    actedOnNotObservable: true;
    pathDetailsOmitted: true;
  };
}

export function buildSkillUseReceipt(
  report: AuditReport,
  opts: { sourceVersion: string },
): SkillUseReceiptReport {
  return {
    schema: "skill_graveyard.skill_use_receipt.v1",
    generatedAt: report.generatedAt,
    sourceTool: {
      name: "skill-graveyard",
      version: opts.sourceVersion,
    },
    observation: {
      kind: "claude_code_skill_logs",
      windowDays: report.windowDays,
      sessionsAnalyzed: report.sessionsAnalyzed,
      filesAnalyzed: report.filesAnalyzed,
      totalSkillCalls: report.totalSkillCalls,
      totalErroredCalls: report.totalErroredCalls,
    },
    counts: {
      installed: report.rows.filter((r) => r.installed).length,
      active: report.rows.filter((r) => r.category === "active").length,
      dead: report.rows.filter((r) => r.category === "dead").length,
      missing: report.rows.filter((r) => r.category === "missing").length,
      hallucinated: report.rows.filter((r) => r.category === "hallucinated").length,
    },
    skills: report.rows.map(rowToReceipt),
    limits: {
      doesNotStorePrompts: true,
      doesNotStoreToolOutputs: true,
      actedOnNotObservable: true,
      pathDetailsOmitted: true,
    },
  };
}

function rowToReceipt(row: AuditRow): SkillUseReceipt {
  const usage = row.usage;
  const invoked = usage !== null && usage.totalCalls > 0;
  return {
    invokeName: row.invokeName,
    category: row.category,
    installed: row.installed !== null,
    invoked,
    invocationObserved: invoked,
    actedOnObserved: null,
    actedOnObservation: "not_observable_from_claude_skill_logs",
    source: sourceReceipt(row),
    usage: {
      totalCalls: usage?.totalCalls ?? 0,
      erroredCalls: usage?.erroredCalls ?? 0,
      uniqueSessions: usage?.uniqueSessions ?? 0,
      firstCallAt: usage?.firstCallAt ?? null,
      lastCallAt: usage?.lastCallAt ?? null,
    },
    action: actionFor(row.category),
  };
}

function sourceReceipt(row: AuditRow): SkillUseReceipt["source"] {
  const source = row.installed?.source;
  if (!source) return { kind: "missing", ref: null };
  if (source.kind === "plugin") {
    return {
      kind: "plugin",
      ref: `${source.pluginName}@${source.pluginScope}`,
    };
  }
  if (source.kind === "project") {
    return { kind: "project", ref: "project-scoped" };
  }
  return { kind: source.kind, ref: source.kind };
}

function actionFor(category: Category): ReceiptAction {
  switch (category) {
    case "active":
      return "keep";
    case "dead":
      return "consider_disable";
    case "missing":
      return "document_external_source";
    case "hallucinated":
      return "review_hallucination";
  }
}
