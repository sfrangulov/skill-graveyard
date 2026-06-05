import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./cli.js";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const PKG_VERSION = (
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8")) as {
    version: string;
  }
).version;

function withEnv<T>(env: Record<string, string | undefined>, fn: () => T): T {
  const original: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    original[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(env)) {
      const orig = original[key];
      if (orig === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = orig;
      }
    }
  }
}

function withTTY<T>(isTTY: boolean, fn: () => T): T {
  const original = process.stdout.isTTY;
  Object.defineProperty(process.stdout, "isTTY", {
    value: isTTY,
    configurable: true,
  });
  try {
    return fn();
  } finally {
    Object.defineProperty(process.stdout, "isTTY", {
      value: original,
      configurable: true,
    });
  }
}

test("NO_COLOR=1 disables color even on a TTY", () => {
  withEnv({ NO_COLOR: "1" }, () => {
    withTTY(true, () => {
      const args = parseArgs([]);
      assert.equal(args.color, false);
    });
  });
});

test("NO_COLOR with any non-empty value disables color on a TTY", () => {
  withEnv({ NO_COLOR: "true" }, () => {
    withTTY(true, () => {
      const args = parseArgs([]);
      assert.equal(args.color, false);
    });
  });
});

test("NO_COLOR='' (empty string) does not disable color", () => {
  withEnv({ NO_COLOR: "" }, () => {
    withTTY(true, () => {
      const args = parseArgs([]);
      assert.equal(args.color, true);
    });
  });
});

test("NO_COLOR unset on a TTY keeps color enabled", () => {
  withEnv({ NO_COLOR: undefined }, () => {
    withTTY(true, () => {
      const args = parseArgs([]);
      assert.equal(args.color, true);
    });
  });
});

test("Explicit --color overrides NO_COLOR", () => {
  withEnv({ NO_COLOR: "1" }, () => {
    withTTY(true, () => {
      const args = parseArgs(["--color"]);
      assert.equal(args.color, true);
    });
  });
});

test("Explicit --no-color disables color regardless of env", () => {
  withEnv({ NO_COLOR: undefined }, () => {
    withTTY(true, () => {
      const args = parseArgs(["--no-color"]);
      assert.equal(args.color, false);
    });
  });
});

test("Non-TTY stdout keeps color disabled even without NO_COLOR", () => {
  withEnv({ NO_COLOR: undefined }, () => {
    withTTY(false, () => {
      const args = parseArgs([]);
      assert.equal(args.color, false);
    });
  });
});

test("--version reports the version from package.json", () => {
  // Regression for the 0.6.1 mishap where the version string was hardcoded
  // and quietly drifted from the published package.json. Spawn the actual
  // CLI binary so we exercise the same code path users hit.
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "src/cli.ts", "--version"],
    { encoding: "utf-8", cwd: REPO_ROOT },
  );
  assert.equal(result.status, 0, `cli exited non-zero: ${result.stderr}`);
  assert.equal(result.stdout.trim(), `skill-graveyard ${PKG_VERSION}`);
});

