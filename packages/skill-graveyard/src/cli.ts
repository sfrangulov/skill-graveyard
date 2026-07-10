#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runAudit, type Category } from "./audit.js";
import { runCost } from "./cost.js";
import {
  formatCostReport,
  formatJson,
  formatOutdatedReport,
  formatProjectsReport,
  formatPruneReport,
  formatReportSections,
  formatSuggestReport,
} from "./format.js";
import { runOutdated } from "./outdated.js";
import { buildSkillUseReceipt } from "./receipt.js";
import {
  resolveClaudePaths,
  shouldAnimate,
  Spinner,
  streamSections,
} from "@skill-graveyard/core";
import { runPrune, type PruneSourceFilter } from "./prune.js";
import { runProjects } from "./projects.js";
import { runSuggest } from "./suggest.js";

// Read version at runtime so --version stays in sync with package.json.
// Hardcoding it bit us between 0.6.0 and 0.6.1.
const PKG_VERSION: string = (
  JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
  ) as { version: string }
).version;

type Command =
  | "audit"
  | "cost"
  | "help"
  | "outdated"
  | "projects"
  | "prune"
  | "receipt"
  | "suggest"
  | "version";

interface ParsedArgs {
  command: Command;
  days: number;
  json: boolean;
  color: boolean;
  claudeDir?: string;
  auditFilter?: Category;
  pruneApply: boolean;
  pruneOnly?: PruneSourceFilter;
  noCache: boolean;
  ttlMinutes: number | null;
  noAnimate: boolean;
  noNudge: boolean;
}

const HELP = `skill-graveyard — audit Claude Code skills you actually use

USAGE
  skill-graveyard [audit] [options]
  skill-graveyard prune [options]
  skill-graveyard suggest [options]
  skill-graveyard projects [options]
  skill-graveyard cost [options]
  skill-graveyard receipt [options]
  skill-graveyard outdated [options]
  skill-graveyard --help | --version

COMMANDS
  audit      (default) classify every skill into active | dead | missing | hallucinated
  prune      generate (and optionally execute) removal commands for dead skills
  suggest    classify hallucinated/missing into actionable buckets
  projects   show skill usage broken down per project (cwd from sessions)
  cost       estimate token cost of installed skill metadata vs invocations
  receipt    emit a portable skill-use receipt JSON for installers/auditors
  outdated   check installed plugins / git-tracked skills for upstream updates (network)

COMMON OPTIONS
  --days <n>            window in days (default: 30)
  --json                machine-readable JSON (schema stable across minor versions)
  --plain               script-friendly: implies --no-color --no-animate --no-nudge
  --no-color            disable ANSI colors (also: NO_COLOR=1; FORCE_COLOR=1 forces on)
  --no-animate          disable the spinner + section reveal (also: NO_ANIMATE=1)
  --no-nudge            hide the one-line star nudge (also: NO_NUDGE=1)
  --claude-dir <path>   override Claude home directory (default: ~/.claude)

AUDIT OPTIONS
  --only <category>     filter to one of: active | missing | hallucinated | dead

PRUNE OPTIONS
  --apply               execute unlinks for user/agents skills (plugin removals always print only)
  --only <kind>         filter to one of: user | agents | plugin

OUTDATED OPTIONS
  --no-cache            force re-fetch (ignores cached marketplace + git-ls-remote)
  --ttl <minutes>       cache TTL override (default: 60)

EXAMPLES
  skill-graveyard
  skill-graveyard --days 14
  skill-graveyard prune
  skill-graveyard prune --apply
  skill-graveyard suggest
  skill-graveyard --json | jq '.rows[] | select(.category=="dead") | .invokeName'
  skill-graveyard receipt | jq '.skills[] | select(.action=="consider_disable")'
  skill-graveyard outdated
  skill-graveyard outdated --no-cache

INSIDE CLAUDE CODE
  Install as a skills.sh Agent Skill — Claude auto-discovers it in any session:
    npx skills add sfrangulov/skill-graveyard
`;

