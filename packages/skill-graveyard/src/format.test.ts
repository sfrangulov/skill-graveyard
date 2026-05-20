import test from "node:test";
import assert from "node:assert/strict";
import { truncate, getTerminalWidth, formatReport, formatCostReport, formatProjectsReport } from "./format.js";
import type { AuditReport } from "./audit.js";
import type { CostReport } from "./cost.js";
import type { ProjectsReport } from "./projects.js";

function makeAuditReport(rows: Array<{
  invokeName: string;
  category: "active" | "dead" | "missing" | "hallucinated";
  totalCalls?: number;
  source?: string;
}>): AuditReport {
  return {
    windowDays: 30,
    sessionsAnalyzed: 100,
    totalSkillCalls: 200,
    totalErroredCalls: 0,
    rows: rows.map((r) => ({
      invokeName: r.invokeName,
      category: r.category,
      installed:
        r.source === undefined
          ? null
          : {
              source: { kind: "user" as const },
              dir: "/fake",
              descTokens: 100,
            },
      usage:
        r.totalCalls === undefined
          ? null
          : {
              totalCalls: r.totalCalls,
              erroredCalls: 0,
              lastCallAt: new Date(Date.now() - 86_400_000).toISOString(),
              perProject: [],
            },
    })) as AuditReport["rows"],
    pluginGroups: [],
  } as unknown as AuditReport;
}

test("truncate: returns string unchanged when it fits", () => {
  assert.equal(truncate("abc", 5), "abc");
  assert.equal(truncate("abc", 3), "abc");
});

test("truncate: returns empty string when max <= 0", () => {
  assert.equal(truncate("abc", 0), "");
  assert.equal(truncate("abc", -1), "");
});

test("truncate: returns ellipsis when max is 1 and string overflows", () => {
  assert.equal(truncate("abc", 1), "…");
});

test("truncate: single-char string fits in max=1 without ellipsis", () => {
  assert.equal(truncate("x", 1), "x");
});

test("truncate: appends ellipsis using max-1 chars when string overflows", () => {
  assert.equal(truncate("abcdefg", 5), "abcd…");
  assert.equal(truncate("hello world", 8), "hello w…");
});

test("getTerminalWidth: returns process.stdout.columns when positive finite", () => {
  const original = process.stdout.columns;
  Object.defineProperty(process.stdout, "columns", { value: 120, configurable: true });
  try {
    assert.equal(getTerminalWidth(), 120);
  } finally {
    Object.defineProperty(process.stdout, "columns", { value: original, configurable: true });
  }
});

test("getTerminalWidth: falls back to 80 when columns is undefined", () => {
  const original = process.stdout.columns;
  Object.defineProperty(process.stdout, "columns", { value: undefined, configurable: true });
  try {
    assert.equal(getTerminalWidth(), 80);
  } finally {
    Object.defineProperty(process.stdout, "columns", { value: original, configurable: true });
  }
});

test("getTerminalWidth: falls back to 80 when columns is 0", () => {
  const original = process.stdout.columns;
  Object.defineProperty(process.stdout, "columns", { value: 0, configurable: true });
  try {
    assert.equal(getTerminalWidth(), 80);
  } finally {
    Object.defineProperty(process.stdout, "columns", { value: original, configurable: true });
  }
});

test("formatActiveSection: wide terminal preserves natural name width", () => {
  const report = makeAuditReport([
    { invokeName: "this-is-a-very-long-skill-name-indeed", category: "active", totalCalls: 5, source: "user" },
  ]);
  const out = formatReport(report, { color: false, width: 200 });
  assert.ok(out.includes("this-is-a-very-long-skill-name-indeed"), "long name kept on wide terminal");
  assert.ok(!out.includes("…"), "no ellipsis on wide terminal");
});

test("formatActiveSection: narrow terminal truncates name with ellipsis", () => {
  const report = makeAuditReport([
    { invokeName: "this-is-a-very-long-skill-name-indeed", category: "active", totalCalls: 5, source: "user" },
  ]);
  const out = formatReport(report, { color: false, width: 60 });
  assert.ok(out.includes("…"), "ellipsis present on narrow terminal");
  assert.ok(!out.includes("this-is-a-very-long-skill-name-indeed"), "full name truncated");
});

test("formatActiveSection: extremely narrow terminal drops the bar", () => {
  const report = makeAuditReport([
    { invokeName: "skill-a", category: "active", totalCalls: 5, source: "user" },
    { invokeName: "skill-b", category: "active", totalCalls: 3, source: "user" },
  ]);
  // BAR_WIDTH=16; at width=30 the bar must drop entirely.
  const out = formatReport(report, { color: false, width: 30 });
  // Scope to the ACTIVE section (after the headline which has its own usage bar).
  const activeSection = out.slice(out.indexOf("ACTIVE ("));
  // The row bar uses "█" — assert it's absent from the active section rows.
  assert.ok(!activeSection.includes("█"), "bar dropped on extremely narrow terminal");
});

test("formatActiveSection: short source label below MIN_SOURCE_WIDTH does not cause line overflow", () => {
  // Source label "user" = 4 chars, well below MIN_SOURCE_WIDTH=10.
  // With a long name + very narrow width, the line must still fit within W.
  const report = makeAuditReport([
    { invokeName: "very-long-skill-name-here", category: "active", totalCalls: 5, source: "user" },
  ]);
  const out = formatReport(report, { color: false, width: 30 });
  // Find lines that look like active rows (start with two-space indent + a name char).
  const activeRows = out
    .slice(out.indexOf("ACTIVE ("))
    .split("\n")
    .filter((l) => l.startsWith("  ") && !l.startsWith("  →") && l.trim().length > 0 && !l.includes("ACTIVE ("));
  for (const row of activeRows) {
    assert.ok(
      row.length <= 30,
      `row "${row}" (len=${row.length}) exceeds width=30`,
    );
  }
});