test("CLI runs when invoked through a symlink (e.g. npx bin shim)", async () => {
  // Regression for the 0.6.2 mishap where the entry-point guard compared
  // process.argv[1] (the symlink path) to fileURLToPath(import.meta.url)
  // (the real path), so npx invocations got 0 bytes of output. Reproduce by
  // creating a symlink to src/cli.ts and invoking node through it.
  const { mkdtemp, symlink, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");

  const dir = await mkdtemp(join(tmpdir(), "skg-symlink-"));
  try {
    const linkPath = join(dir, "skill-graveyard-shim.ts");
    await symlink(join(REPO_ROOT, "src", "cli.ts"), linkPath);
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", linkPath, "--version"],
      { encoding: "utf-8", cwd: REPO_ROOT },
    );
    assert.equal(result.status, 0, `cli exited non-zero: ${result.stderr}`);
    assert.equal(result.stdout.trim(), `skill-graveyard ${PKG_VERSION}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("parseArgs recognizes 'outdated' as a command", () => {
  const args = parseArgs(["outdated"]);
  assert.equal(args.command, "outdated");
});

test("parseArgs recognizes 'receipt' as a command", () => {
  const args = parseArgs(["receipt"]);
  assert.equal(args.command, "receipt");
});

test("parseArgs --no-cache sets noCache true", () => {
  const args = parseArgs(["outdated", "--no-cache"]);
  assert.equal(args.noCache, true);
});

test("parseArgs --ttl parses minutes as a non-negative number", () => {
  const args = parseArgs(["outdated", "--ttl", "5"]);
  assert.equal(args.ttlMinutes, 5);
});

test("parseArgs --ttl 0 is allowed (effectively forces refetch)", () => {
  const args = parseArgs(["outdated", "--ttl", "0"]);
  assert.equal(args.ttlMinutes, 0);
});

test("parseArgs defaults: noCache=false, ttlMinutes=null", () => {
  const args = parseArgs([]);
  assert.equal(args.noCache, false);
  assert.equal(args.ttlMinutes, null);
});

// FORCE_COLOR (canon §1 gap): forces color even on non-TTY. NO_COLOR wins.

test("FORCE_COLOR=1 forces color on non-TTY", () => {
  withEnv({ NO_COLOR: undefined, FORCE_COLOR: "1" }, () => {
    withTTY(false, () => {
      const args = parseArgs([]);
      assert.equal(args.color, true);
    });
  });
});

test("FORCE_COLOR with any non-empty value forces color on non-TTY", () => {
  withEnv({ NO_COLOR: undefined, FORCE_COLOR: "true" }, () => {
    withTTY(false, () => {
      const args = parseArgs([]);
      assert.equal(args.color, true);
    });
  });
});

test("FORCE_COLOR='' (empty string) does not force color on non-TTY", () => {
  withEnv({ NO_COLOR: undefined, FORCE_COLOR: "" }, () => {
    withTTY(false, () => {
      const args = parseArgs([]);
      assert.equal(args.color, false);
    });
  });
});

test("NO_COLOR has priority over FORCE_COLOR", () => {
  withEnv({ NO_COLOR: "1", FORCE_COLOR: "1" }, () => {
    withTTY(true, () => {
      const args = parseArgs([]);
      assert.equal(args.color, false);
    });
  });
});

test("Explicit --no-color overrides FORCE_COLOR", () => {
  withEnv({ NO_COLOR: undefined, FORCE_COLOR: "1" }, () => {
    withTTY(false, () => {
      const args = parseArgs(["--no-color"]);
      assert.equal(args.color, false);
    });
  });
});

// --plain aggregator (canon §2): script-friendly tumbler.

test("--plain sets color=false, noAnimate=true, noNudge=true", () => {
  withEnv({ NO_COLOR: undefined, FORCE_COLOR: undefined }, () => {
    withTTY(true, () => {
      const args = parseArgs(["--plain"]);
      assert.equal(args.color, false);
      assert.equal(args.noAnimate, true);
      assert.equal(args.noNudge, true);
    });
  });
});

test("--plain does not flip --json", () => {
  withTTY(true, () => {
    const args = parseArgs(["--plain", "--json"]);
    assert.equal(args.json, true);
    assert.equal(args.color, false);
  });
});

test("--plain composes with explicit --no-animate / --no-nudge (no conflict)", () => {
  withTTY(true, () => {
    const args = parseArgs(["--no-animate", "--plain", "--no-nudge"]);
    assert.equal(args.color, false);
    assert.equal(args.noAnimate, true);
    assert.equal(args.noNudge, true);
  });
});

test("--plain followed by --color is still overridable", () => {
  // Later flags override; this documents the precedence rather than locking
  // a contract — users who want color should not pass --plain.
  withTTY(true, () => {
    const args = parseArgs(["--plain", "--color"]);
    assert.equal(args.color, true);
    assert.equal(args.noAnimate, true);
    assert.equal(args.noNudge, true);
  });
});
