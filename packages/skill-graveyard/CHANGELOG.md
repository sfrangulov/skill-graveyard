# Changelog

## [0.13.0](https://github.com/sfrangulov/skill-graveyard/compare/skill-graveyard@v0.12.0...skill-graveyard@v0.13.0) (2026-07-10)


### Features

* add portable skill use receipt ([#11](https://github.com/sfrangulov/skill-graveyard/issues/11)) ([7e499c3](https://github.com/sfrangulov/skill-graveyard/commit/7e499c360cf7498dc6ff7c5e34b6be8c23e533cc))

## [0.12.0](https://github.com/sfrangulov/skill-graveyard/compare/skill-graveyard@v0.11.1...skill-graveyard@v0.12.0) (2026-05-20)


### Features

* **cli:** FORCE_COLOR, --plain, and JSON stability docs ([f9fd0d4](https://github.com/sfrangulov/skill-graveyard/commit/f9fd0d4c388feeb44b16eff540bf1e512aec7167))
* **cli:** one-line opt-out star nudge after audit ([2caa36f](https://github.com/sfrangulov/skill-graveyard/commit/2caa36f424275c95228a7a4664e36e9246bce96c))
* **format:** adaptive width for active section ([98d883a](https://github.com/sfrangulov/skill-graveyard/commit/98d883a0a6c3787cb64481f68328bb37f8c52834))
* **format:** adaptive width for cost table ([9d0ef51](https://github.com/sfrangulov/skill-graveyard/commit/9d0ef519633023c3b9a8aaa6814e1bdb4fb8b23d))
* **format:** adaptive width for dead plugin rollups ([98bf8c8](https://github.com/sfrangulov/skill-graveyard/commit/98bf8c853ba240c57efbe3bf0a94e966484759dc))
* **format:** adaptive width for missing section ([c88c9a7](https://github.com/sfrangulov/skill-graveyard/commit/c88c9a718a587744841bb01d24dac8558980cb22))
* **format:** adaptive width for project block ([58d1b57](https://github.com/sfrangulov/skill-graveyard/commit/58d1b57fd30720b2c909dc6ea2bc64498caa5d2d))
* **format:** adaptive width for wrapNames callsites ([1afe452](https://github.com/sfrangulov/skill-graveyard/commit/1afe4526531974d027c1880a47a3f69adb85e0eb))
* **format:** add getTerminalWidth and truncate helpers ([30cb9e9](https://github.com/sfrangulov/skill-graveyard/commit/30cb9e9b7396d1ecf47299ef8c01c0b7a0d74fac))


### Bug Fixes

* **format:** clamp active row width when natural source &lt; MIN_SOURCE_WIDTH ([7a06d55](https://github.com/sfrangulov/skill-graveyard/commit/7a06d5567cf8f4d5068c081174c181cc00171869))
* **format:** clamp cost-table row width when natural source &lt; MIN_SOURCE_WIDTH ([5d03bf6](https://github.com/sfrangulov/skill-graveyard/commit/5d03bf6360e95489d406aae06d1c62bfa2cb428d))

## [0.11.1](https://github.com/sfrangulov/skill-graveyard/compare/skill-graveyard@v0.11.0...skill-graveyard@v0.11.1) (2026-05-04)


### Bug Fixes

* align @skill-graveyard/core dependency to ^0.3.0 ([0ec8ae6](https://github.com/sfrangulov/skill-graveyard/commit/0ec8ae662665ce64567123677b4da7221ff8cf06))

## [0.11.0](https://github.com/sfrangulov/skill-graveyard/compare/skill-graveyard@v0.10.0...skill-graveyard@v0.11.0) (2026-05-04)


### Features

* **skill-graveyard:** animate audit with spinner and section reveal ([f9df149](https://github.com/sfrangulov/skill-graveyard/commit/f9df149e5c3d24769e865d7dcecbf0e4e47603c9))

## [0.10.0](https://github.com/sfrangulov/skill-graveyard/compare/skill-graveyard@v0.9.0...skill-graveyard@v0.10.0) (2026-05-01)


### ⚠ BREAKING CHANGES

* **plugin distribution removed.** The Claude Code plugin (slash commands `/skill-graveyard:run` and `/skill-graveyard:audit-skills`) and the marketplace at `.claude-plugin/marketplace.json` are gone. The plugin layout repeatedly collided with skills.sh-bundled SKILLs in the `/skill-graveyard:` namespace and the autocomplete UX never landed cleanly. **The npm CLI binary (`npx skill-graveyard`) and the skills.sh distribution channel are unchanged** — only the slash-command surface is removed.


### Migration

If you previously installed the Claude Code plugin:

```sh
/plugin uninstall skill-graveyard@graveyard
/plugin marketplace remove graveyard
```

Then either keep using `npx skill-graveyard` directly, or install the auto-discovered Agent Skill:

```sh
npx skills add sfrangulov/skill-graveyard
```

The skills.sh install gives Claude the same audit capabilities — Claude auto-invokes the skill when you ask audit-shaped questions in any session ("which skills don't I use?", "clean up my skills"). No slash commands needed.


### Removed

* `commands/run.md` and `commands/audit-skills.md` (slash command prompts)
* Root `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`
* `prepack`/`postpack` scripts that copied `.claude-plugin/` and `commands/` into the npm tarball
* "INSIDE CLAUDE CODE" plugin-install hint in `--help` (replaced with a one-line skills.sh hint)


## [0.9.0](https://github.com/sfrangulov/skill-graveyard/compare/skill-graveyard@v0.8.1...skill-graveyard@v0.9.0) (2026-04-30)


### Features

* **skill-graveyard:** add `/run` slash command router (`commands/run.md`) — pass-through to any subcommand via `/skill-graveyard:run <args>` ([866857c](https://github.com/sfrangulov/skill-graveyard/commit/866857c))
* **skill-graveyard:** document `/run` slash command and skills.sh in `--help` output ([3859480](https://github.com/sfrangulov/skill-graveyard/commit/3859480))


### Distribution

Now also installable as an Agent Skill via [skills.sh](https://skills.sh/):

```sh
npx skills add sfrangulov/skill-graveyard
```

(Same command also installs the sister `mcp-graveyard` skill.)


### Notes

This release was tagged manually because release-please's `extra-files` config used a `../../.claude-plugin/plugin.json` path that release-please-action v4 rejects ("illegal pathing characters"). The broken `extra-files` entry has been removed from `release-please-config.json` in this release; from now on the root `.claude-plugin/plugin.json` version must be bumped manually alongside the package version. A durable fix (moving `.claude-plugin/` and `commands/` from repo root into `packages/skill-graveyard/`) is deferred to a follow-up.
