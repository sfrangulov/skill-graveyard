# Adaptive Table Width for Human Output

Date: 2026-05-20
Bead: skill-graveyard-bee (P1)
Canon: docs/research/2026-05-18-tui-best-practices-research.md §4 (Textual width unpredictability), §6/T8 (CC-agent windows often narrow)

## Problem

`packages/skill-graveyard/src/format.ts` (892 LOC) builds every human-output table by computing column widths from the longest content (`Math.max(...rows.map(r => r.invokeName.length))`) and then pad-extending with `padEnd`/`padStart`. There is no ceiling derived from the terminal. On an 80-column terminal — or any narrow Claude Code agent pane — long skill names, plugin labels, or source paths push lines past the right edge, the bar graph and trailing dim text wrap mid-cell, and the layout collapses into noise.

## Goals

1. Read `process.stdout.columns` with fallback `80`.
2. Cap `name` and `source` columns and truncate overflow with `…`.
3. Bar graph never exceeds the remaining space on the line.
4. No regression in `--json` output and no regression in non-TTY usage (fallback path).

Non-goals:
- Reworking JSON output (separate code path via `formatJson`).
- Live SIGWINCH redraw (single render per command; resize during run not handled).
- Truncating copy-pasteable shell commands.

## Architecture

### Width source

One helper in `format.ts`:

```ts
function getTerminalWidth(): number {
  return process.stdout.columns ?? 80;
}
```

Extend the existing `FormatOptions` (and the per-formatter equivalents in `formatPruneReport`, `formatSuggestReport`, `formatCostReport`, `formatOutdatedReport`, `formatProjectsReport`) with an optional injectable `width?: number`. Each formatter resolves once at entry:

```ts
const W = opts.width ?? getTerminalWidth();
```

No changes in `cli.ts`. The fallback chain runs entirely inside `format.ts`. Tests inject `width` directly; they never touch `process.stdout`.

### Truncation helper

A single shared helper:

```ts
function truncate(s: string, max: number): string {
  if (max <= 0) return "";
  if (max === 1) return "…";
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + "…";
}
```

Used everywhere that a column may need to shrink below its natural max.

### Sections in scope

Verified by reading `format.ts`. Only these are table-shaped (pad-aligned columns):

- `formatActiveSection` — `name` + bar + `calls` + `last` + `source`. No command.
- `formatMissingSection` — `name` + `calls` + `last`. No command.
- Dead plugin rollups inside `formatDeadSection` (`format.ts:294-309`) — `pluginLabel` + `skillsCount` + command suffix.
- `formatCostTable` — `name` + `source` + numeric columns.
- `formatProjectBlock` inside `formatProjectsReport` — `marker` + `name` + `calls`.

Also in scope (for consistency, both already use `WRAP_WIDTH = 80` for soft-wrap, just need to switch to `W`):

- `wrapNames` calls inside `formatHallucinatedSection` (`format.ts:267`) and `formatSuggestReport` (`format.ts:692, 708`).

Out of scope (prose, no padding to overflow):

- `formatPruneReport` body, `formatOutdatedReport` body, headlines, summaries, hints.

### Layout algorithm (per table section)

1. Compute the **fixed-part** width that participates in alignment: separators + numeric columns (`calls`, `last`, `inv`, `loaded`, `waste`). The copy-pasteable command suffix is NOT part of `fixedPart`.
2. Remainder `R = W − fixedPart`.
3. Allocate `R` among the flexible columns (`name`, `source`, `bar`) using the rules below.
4. Apply `truncate(value, allocatedWidth)` to each flexible cell.
5. `padEnd(allocatedWidth)` so column alignment still holds across rows.
6. For sections with a copy-pasteable command suffix (plugin rollups): append the command verbatim after the padded columns. If the resulting line exceeds `W`, the terminal soft-wraps. We do not budget against the command's width — narrow terminals would otherwise leave name/source with zero allocation, which is worse than a wrapped command.

Allocation rules:

- **bar**: `barW = min(BAR_WIDTH, R − minName − minSource)` where `BAR_WIDTH = 16`, `minName = 12`, `minSource = 10`. If `barW < 4` → drop the bar entirely (replace with a single space separator). Graceful degradation, Unix-style.
- **name**: `nameW = min(naturalMaxName, max(minName, R − barW − sourceW))`
- **source**: `sourceW = min(naturalMaxSource, max(minSource, R − barW − nameW))`

