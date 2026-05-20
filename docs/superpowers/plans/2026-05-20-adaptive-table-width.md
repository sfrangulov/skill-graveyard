# Adaptive Table Width Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `packages/skill-graveyard/src/format.ts` adapt all human-output tables to `process.stdout.columns` so narrow Claude Code agent panes (and 80-col terminals) no longer get garbled rows.

**Architecture:** Add two helpers (`getTerminalWidth`, `truncate`) at the top of `format.ts`. Thread an injectable `W` (terminal width) into each section formatter. For every table-shaped section, allocate flexible columns (`name`, `source`, optional `bar`) within the remaining budget, truncating with `…` and dropping the bar when it cannot fit. Commands (`claude /plugin remove …`) are always appended verbatim and allowed to soft-wrap. JSON output is unchanged.

**Tech Stack:** TypeScript, Node ≥18, `node --test` runner with `--import tsx`. No new dependencies. Tests use real fs in `os.tmpdir()` and inject `width` directly (no `process.stdout` mocking).

**Spec:** `docs/superpowers/specs/2026-05-20-adaptive-table-width-design.md`

---

## File Structure

- Modify: `packages/skill-graveyard/src/format.ts` — add helpers, extend `FormatOptions` + sibling option types with `width?: number`, refactor five table sections and three `wrapNames` callsites.
- Create: `packages/skill-graveyard/src/format.test.ts` — new test file (does not exist yet).

No new files in `core`. No CLI changes — `cli.ts` already passes `{ color }` to every formatter; the optional `width` resolves via fallback inside `format.ts`.

---

## Task 1: Helpers + Constants

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts:33-35` (constants block)
- Create: `packages/skill-graveyard/src/format.test.ts`

- [ ] **Step 1: Write failing tests for `truncate`**

Create `packages/skill-graveyard/src/format.test.ts`:

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { truncate, getTerminalWidth } from "./format.js";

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
```

- [ ] **Step 2: Run tests, verify failure**

Run: `npm test --workspace=skill-graveyard`
Expected: FAIL with "truncate is not exported" / "getTerminalWidth is not exported".

- [ ] **Step 3: Add helpers + constants to `format.ts`**

In `packages/skill-graveyard/src/format.ts`, replace the constants block at lines 33-35:

```ts
const HEADLINE_WIDTH = 60;
const BAR_WIDTH = 16;
const WRAP_WIDTH = 80;
```

with:

```ts
const HEADLINE_WIDTH = 60;
const BAR_WIDTH = 16;
const MIN_NAME_WIDTH = 12;
const MIN_SOURCE_WIDTH = 10;
const MIN_BAR_WIDTH = 4;
const FALLBACK_TERMINAL_WIDTH = 80;

export function getTerminalWidth(): number {
  const c = process.stdout.columns;
  return Number.isFinite(c) && typeof c === "number" && c > 0
    ? c
    : FALLBACK_TERMINAL_WIDTH;
}

export function truncate(s: string, max: number): string {
  if (max <= 0) return "";
  if (s.length <= max) return s;
  if (max === 1) return "…";
  return s.slice(0, max - 1) + "…";
}
```

Note: `WRAP_WIDTH` is deleted — its three callsites are replaced in Task 8.

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test --workspace=skill-graveyard`
Expected: PASS for the eight new tests. Existing tests still pass.

Run: `npm run typecheck --workspace=skill-graveyard`
Expected: tsc succeeds. (`WRAP_WIDTH` deletion will cause TS errors in three places — that's Task 8; for now, **temporarily** keep `const WRAP_WIDTH = 80;` in place to keep types clean. Delete in Task 8.)

Correction for Step 3: keep the `const WRAP_WIDTH = 80;` line for now alongside the new constants. The new constants are added; `WRAP_WIDTH` deletion is deferred to Task 8.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts packages/skill-graveyard/src/format.test.ts
git commit -m "feat(format): add getTerminalWidth and truncate helpers"
```

---