test("formatMissingSection: narrow terminal truncates name", () => {
  const report = makeAuditReport([
    { invokeName: "this-is-an-extremely-long-missing-skill-name", category: "missing", totalCalls: 2 },
  ]);
  const out = formatReport(report, { color: false, width: 50 });
  assert.ok(out.includes("…"), "missing-section name truncates");
  assert.ok(!out.includes("this-is-an-extremely-long-missing-skill-name"), "full name truncated");
});

test("formatDeadSection: plugin rollup truncates label but keeps command intact", () => {
  const pluginName = "extremely-long-plugin-name-that-overflows";
  const pluginScope = "user";
  // Dead row consistent with the plugin group — pluginGroups is derived from rows in runAudit,
  // so non-empty pluginGroups implies a matching row exists.
  const deadRow = {
    invokeName: `${pluginName}:skill-x`,
    category: "dead" as const,
    installed: {
      invokeName: `${pluginName}:skill-x`,
      bareName: "skill-x",
      source: { kind: "plugin" as const, pluginName, pluginScope, dir: "/fake/plugins" },
      skillDir: "/fake/plugins/skill-x",
    },
    usage: null,
  };
  const rollup = {
    pluginName,
    pluginScope,
    totalSkills: 5,
    deadSkills: 5,
    activeSkills: 0,
    invocationCount: 0,
    rollupCandidate: true,
  };
  const report = {
    windowDays: 30,
    sessionsAnalyzed: 100,
    totalSkillCalls: 50,
    totalErroredCalls: 0,
    rows: [deadRow],
    pluginGroups: [rollup],
  } as unknown as AuditReport;
  const out = formatReport(report, { color: false, width: 50 });
  // Truncated label appears with ellipsis somewhere.
  assert.ok(out.includes("…"), "plugin label truncated");
  // Full command stays intact for copy-paste.
  assert.ok(
    out.includes(`claude /plugin remove ${pluginName}@${pluginScope}`),
    "full command preserved verbatim",
  );
});

function makeCostReport(rows: Array<{
  invokeName: string;
  source: string;
  descTokens?: number;
}>): CostReport {
  return {
    windowDays: 30,
    sessionsAnalyzed: 50,
    tokenizer: "cl100k_base",
    totalDescTokens: 1000,
    totalLoadedTokens: 5000,
    totalInvokedTokens: 2500,
    totalWasteTokens: 2500,
    hookInjections: [],
    perSkill: rows.map((r) => ({
      invokeName: r.invokeName,
      source: r.source,
      descTokens: r.descTokens ?? 100,
      sessionsInvoked: 5,
      sessionsLoaded: 50,
      waste: 0,
      invocations: 5,
    })),
  } as unknown as CostReport;
}

test("formatCostTable: narrow terminal truncates name and source with ellipsis", () => {
  const report = makeCostReport([
    {
      invokeName: "extremely-long-skill-name-that-overflows",
      source: "plugin:extremely-long-plugin-name",
    },
  ]);
  const out = formatCostReport(report, { color: false, width: 60 });
  assert.ok(out.includes("…"), "ellipsis present on narrow terminal");
});

test("formatCostTable: short source below MIN_SOURCE_WIDTH does not cause line overflow", () => {
  // Source label "user" = 4 chars, well below MIN_SOURCE_WIDTH=10.
  const report = makeCostReport([
    {
      invokeName: "very-long-skill-name-here",
      source: "user",
    },
  ]);
  const out = formatCostReport(report, { color: false, width: 50 });
  // Find cost-table rows: start with "  " followed by truncated name.
  const rows = out
    .split("\n")
    .filter((l) => l.startsWith("  ") && l.includes("ses") && l.includes("×"));
  for (const row of rows) {
    assert.ok(
      row.length <= 50,
      `row "${row}" (len=${row.length}) exceeds width=50`,
    );
  }
});

test("formatProjectBlock: narrow terminal truncates skill name", () => {
  const report = {
    windowDays: 30,
    totalProjects: 1,
    totalSessions: 5,
    totalSkillCalls: 10,
    projects: [
      {
        displayPath: "~/projects/test",
        sessions: 5,
        totalCalls: 10,
        totalErrored: 0,
        uniqueSkills: 1,
        skills: [
          {
            invokeName: "extremely-long-skill-name-in-a-project-block-listing",
            calls: 10,
            errored: 0,
            installed: true,
          },
        ],
      },
    ],
  } as unknown as ProjectsReport;
  const out = formatProjectsReport(report, { color: false, width: 50 });
  assert.ok(out.includes("…"), "skill name truncated in project block");
});

test("formatHallucinatedSection: tail names wrap to terminal width", () => {
  const longNames = Array.from({ length: 20 }, (_, i) => `hallucinated_name_${i}`);
  const report = makeAuditReport(
    longNames.map((n) => ({ invokeName: n, category: "hallucinated" as const, totalCalls: 1 })),
  );
  const outWide = formatReport(report, { color: false, width: 200 });
  const outNarrow = formatReport(report, { color: false, width: 60 });
  // Narrow output should have more line breaks in the hallucinated tail block.
  // Count lines containing the comma-separated wrap pattern (lines ending with ",").
  const narrowCommaLines = outNarrow.split("\n").filter((l) => l.endsWith(",")).length;
  const wideCommaLines = outWide.split("\n").filter((l) => l.endsWith(",")).length;
  assert.ok(
    narrowCommaLines > wideCommaLines,
    `narrow should wrap more (narrow=${narrowCommaLines}, wide=${wideCommaLines})`,
  );
});
