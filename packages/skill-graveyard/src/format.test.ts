import test from "node:test";
import assert from "node:assert/strict";
import {
  truncate,
  getTerminalWidth,
  formatReport,
  formatCostReport,
  formatProjectsReport,
  formatPruneReport,
  formatSuggestReport,
  formatOutdatedReport,
} from "./format.js";
import type { AuditReport } from "./audit.js";
import type { CostReport } from "./cost.js";
import type { ProjectsReport } from "./projects.js";
import type { PruneReport } from "./prune.js";
import type { SuggestReport } from "./suggest.js";
import type { OutdatedReport } from "./outdated.js";

const ANSI_RE = /\x1b\[[0-9;]*m/g;
const stripAnsi = (s: string) => s.replace(ANSI_RE, "");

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

// Color-independence canon: stripping ANSI from a color-on render must equal
// the color-off render of the same fixture. If anyone introduces a marker that
// only appears with color, this invariant fails — the no-color path would lose
// information, violating "strip all color → still usable."

function makeFullAuditReport(): AuditReport {
  return {
    windowDays: 30,
    sessionsAnalyzed: 100,
    totalSkillCalls: 200,
    totalErroredCalls: 2,
    rows: [
      {
        invokeName: "skill-active",
        category: "active",
        installed: {
          invokeName: "skill-active",
          bareName: "skill-active",
          source: { kind: "user" },
          skillDir: "/fake/user/skill-active",
        },
        usage: {
          totalCalls: 10,
          erroredCalls: 0,
          lastCallAt: "2026-05-19T00:00:00Z",
          perProject: [],
        },
      },
      {
        invokeName: "skill-dead-user",
        category: "dead",
        installed: {
          invokeName: "skill-dead-user",
          bareName: "skill-dead-user",
          source: { kind: "user" },
          skillDir: "/fake/user/skill-dead-user",
        },
        usage: null,
      },
      {
        invokeName: "rollup-plugin:skill-x",
        category: "dead",
        installed: {
          invokeName: "rollup-plugin:skill-x",
          bareName: "skill-x",
          source: { kind: "plugin", pluginName: "rollup-plugin", pluginScope: "user" },
          skillDir: "/fake/rollup-plugin/skill-x",
        },
        usage: null,
      },
      {
        invokeName: "partial-plugin:skill-y",
        category: "dead",
        installed: {
          invokeName: "partial-plugin:skill-y",
          bareName: "skill-y",
          source: { kind: "plugin", pluginName: "partial-plugin", pluginScope: "user" },
          skillDir: "/fake/partial-plugin/skill-y",
        },
        usage: null,
      },
      {
        invokeName: "skill-missing",
        category: "missing",
        installed: null,
        usage: {
          totalCalls: 3,
          erroredCalls: 0,
          lastCallAt: "2026-05-18T00:00:00Z",
          perProject: [],
        },
      },
      {
        invokeName: "skill-hallucinated",
        category: "hallucinated",
        installed: null,
        usage: {
          totalCalls: 2,
          erroredCalls: 2,
          lastCallAt: "2026-05-17T00:00:00Z",
          perProject: [],
        },
      },
    ],
    pluginGroups: [
      {
        pluginName: "rollup-plugin",
        pluginScope: "user",
        totalSkills: 1,
        deadSkills: 1,
        activeSkills: 0,
        invocationCount: 0,
        rollupCandidate: true,
      },
    ],
  } as unknown as AuditReport;
}

test("color-independence: audit — stripping ANSI from colored render equals no-color render", () => {
  const report = makeFullAuditReport();
  const colored = formatReport(report, { color: true, width: 100 });
  const plain = formatReport(report, { color: false, width: 100 });
  assert.equal(stripAnsi(colored), plain);
});

test("color-independence: audit no-color render carries category labels as text", () => {
  const report = makeFullAuditReport();
  const out = formatReport(report, { color: false, width: 100 });
  // Each category-bearing row appears AFTER its category section header — so a
  // reader scanning text alone can attribute every row to a category.
  for (const [name, header] of [
    ["skill-active", "ACTIVE"],
    ["skill-dead-user", "DEAD"],
    ["skill-missing", "MISSING"],
    ["skill-hallucinated", "HALLUCINATED"],
  ]) {
    const idxHeader = out.indexOf(header);
    const idxRow = out.indexOf(name);
    assert.ok(idxHeader >= 0, `${header} header present in no-color render`);
    assert.ok(idxRow > idxHeader, `${name} row appears under ${header} section`);
  }
});

test("color-independence: prune — stripping ANSI equals no-color render", () => {
  const report: PruneReport = {
    generatedAt: "2026-05-20T00:00:00Z",
    windowDays: 30,
    apply: true,
    actions: [
      {
        kind: "unlink",
        sourceKind: "user",
        invokeName: "dead-user-skill",
        path: "/fake/user/dead-user-skill",
      },
      {
        kind: "plugin-remove",
        sourceKind: "plugin",
        invokeName: "dead-plugin:foo",
        pluginName: "dead-plugin",
        pluginScope: "user",
        command: "claude /plugin remove dead-plugin@user",
        skillCount: 3,
      },
    ],
    applied: [
      {
        action: {
          kind: "unlink",
          sourceKind: "user",
          invokeName: "dead-user-skill",
          path: "/fake/user/dead-user-skill",
        },
        status: "failed",
        message: "EACCES",
      },
    ],
  };
  const colored = formatPruneReport(report, { color: true, width: 100 });
  const plain = formatPruneReport(report, { color: false, width: 100 });
  assert.equal(stripAnsi(colored), plain);
  // FAILURES rows already carry "✗" — text marker survives without color.
  assert.ok(plain.includes("✗"), "failure marker present in no-color render");
});

test("color-independence: suggest — stripping ANSI equals no-color render", () => {
  const report: SuggestReport = {
    generatedAt: "2026-05-20T00:00:00Z",
    windowDays: 30,
    totalActionable: 2,
    groups: {
      external_framework: [
        {
          invokeName: "cursor-rule-x",
          invocations: 4,
          bucket: "external_framework",
          detail: "matches ~/.cursor/",
          framework: "cursor",
        },
      ],
      typo: [
        {
          invokeName: "brainstroming",
          invocations: 1,
          bucket: "typo",
          detail: "distance 2",
          closestMatch: "brainstorming",
        },
      ],
      tool_confusion: [
        {
          invokeName: "Read",
          invocations: 1,
          bucket: "tool_confusion",
          detail: "built-in tool",
        },
      ],
      unclassified: [
        {
          invokeName: "mystery-name",
          invocations: 1,
          bucket: "unclassified",
          detail: "no match",
        },
      ],
    },
  };
  const colored = formatSuggestReport(report, { color: true, width: 100 });
  const plain = formatSuggestReport(report, { color: false, width: 100 });
  assert.equal(stripAnsi(colored), plain);
});

test("color-independence: cost — stripping ANSI equals no-color render", () => {
  const report: CostReport = {
    generatedAt: "2026-05-20T00:00:00Z",
    windowDays: 30,
    sessionsAnalyzed: 50,
    tokenizer: "cl100k_base",
    totalDescTokens: 1000,
    totalLoadedTokens: 5000,
    totalInvokedTokens: 2500,
    totalWasteTokens: 2500,
    hookInjections: [
      {
        hookName: "SessionStart",
        hookEvent: "SessionStart",
        avgTokens: 200,
        occurrences: 50,
        totalTokens: 10000,
        contentSample: "sample",
      },
    ],
    perSkill: [
      {
        invokeName: "wastrel-skill",
        source: "user",
        descTokens: 200,
        sessionsLoaded: 50,
        sessionsInvoked: 0,
        invocations: 0,
        waste: 10000,
      },
      {
        invokeName: "earner-skill",
        source: "user",
        descTokens: 100,
        sessionsLoaded: 50,
        sessionsInvoked: 40,
        invocations: 80,
        waste: 1000,
      },
    ],
  };
  const colored = formatCostReport(report, { color: true, width: 100 });
  const plain = formatCostReport(report, { color: false, width: 100 });
  assert.equal(stripAnsi(colored), plain);
});

test("color-independence: projects — stripping ANSI equals no-color render and markers survive", () => {
  const report: ProjectsReport = {
    generatedAt: "2026-05-20T00:00:00Z",
    windowDays: 30,
    totalProjects: 1,
    totalSessions: 3,
    totalSkillCalls: 6,
    projects: [
      {
        displayPath: "~/projects/demo",
        projectKey: "demo",
        cwd: null,
        sessions: 3,
        totalCalls: 6,
        totalErrored: 1,
        uniqueSkills: 3,
        skills: [
          { invokeName: "installed-skill", calls: 4, errored: 0, installed: true },
          { invokeName: "hallucinated-skill", calls: 1, errored: 1, installed: false },
          { invokeName: "missing-skill", calls: 1, errored: 0, installed: false },
        ],
      },
    ],
  };
  const colored = formatProjectsReport(report, { color: true, width: 80 });
  const plain = formatProjectsReport(report, { color: false, width: 80 });
  assert.equal(stripAnsi(colored), plain);

  // Per-row category markers must be text, not color: ✗ for hallucinated
  // (errored), ? for invoked-but-not-installed (no error), space for installed.
  const lines = plain.split("\n");
  const halluLine = lines.find((l) => l.includes("hallucinated-skill"));
  const missingLine = lines.find((l) => l.includes("missing-skill"));
  const installedLine = lines.find((l) => l.includes("installed-skill"));
  assert.ok(halluLine && halluLine.includes("✗"), "hallucinated row has ✗ marker");
  assert.ok(missingLine && missingLine.includes("?"), "missing row has ? marker");
  assert.ok(
    installedLine && !installedLine.includes("✗") && !installedLine.includes("?"),
    "installed row has no error/missing marker",
  );
});

test("color-independence: outdated — stripping ANSI equals no-color render", () => {
  const report: OutdatedReport = {
    windowFetchedAt: Date.now(),
    cacheHits: 0,
    rows: [
      {
        kind: "plugin",
        name: "outdated-plugin@scope",
        status: "outdated",
        installedVersion: "abc1234",
        latestVersion: "def5678",
        affectedSkills: ["a", "b"],
        upgradeHint: ["claude plugin update outdated-plugin@scope"],
      },
      {
        kind: "plugin",
        name: "unknown-plugin@scope",
        status: "unknown",
        installedVersion: "unknown",
        latestVersion: "xyz9999",
        affectedSkills: [],
        reason: "no version metadata",
        upgradeHint: [
          "claude plugin remove unknown-plugin@scope",
          "claude plugin install unknown-plugin@scope",
        ],
      },
      {
        kind: "git",
        name: "errored-git-skill",
        status: "errored",
        installedVersion: "—",
        latestVersion: "—",
        affectedSkills: ["errored-git-skill"],
        reason: "ls-remote failed",
      },
    ],
    counters: { outdated: 1, upToDate: 0, unknown: 1, errored: 1 },
  };
  const colored = formatOutdatedReport(report, { color: true, width: 120 });
  const plain = formatOutdatedReport(report, { color: false, width: 120 });
  assert.equal(stripAnsi(colored), plain);
});