export function parseArgs(argv: string[]): ParsedArgs {
  // https://no-color.org/ + clig.dev §1. Env precedence: NO_COLOR (any
  // non-empty) wins; FORCE_COLOR (any non-empty) forces color on when stdout
  // is not a TTY (CI with cooked color, `less -R`, wrapper scripts).
  // Explicit --color / --no-color later in the parser overrides both.
  const noColorEnv = (process.env.NO_COLOR ?? "") !== "";
  const forceColorEnv = (process.env.FORCE_COLOR ?? "") !== "";
  const defaultColor = noColorEnv
    ? false
    : forceColorEnv
      ? true
      : process.stdout.isTTY === true;

  const args: ParsedArgs = {
    command: "audit",
    days: 30,
    json: false,
    color: defaultColor,
    pruneApply: false,
    noCache: false,
    ttlMinutes: null,
    noAnimate: false,
    noNudge: false,
  };

  let i = 0;
  if (argv[0] && !argv[0].startsWith("-")) {
    const cmd = argv[0];
    if (
      cmd === "audit" ||
      cmd === "prune" ||
      cmd === "suggest" ||
      cmd === "cost" ||
      cmd === "projects" ||
      cmd === "receipt" ||
      cmd === "outdated" ||
      cmd === "help"
    ) {
      args.command = cmd;
      i = 1;
    }
  }

  for (; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "-h":
      case "--help":
        args.command = "help";
        break;
      case "-v":
      case "--version":
        args.command = "version";
        break;
      case "--days": {
        const v = argv[++i];
        const n = Number(v);
        if (!Number.isFinite(n) || n <= 0) fatal(`--days requires a positive number, got: ${v}`);
        args.days = n;
        break;
      }
      case "--json":
        args.json = true;
        args.color = false;
        break;
      case "--no-color":
        args.color = false;
        break;
      case "--no-animate":
        args.noAnimate = true;
        break;
      case "--no-nudge":
        args.noNudge = true;
        break;
      case "--plain":
        // clig.dev §2 — single tumbler for scripts: no color, no animation,
        // no star nudge. Combinable with explicit negate-flags (OR-semantics).
        // --json stays orthogonal — it's machine-readable, not "stripped human".
        args.color = false;
        args.noAnimate = true;
        args.noNudge = true;
        break;
      case "--color":
        args.color = true;
        break;
      case "--claude-dir": {
        const v = argv[++i];
        if (!v) fatal("--claude-dir requires a path");
        args.claudeDir = v;
        break;
      }
      case "--apply":
        args.pruneApply = true;
        break;
      case "--no-cache":
        args.noCache = true;
        break;
      case "--ttl": {
        const v = argv[++i];
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) fatal(`--ttl requires a non-negative number, got: ${v}`);
        args.ttlMinutes = n;
        break;
      }
      case "--only": {
        const v = argv[++i];
        if (!v) fatal("--only requires a value");
        if (args.command === "audit") {
          if (v !== "active" && v !== "dead" && v !== "missing" && v !== "hallucinated") {
            fatal(`audit --only must be active|dead|missing|hallucinated, got: ${v}`);
          }
          args.auditFilter = v;
        } else if (args.command === "prune") {
          if (v !== "user" && v !== "agents" && v !== "plugin") {
            fatal(`prune --only must be user|agents|plugin, got: ${v}`);
          }
          args.pruneOnly = v;
        } else {
          fatal(`--only is not valid for the ${args.command} command`);
        }
        break;
      }
      default:
        if (a?.startsWith("-")) fatal(`unknown flag: ${a}`);
    }
  }
  return args;
}

