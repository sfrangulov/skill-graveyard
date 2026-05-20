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