## Task 2: Thread `width` through `FormatOptions` (no behavior change)

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts` — extend three option interfaces and resolve `W` at the top of each public formatter

- [ ] **Step 1: Locate the three option interfaces**

In `format.ts`:
- `FormatOptions` at line 28 (used by `formatReportSections`, `formatReport`)
- Inline option type on `formatPruneReport` (`{ color: boolean }`, line 403)
- Inline option type on `formatSuggestReport` (`{ color: boolean }`, line 616)
- Inline option type on `formatCostReport` — locate via `grep -n "formatCostReport" format.ts`
- `ProjectsFormatOptions` at line 724
- Inline option type on `formatOutdatedReport` — locate via `grep -n "formatOutdatedReport" format.ts`

- [ ] **Step 2: Extend each option type to include `width?: number`**

Update `FormatOptions` at line 28-31:

```ts
interface FormatOptions {
  color: boolean;
  filter?: Category;
  width?: number;
}
```

Update `ProjectsFormatOptions`:

```ts
interface ProjectsFormatOptions {
  color: boolean;
  topPerProject?: number;
  width?: number;
}
```

For the inline option types on `formatPruneReport`, `formatSuggestReport`, `formatCostReport`, `formatOutdatedReport`, change each from `opts: { color: boolean }` to `opts: { color: boolean; width?: number }`.

- [ ] **Step 3: Resolve `W` once at the top of each public formatter**

For every `export function format*Report(...)` and `formatReportSections`, add as the first line of the body (after the existing `const c = colors(opts.color);`):

```ts
const W = opts.width ?? getTerminalWidth();
```

Do not use `W` yet — that's per-section refactoring (Tasks 3-7). This step only establishes the variable.

- [ ] **Step 4: Run typecheck and tests**

Run: `npm run typecheck --workspace=skill-graveyard && npm test --workspace=skill-graveyard`
Expected: typecheck PASS, tests PASS. No behavior change.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts
git commit -m "refactor(format): thread injectable width through FormatOptions"
```

---

## Task 3: Refactor `formatActiveSection`

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts:198-222`
- Modify: `packages/skill-graveyard/src/format.test.ts` (add tests)

`formatActiveSection` row shape (`format.ts:217-219`):
```
  ${name.padEnd(nameW)}  ${green}${bar(16)}${reset} ${calls(padStart 3)}  ${dim}${last(padEnd lastW)}${reset}  ${dim}${src}${reset}