function fatal(msg: string): never {
  process.stderr.write(`error: ${msg}\n`);
  process.exit(2);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.command === "help") {
    process.stdout.write(HELP);
    return;
  }
  if (args.command === "version") {
    process.stdout.write(`skill-graveyard ${PKG_VERSION}\n`);
    return;
  }

  // Hide the parser's "blank screen for several seconds" with a spinner on stderr.
  // No-op when stderr isn't a TTY or when --no-animate / NO_ANIMATE is set, so
  // pipes and CI keep their byte-clean stdout/stderr.
  const spinner = new Spinner();
  const wantAnimate = !args.json && shouldAnimate(process.stdout, args.noAnimate);
  if (wantAnimate) spinner.start("scanning sessions…");

  try {
    if (args.command === "audit") {
      const report = await runAudit({ days: args.days, claudeDir: args.claudeDir });
      spinner.stop();
      if (args.json) {
        process.stdout.write(formatJson(report) + "\n");
      } else {
        const sections = formatReportSections(report, {
          color: args.color,
          filter: args.auditFilter,
        });
        await streamSections(sections, { animate: wantAnimate });
      }
      maybeStarNudge(args);
      return;
    }

    if (args.command === "prune") {
      const report = await runPrune({
        days: args.days,
        apply: args.pruneApply,
        only: args.pruneOnly,
        claudeDir: args.claudeDir,
      });
      spinner.stop();
      if (args.json) {
        process.stdout.write(formatJson(report) + "\n");
      } else {
        process.stdout.write(formatPruneReport(report, { color: args.color }) + "\n");
      }
      const anyFailed = report.applied.some((e) => e.status === "failed");
      if (anyFailed) process.exit(1);
      return;
    }

    if (args.command === "suggest") {
      const report = await runSuggest({ days: args.days, claudeDir: args.claudeDir });
      spinner.stop();
      if (args.json) {
        process.stdout.write(formatJson(report) + "\n");
      } else {
        process.stdout.write(formatSuggestReport(report, { color: args.color }) + "\n");
      }
      return;
    }

    if (args.command === "cost") {
      const report = await runCost({ days: args.days, claudeDir: args.claudeDir });
      spinner.stop();
      if (args.json) {
        process.stdout.write(formatJson(report) + "\n");
      } else {
        process.stdout.write(formatCostReport(report, { color: args.color }) + "\n");
      }
      return;
    }

    if (args.command === "projects") {
      const report = await runProjects({ days: args.days, claudeDir: args.claudeDir });
      spinner.stop();
      if (args.json) {
        process.stdout.write(formatJson(report) + "\n");
      } else {
        process.stdout.write(formatProjectsReport(report, { color: args.color }) + "\n");
      }
      return;
    }

    if (args.command === "receipt") {
      const report = await runAudit({ days: args.days, claudeDir: args.claudeDir });
      const receipt = buildSkillUseReceipt(report, { sourceVersion: PKG_VERSION });
      spinner.stop();
      process.stdout.write(formatJson(receipt) + "\n");
      return;
    }

    if (args.command === "outdated") {
      const report = await runOutdated({
        claudeDir: resolveClaudePaths(args.claudeDir).claudeDir,
        ttlMinutes: args.ttlMinutes ?? undefined,
        noCache: args.noCache,
      });
      spinner.stop();
      if (args.json) {
        process.stdout.write(formatJson(report) + "\n");
      } else {
        process.stdout.write(formatOutdatedReport(report, { color: args.color }) + "\n");
      }
      return;
    }
  } finally {
    spinner.stop();
  }
}

// Only run when invoked as the entry point. The naive comparison
// `process.argv[1] === fileURLToPath(import.meta.url)` is wrong whenever any
// symlink sits between the user-facing path and the real file: the npx/global
// bin shim is always a symlink to dist/cli.js, and macOS /tmp resolves through
// /private/tmp. realpathSync canonicalizes both sides so they actually match.
// 0.6.2 shipped the naive form and produced 0 bytes of output via npx — that's
// what this is fixing.
const REPO_URL = "https://github.com/sfrangulov/skill-graveyard";

// One-line, opt-out star nudge. Human audit view only; --json, non-TTY
// stderr, --no-nudge and NO_NUDGE=1 all suppress it, so pipes and CI stay
// byte-clean. Rationale: the install audience runs `npx` but almost never
// visits the repo page (7 unique repo visitors vs 64 cloners over 14d) —
// the terminal is the only surface where they actually show up.
function maybeStarNudge(args: ParsedArgs): void {
  if (args.json || args.noNudge) return;
  if ((process.env.NO_NUDGE ?? "") !== "") return;
  if (process.stderr.isTTY !== true) return;
  process.stderr.write(
    `\n★ useful? ${REPO_URL} — a star helps others find it (--no-nudge to hide)\n`,
  );
}

function isEntryPoint(): boolean {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