The order matters: bar first (smallest priority — it is decoration), then name (primary identifier — gets remainder), then source (least informative — bounded last).

Constants (top of `format.ts`):

```ts
const BAR_WIDTH = 16;          // already exists
const MIN_NAME_WIDTH = 12;
const MIN_SOURCE_WIDTH = 10;
const MIN_BAR_WIDTH = 4;
const FALLBACK_TERMINAL_WIDTH = 80;
```

### Copy-pasteable commands are never truncated

The dead-plugin-rollup rows end with `claude /plugin remove <plugin>@<scope>`. Rule: the command is appended verbatim after the padded columns, never sliced. If the full line exceeds `W`, the terminal soft-wraps the command onto the next visual line. Soft-wrapped commands are still copy/paste-safe; truncated commands are not.

(`formatPruneReport` also prints commands but as the row's primary content, not as a trailing column — no special handling needed there.)

## Edge cases

- **`--json` output:** `cli.ts` routes JSON requests through `formatJson` (a distinct code path that ignores all of the above). Untouched.
- **Pipe / non-TTY:** `process.stdout.columns` is `undefined` → fallback to `80`. The acceptance criterion is explicit: "fallback 80". Users who pipe to `less -S` accept that they get an 80-col-shaped view; if this becomes painful later, we can revisit by branching on `isTTY`.
- **Very narrow terminal (`W < 40`):** bar is dropped, name truncates to `MIN_NAME_WIDTH = 12`, source to `MIN_SOURCE_WIDTH = 10`. Rows may still exceed `W` if their fixed-part (numbers + command) alone is wider — at that point the terminal soft-wraps, which is the least-bad outcome.
- **ANSI sequences:** `padEnd` is applied to the raw text BEFORE color wrapping (verified at `format.ts:216`, `format.ts:593-598`). `value.length` already reflects visible width. Preserved.
- **`process.stdout.columns === 0`:** Node never reports `0` for a real TTY, but we defend anyway. The helper becomes: `const c = process.stdout.columns; return Number.isFinite(c) && c > 0 ? c : 80;` — this supersedes the simplified `?? 80` version shown earlier.

## Tests

New file: `packages/skill-graveyard/src/format.test.ts` (does not exist yet; tests live next to `audit.ts`, `cli.ts`, etc.).

Cases:

1. `truncate` unit tests — `truncate("abc", 5) === "abc"`, `truncate("abcdefg", 5) === "abcd…"`, `truncate("abc", 1) === "…"`, `truncate("abc", 0) === ""`.
2. `formatAuditReport` with `width: 200`, fixture containing long skill names — output identical to current snapshot (no truncation occurs).
3. `formatAuditReport` with `width: 80`, same fixture — long names get `…`, bar width preserved at `BAR_WIDTH = 16`.
4. `formatAuditReport` with `width: 30` — bar dropped, name/source at minimum widths.
5. Dead-section with plugin rollup, `width: 60` — `plugin:<long-name>` column truncates, but `claude /plugin remove <full-name>@<full-scope>` command is intact (substring match in output).
6. `formatCostReport` with `width: 80` and long source labels — source truncates with `…`, numeric columns unchanged.

No `process.stdout.columns` mocking; tests pass `width` explicitly.

## Implementation plan (rough order)

1. Add constants and helpers (`getTerminalWidth`, `truncate`) at top of `format.ts`.
2. Extend `FormatOptions` and per-formatter option types with `width?: number`.
3. Write the `format.test.ts` unit suite first (TDD).
4. Refactor `formatActiveSection` to use the allocation algorithm. Verify snapshot.
5. Same for `formatMissingSection`, dead-rollups block, `formatCostTable`, projects/suggest tables.
6. Manual smoke: `npm run dev --workspace=skill-graveyard -- audit` at `COLUMNS=80`, `COLUMNS=120`, `COLUMNS=200`, and piped to `cat`.
7. Final `npm run typecheck && npm test && npm run build` from the workspace root.

## Out of scope (filed separately if needed)

- Persisting the chosen width across animation frames in `stream_sections` (`packages/core/src/stream_sections.ts:17`). The streaming path uses its own `process.stdout` access; needs separate audit. Filed as a follow-up bead if regressions surface.
- Adaptive width for `mcp-graveyard` and `memory-graveyard` formatters. Same problem exists in those packages; a separate bead per package keeps this PR scoped.
- SIGWINCH-triggered redraw. Single-render command; resize during run is not a real use case.
