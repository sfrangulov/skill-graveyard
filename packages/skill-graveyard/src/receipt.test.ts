import test from "node:test";
import assert from "node:assert/strict";
import type { AuditReport } from "./audit.js";
import { buildSkillUseReceipt } from "./receipt.js";

const report: AuditReport = {
  generatedAt: "2026-06-05T21:00:00.000Z",
  windowDays: 30,
  sessionsAnalyzed: 7,
  filesAnalyzed: 9,
  totalSkillCalls: 4,
  totalErroredCalls: 1,
  paths: {
    claudeDir: "/home/alice/.claude",
    projectsDir: "/home/alice/.claude/projects",
    userSkillsDir: "/home/alice/.claude/skills",
    agentsSkillsDir: "/home/alice/.agents/skills",
    pluginsDir: "/home/alice/.claude/plugins",
    installedPluginsJson: "/home/alice/.claude/plugins/installed_plugins.json",
    knownMarketplacesJson: "/home/alice/.claude/plugins/known_marketplaces.json",
  },
  rows: [
    {
      invokeName: "planner",
      category: "active",
      installed: {
        invokeName: "planner",
        bareName: "planner",
        skillDir: "/home/alice/.claude/skills/planner",
        source: { kind: "user", dir: "/home/alice/.claude/skills" },
      },
      usage: {
        invokeName: "planner",
        totalCalls: 3,
        erroredCalls: 0,
        uniqueSessions: 2,
        firstCallAt: "2026-06-01T00:00:00.000Z",
        lastCallAt: "2026-06-04T00:00:00.000Z",
        observedCwds: ["/home/alice/project"],
      },
    },
    {
      invokeName: "dead-skill",
      category: "dead",
      installed: {
        invokeName: "dead-skill",
        bareName: "dead-skill",
        skillDir: "/home/alice/.claude/plugins/foo/skills/dead-skill",
        source: {
          kind: "plugin",
          pluginName: "foo",
          pluginScope: "user",
          dir: "/home/alice/.claude/plugins/foo/skills",
        },
      },
      usage: null,
    },
    {
      invokeName: "external-skill",
      category: "missing",
      installed: null,
      usage: {
        invokeName: "external-skill",
        totalCalls: 1,
        erroredCalls: 0,
        uniqueSessions: 1,
        firstCallAt: "2026-06-03T00:00:00.000Z",
        lastCallAt: "2026-06-03T00:00:00.000Z",
        observedCwds: [],
      },
    },
  ],
  pluginGroups: [],
};

test("buildSkillUseReceipt emits portable lifecycle evidence without path details", () => {
  const receipt = buildSkillUseReceipt(report, { sourceVersion: "0.12.0" });

  assert.equal(receipt.schema, "skill_graveyard.skill_use_receipt.v1");
  assert.deepEqual(receipt.counts, {
    installed: 2,
    active: 1,
    dead: 1,
    missing: 1,
    hallucinated: 0,
  });
  assert.equal(receipt.sourceTool.version, "0.12.0");
  assert.equal(receipt.limits.actedOnNotObservable, true);
  assert.equal(receipt.limits.pathDetailsOmitted, true);

  const active = receipt.skills.find((s) => s.invokeName === "planner");
  assert.ok(active);
  assert.equal(active.action, "keep");
  assert.equal(active.source.kind, "user");
  assert.equal(active.usage.totalCalls, 3);
  assert.equal(active.actedOnObserved, null);

  const dead = receipt.skills.find((s) => s.invokeName === "dead-skill");
  assert.ok(dead);
  assert.equal(dead.action, "consider_disable");
  assert.equal(dead.source.kind, "plugin");
  assert.equal(dead.source.ref, "foo@user");
  assert.equal(dead.invocationObserved, false);

  const serialized = JSON.stringify(receipt);
  assert.equal(serialized.includes("/home/alice"), false);
});