```

Visible fixed chars per row: `2 (leading) + 2 (after-name) + 1 (after-bar) + 3 (calls) + 2 (after-calls) + 2 (after-last) = 12` plus `lastW`. So `fixedNoFlex = 12 + lastW`. Flexible columns: `name`, `bar` (default 16), `source`.

- [ ] **Step 1: Write failing tests**

Add to `packages/skill-graveyard/src/format.test.ts`:

```ts
import { formatReport } from "./format.js";
import type { AuditReport } from "./audit.js";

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
  };
}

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
  // The bar uses "█" — assert it's absent.
  assert.ok(!out.includes("█"), "bar dropped on extremely narrow terminal");
});
```

- [ ] **Step 2: Run tests, verify failure**

Run: `npm test --workspace=skill-graveyard`
Expected: the three new tests FAIL (current code does not truncate or drop the bar).

- [ ] **Step 3: Refactor `formatActiveSection`**

Change the signature at `format.ts:198` to accept `W`:

```ts
function formatActiveSection(rows: AuditRow[], c: typeof C, W: number): string[] {
```

Update both callsites in `formatReportSections` (around `format.ts:133`) and `formatReport` (locate via grep) to pass `W`:

```ts
sections.push(formatActiveSection(rows, c, W).join("\n"));
```

Replace the body of `formatActiveSection` (lines 199-221) with:

```ts
function formatActiveSection(rows: AuditRow[], c: typeof C, W: number): string[] {
  const max = Math.max(...rows.map((r) => r.usage?.totalCalls ?? 0));
  const lastW = Math.max(
    ...rows.map((r) => relativeTime(r.usage?.lastCallAt ?? null).length),
  );
  const naturalName = Math.max(...rows.map((r) => r.invokeName.length));
  const naturalSource = Math.max(...rows.map((r) => sourceLabel(r).length));

  // Layout: "  {name}  {bar} {calls:3}  {last}  {source}"
  // Fixed (non-flex): 2 + 2 + 1 + 3 + 2 + 2 + lastW = 12 + lastW
  const fixedNoFlex = 12 + lastW;
  const available = Math.max(0, W - fixedNoFlex);

  let barW = BAR_WIDTH;
  let nameW = naturalName;
  let sourceW = naturalSource;

  // Shrink in priority order: source → name → bar.
  let excess = barW + nameW + sourceW - available;
  if (excess > 0) {
    const sourceShrink = Math.min(excess, sourceW - MIN_SOURCE_WIDTH);
    sourceW -= Math.max(0, sourceShrink);
    excess = barW + nameW + sourceW - available;
  }
  if (excess > 0) {
    const nameShrink = Math.min(excess, nameW - MIN_NAME_WIDTH);
    nameW -= Math.max(0, nameShrink);
    excess = barW + nameW + sourceW - available;
  }
  if (excess > 0) {
    const newBarW = barW - excess;
    barW = newBarW >= MIN_BAR_WIDTH ? newBarW : 0;
  }

  const lines: string[] = [];
  lines.push(
    `${c.green}${c.bold}ACTIVE (${rows.length})${c.reset}  ${c.dim}installed and invoked — keep${c.reset}`,
  );

  for (const r of rows) {
    const calls = r.usage?.totalCalls ?? 0;
    const callsStr = String(calls).padStart(3);
    const last = relativeTime(r.usage?.lastCallAt ?? null).padEnd(lastW);
    const src = truncate(sourceLabel(r), sourceW).padEnd(sourceW);
    const name = truncate(r.invokeName, nameW).padEnd(nameW);
    if (barW > 0) {
      const b = bar(calls, max, barW);
      lines.push(
        `  ${name}  ${c.green}${b}${c.reset} ${callsStr}  ${c.dim}${last}${c.reset}  ${c.dim}${src}${c.reset}`,
      );
    } else {
      lines.push(
        `  ${name}  ${callsStr}  ${c.dim}${last}${c.reset}  ${c.dim}${src}${c.reset}`,
      );
    }
  }
  return lines;
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test --workspace=skill-graveyard`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts packages/skill-graveyard/src/format.test.ts
git commit -m "feat(format): adaptive width for active section"
```

---

## Task 4: Refactor `formatMissingSection`

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts:224-242`
- Modify: `packages/skill-graveyard/src/format.test.ts`

`formatMissingSection` row shape (`format.ts:236-238`):
```
  ${name.padEnd(skillW)}  ${calls(padStart 3)} calls  ${dim}(${last})${reset}
```

No bar, no source. Only one flexible column (`name`). Fixed = `2 (leading) + 2 (sep) + 3 (calls) + " calls  " (8) + "(" (1) + lastW + ")" (1) = 17 + lastW`. (Use `relativeTime` length actual.)

- [ ] **Step 1: Write failing test**

Append to `format.test.ts`:

```ts
test("formatMissingSection: narrow terminal truncates name", () => {
  const report = makeAuditReport([
    { invokeName: "this-is-an-extremely-long-missing-skill-name", category: "missing", totalCalls: 2 },
  ]);
  const out = formatReport(report, { color: false, width: 50 });
  assert.ok(out.includes("…"), "missing-section name truncates");
  assert.ok(!out.includes("this-is-an-extremely-long-missing-skill-name"), "full name truncated");
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `npm test --workspace=skill-graveyard`
Expected: new test FAIL.

- [ ] **Step 3: Refactor `formatMissingSection`**

Change signature to accept `W`:

```ts
function formatMissingSection(rows: AuditRow[], c: typeof C, W: number): string[] {
```

Update callsite in `formatReportSections` (line ~138) to pass `W`.

Replace body (lines 225-241) with:

```ts
function formatMissingSection(rows: AuditRow[], c: typeof C, W: number): string[] {
  const lines: string[] = [];
  lines.push(
    `${c.cyan}${c.bold}MISSING (${rows.length})${c.reset}  ${c.dim}resolved but source not located — project-scoped or external framework${c.reset}`,
  );
  const lastW = Math.max(
    ...rows.map((r) => relativeTime(r.usage?.lastCallAt ?? null).length),
  );
  // Layout: "  {name}  {calls:3} calls  ({last})"
  // Fixed (non-flex): 2 + 2 + 3 + 8 + 1 + lastW + 1 = 17 + lastW
  const fixedNoFlex = 17 + lastW;
  const naturalName = Math.max(
    "skill".length,
    ...rows.map((r) => r.invokeName.length),
  );
  const nameW = Math.max(
    MIN_NAME_WIDTH,
    Math.min(naturalName, Math.max(0, W - fixedNoFlex)),
  );
  for (const r of rows) {
    const calls = r.usage?.totalCalls ?? 0;
    const last = relativeTime(r.usage?.lastCallAt ?? null);
    const name = truncate(r.invokeName, nameW).padEnd(nameW);
    lines.push(
      `  ${name}  ${String(calls).padStart(3)} calls  ${c.dim}(${last})${c.reset}`,
    );
  }
  lines.push(`  ${c.dim}→ skill-graveyard suggest    for actionable classification${c.reset}`);
  return lines;
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test --workspace=skill-graveyard`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts packages/skill-graveyard/src/format.test.ts
git commit -m "feat(format): adaptive width for missing section"
```

---

## Task 5: Refactor Dead Plugin Rollups (inside `formatDeadSection`)

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts:275-340` (the plugin-rollups block)
- Modify: `packages/skill-graveyard/src/format.test.ts`

Row shape (`format.ts:302-307`):
```
    ${pluginLabel.padEnd(pluginW)}  ${dim}${skills.padEnd(skillsW)}${reset}  claude /plugin remove ${name}@${scope}
```

Per spec: the `claude /plugin remove` command suffix is **never** truncated. Only `pluginLabel` (the leading column) is capped. The line may exceed `W` — that's expected; terminal soft-wraps.

- [ ] **Step 1: Write failing test**

Append to `format.test.ts`:

```ts
test("formatDeadSection: plugin rollup truncates label but keeps command intact", () => {
  const report: AuditReport = {
    windowDays: 30,
    sessionsAnalyzed: 100,
    totalSkillCalls: 50,
    totalErroredCalls: 0,
    rows: [],
    pluginGroups: [
      {
        pluginName: "extremely-long-plugin-name-that-overflows",
        pluginScope: "user",
        totalSkills: 5,
        names: ["a", "b", "c", "d", "e"],
      },
    ],
  };
  const out = formatReport(report, { color: false, width: 50 });
  // Truncated label appears with ellipsis somewhere.
  assert.ok(out.includes("…"), "plugin label truncated");
  // Full command stays intact for copy-paste.
  assert.ok(
    out.includes("claude /plugin remove extremely-long-plugin-name-that-overflows@user"),
    "full command preserved verbatim",
  );
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `npm test --workspace=skill-graveyard`
Expected: new test FAIL.

- [ ] **Step 3: Refactor the plugin-rollups block**

Change `formatDeadSection` signature to accept `W`:

```ts
function formatDeadSection(
  deadRows: AuditRow[],
  rollups: PluginGroup[],
  windowDays: number,
  c: typeof C,
  W: number,
): string[] {
```

Update the callsite in `formatReportSections` (line ~150) to pass `W`.

Inside the `if (rollups.length)` block at `format.ts:294-309`, replace:

```ts
if (rollups.length) {
  lines.push(
    `  ${c.bold}plugin rollups (${rollups.length})${c.reset}  ${c.dim}every skill of the plugin is dead — uninstall whole plugin${c.reset}`,
  );
  const pluginW = Math.max(
    ...rollups.map((g) => `plugin:${g.pluginName}`.length),
  );
  const skillsW = Math.max(...rollups.map((g) => `${g.totalSkills} skills`.length));
  for (const g of rollups) {
    const label = `plugin:${g.pluginName}`.padEnd(pluginW);
    const skills = `${g.totalSkills} ${g.totalSkills === 1 ? "skill" : "skills"}`.padEnd(skillsW);
    lines.push(
      `    ${label}  ${c.dim}${skills}${c.reset}  claude /plugin remove ${g.pluginName}@${g.pluginScope}`,
    );
  }
  lines.push("");
}
```

with:

```ts
if (rollups.length) {
  lines.push(
    `  ${c.bold}plugin rollups (${rollups.length})${c.reset}  ${c.dim}every skill of the plugin is dead — uninstall whole plugin${c.reset}`,
  );
  const naturalLabel = Math.max(
    ...rollups.map((g) => `plugin:${g.pluginName}`.length),
  );
  const skillsW = Math.max(...rollups.map((g) => `${g.totalSkills} skills`.length));
  // Layout: "    {label}  {dim skills}  claude /plugin remove ..."
  // Cap only `label`. Command is appended verbatim; may soft-wrap.
  // Reserve for the prefix only: 4 (leading) + 2 (sep) + skillsW + 2 (sep) + a short token like
  // "claude /plugin re…" — but we deliberately DO NOT budget against the command.
  // Use W minus the non-command prefix overhead to cap label.
  const prefixOverhead = 4 + 2 + skillsW + 2; // not counting label or command
  const labelCap = Math.max(
    MIN_NAME_WIDTH,
    Math.min(naturalLabel, Math.max(0, W - prefixOverhead)),
  );
  for (const g of rollups) {
    const label = truncate(`plugin:${g.pluginName}`, labelCap).padEnd(labelCap);
    const skills = `${g.totalSkills} ${g.totalSkills === 1 ? "skill" : "skills"}`.padEnd(skillsW);
    lines.push(
      `    ${label}  ${c.dim}${skills}${c.reset}  claude /plugin remove ${g.pluginName}@${g.pluginScope}`,
    );
  }
  lines.push("");
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test --workspace=skill-graveyard`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts packages/skill-graveyard/src/format.test.ts
git commit -m "feat(format): adaptive width for dead plugin rollups"
```

---

## Task 6: Refactor `formatCostTable`

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts:588-606`
- Modify: `packages/skill-graveyard/src/format.test.ts`

Row shape (`format.ts:600-602`):
```
  ${name.padEnd(nameW)}  ${dim}${src.padEnd(sourceW)}${reset}  ${dim}${desc:4} t × ${inv:3}/${loaded:3} ses${reset}  ${color}${waste:8}${reset}
```

Fixed bits: `2 + 2 + 2 + 4 + " t × " (5) + 3 + "/" (1) + 3 + " ses" (4) + 2 + 8 = 36`. Flexible: `name`, `source`.

- [ ] **Step 1: Write failing test**

Append to `format.test.ts`:

```ts
import { formatCostReport } from "./format.js";
import type { CostReport } from "./cost.js";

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
    totalWaste: 500,
    perSkill: rows.map((r) => ({
      invokeName: r.invokeName,
      source: r.source,
      descTokens: r.descTokens ?? 100,
      sessionsInvoked: 5,
      sessionsLoaded: 50,
      waste: 0,
    })),
  } as CostReport;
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
```

- [ ] **Step 2: Run test, verify failure**

Run: `npm test --workspace=skill-graveyard`
Expected: new test FAIL.

- [ ] **Step 3: Refactor `formatCostTable`**

Change signature:

```ts
function formatCostTable(rows: SkillCost[], c: typeof C, W: number): string[] {
```

Update both callsites in `formatCostReport` (`format.ts:566`, `format.ts:574`) to pass `W`.

Replace body (lines 589-605) with:

```ts
function formatCostTable(rows: SkillCost[], c: typeof C, W: number): string[] {
  const naturalName = Math.max(...rows.map((r) => r.invokeName.length));
  const naturalSource = Math.max(...rows.map((r) => r.source.length));
  // Layout: "  {name}  {dim source}  {dim desc t × inv/loaded ses}  {waste:8}"
  // Fixed non-flex: 2 + 2 + 2 + 4 + 5 + 3 + 1 + 3 + 4 + 2 + 8 = 36
  const fixedNoFlex = 36;
  const available = Math.max(0, W - fixedNoFlex);
  let nameW = naturalName;
  let sourceW = naturalSource;
  let excess = nameW + sourceW - available;
  if (excess > 0) {
    const sourceShrink = Math.min(excess, sourceW - MIN_SOURCE_WIDTH);
    sourceW -= Math.max(0, sourceShrink);
    excess = nameW + sourceW - available;
  }
  if (excess > 0) {
    const nameShrink = Math.min(excess, nameW - MIN_NAME_WIDTH);
    nameW -= Math.max(0, nameShrink);
  }

  const lines: string[] = [];
  for (const r of rows) {
    const name = truncate(r.invokeName, nameW).padEnd(nameW);
    const src = truncate(r.source, sourceW).padEnd(sourceW);
    const desc = String(r.descTokens).padStart(4);
    const inv = String(r.sessionsInvoked).padStart(3);
    const loaded = String(r.sessionsLoaded).padStart(3);
    const waste = formatTokens(r.waste).padStart(8);
    lines.push(
      `  ${name}  ${c.dim}${src}${c.reset}  ` +
        `${c.dim}${desc} t × ${inv}/${loaded} ses${c.reset}  ` +
        `${r.waste > 0 ? c.red : c.green}${waste}${c.reset}`,
    );
  }
  return lines;
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test --workspace=skill-graveyard`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts packages/skill-graveyard/src/format.test.ts
git commit -m "feat(format): adaptive width for cost table"
```

---

## Task 7: Refactor `formatProjectBlock`

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts:764-800`
- Modify: `packages/skill-graveyard/src/format.test.ts`

Row shape (`format.ts:792-794`):
```
  ${marker(1)} ${nameColor}${name.padEnd(nameW)}${reset}  ${dim}${calls:4}×${reset}
```

Fixed: `2 (leading) + 1 (marker) + 1 (sep) + 2 (sep) + 4 (calls) + 1 (×) = 11`. Only `name` is flexible.

- [ ] **Step 1: Write failing test**

Append to `format.test.ts`:

```ts
import { formatProjectsReport } from "./format.js";
import type { ProjectsReport } from "./projects.js";

test("formatProjectBlock: narrow terminal truncates skill name", () => {
  const report: ProjectsReport = {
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
  } as ProjectsReport;
  const out = formatProjectsReport(report, { color: false, width: 50 });
  assert.ok(out.includes("…"), "skill name truncated in project block");
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `npm test --workspace=skill-graveyard`
Expected: new test FAIL.

- [ ] **Step 3: Refactor `formatProjectBlock`**

Change signature:

```ts
function formatProjectBlock(
  p: ProjectStat,
  topN: number,
  c: typeof C,
  W: number,
): string[] {
```

Update the callsite in `formatProjectsReport` (`format.ts:754`) to pass `W`.

Replace body (lines 769-799) with:

```ts
function formatProjectBlock(
  p: ProjectStat,
  topN: number,
  c: typeof C,
  W: number,
): string[] {
  const lines: string[] = [];
  const path = shortenPath(p.displayPath);
  const summary =
    `${c.dim}${p.sessions} ses, ${p.totalCalls} calls, ${p.uniqueSkills} skills${c.reset}` +
    (p.totalErrored > 0 ? ` ${c.red}· ${p.totalErrored} errored${c.reset}` : "");
  lines.push(`${c.bold}${path}${c.reset}  ${summary}`);

  const top = p.skills.slice(0, topN);
  const more = p.skills.length - top.length;
  const naturalName = top.length ? Math.max(...top.map((s) => s.invokeName.length)) : 0;
  // Layout: "  {marker(1)} {name}  {calls:4}×"
  // Fixed non-flex: 2 + 1 + 1 + 2 + 4 + 1 = 11
  const fixedNoFlex = 11;
  const nameW = Math.max(
    MIN_NAME_WIDTH,
    Math.min(naturalName, Math.max(0, W - fixedNoFlex)),
  );
  for (const s of top) {
    let marker = " ";
    let nameColor = "";
    if (!s.installed) {
      if (s.errored > 0) {
        marker = `${c.red}✗${c.reset}`;
        nameColor = c.red;
      } else {
        marker = `${c.yellow}?${c.reset}`;
        nameColor = c.yellow;
      }
    }
    const calls = String(s.calls).padStart(4);
    const name = truncate(s.invokeName, nameW).padEnd(nameW);
    lines.push(
      `  ${marker} ${nameColor}${name}${c.reset}  ${c.dim}${calls}×${c.reset}`,
    );
  }
  if (more > 0) {
    lines.push(`  ${c.dim}…and ${more} more${c.reset}`);
  }
  return lines;
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test --workspace=skill-graveyard`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts packages/skill-graveyard/src/format.test.ts
git commit -m "feat(format): adaptive width for project block"
```

---

## Task 8: Make `wrapNames` Callsites Adaptive

**Files:**
- Modify: `packages/skill-graveyard/src/format.ts` — three callsites of `wrapNames`, remove `WRAP_WIDTH` constant

Callsites (use `grep -n "WRAP_WIDTH" packages/skill-graveyard/src/format.ts` to confirm):
- `formatHallucinatedSection` (~line 267)
- `formatDeadSection` (~line 322) — inside the per-source-kind tail-wrap block
- `formatSuggestReport` (~lines 692, 708)

- [ ] **Step 1: Write failing test**

Append to `format.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test, verify failure**

Run: `npm test --workspace=skill-graveyard`
Expected: FAIL (current code uses fixed `WRAP_WIDTH = 80` regardless of `width`).

- [ ] **Step 3: Pass `W` to each `wrapNames` callsite**

Change `formatHallucinatedSection` signature:

```ts
function formatHallucinatedSection(rows: AuditRow[], c: typeof C, W: number): string[] {
```

Update its callsite in `formatReportSections` to pass `W`. Inside, change `format.ts:267`:

```ts
const tailLines = wrapNames(tailNames, "    ", W);
```

In `formatDeadSection` (already takes `W` from Task 5), change `format.ts:322` (inside the per-source-kind block):

```ts
for (const l of wrapNames(g.names, "      ", W)) {
```

In `formatSuggestReport` (already has `const W = …` from Task 2), change both callsites (around lines 692 and 708):

```ts
for (const l of wrapNames(
  list.map((e) => e.invokeName),
  "    ",
  W,
)) {
```

```ts
for (const l of wrapNames(tagged, "  ", W)) {
```

Delete the line `const WRAP_WIDTH = 80;` from the constants block at the top of the file (kept temporarily in Task 1).

- [ ] **Step 4: Run tests, verify pass**

Run: `npm run typecheck --workspace=skill-graveyard && npm test --workspace=skill-graveyard`
Expected: typecheck PASS, tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/skill-graveyard/src/format.ts packages/skill-graveyard/src/format.test.ts
git commit -m "feat(format): adaptive width for wrapNames callsites"
```

---

## Task 9: Final Verification

**Files:** none modified. Verification only.

- [ ] **Step 1: Run full workspace verification**

Run from repo root:
```bash
npm run build --workspace=@skill-graveyard/core
npm run typecheck
npm test
npm run build
```
Expected: ALL PASS across both workspaces (`@skill-graveyard/core` and `skill-graveyard`). `mcp-graveyard` and `memory-graveyard` workspaces unchanged.

- [ ] **Step 2: Manual smoke at three terminal widths**

```bash
COLUMNS=200 npm run dev --workspace=skill-graveyard -- audit
COLUMNS=120 npm run dev --workspace=skill-graveyard -- audit
COLUMNS=80  npm run dev --workspace=skill-graveyard -- audit
COLUMNS=60  npm run dev --workspace=skill-graveyard -- audit
```

Visual check:
- `COLUMNS=200`: identical-looking output to before this PR (no truncation).
- `COLUMNS=120`: most rows untouched; only the longest names truncate.
- `COLUMNS=80`: long names truncate with `…`; bar still rendered.
- `COLUMNS=60`: bar dropped on active section; aggressive truncation; no garbled wrap mid-cell.

If any width produces broken-looking output, investigate before completing.

- [ ] **Step 3: Smoke pipe path (fallback 80)**

```bash
npm run dev --workspace=skill-graveyard -- audit | cat | head -50
```
Expected: width-80 layout (since pipe makes `process.stdout.columns === undefined`, helper falls back to 80). No JSON corruption test needed — `--json` is a separate code path untouched by this PR; just sanity check:

```bash
npm run dev --workspace=skill-graveyard -- audit --json | head -20
```
Expected: valid JSON, no truncation, no `…` anywhere.

- [ ] **Step 4: Close the bead**

```bash
bd close skill-graveyard-bee --reason="adaptive table width landed; format.ts respects process.stdout.columns with fallback 80, capped name/source columns with '…' truncation, bar-graph shrinks/drops to fit; --json path untouched"
```

- [ ] **Step 5: Push (session-close protocol)**

```bash
git pull --rebase
git push
git status   # MUST show "up to date with origin"
bd dolt push
```
