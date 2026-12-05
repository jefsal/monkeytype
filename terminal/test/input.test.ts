import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { parseCli } from "../src/cli";
import { type Key, keyReader } from "../src/keys";

function reader(): { keys: Key[]; read: (text: string) => void } {
  const keys: Key[] = [];
  return { keys, read: keyReader((key) => keys.push(key)) };
}

void test("cli options", () => {
  assert.deepEqual(parseCli([]), { mode: "time", limit: 30 });
  assert.deepEqual(parseCli(["--time", "15"]), { mode: "time", limit: 15 });
  assert.deepEqual(parseCli(["-w", "25"]), { mode: "words", limit: 25 });
  assert.equal(parseCli(["--help"]), "help");
});

void test("cli rejects invalid usage", () => {
  for (const args of [
    ["--time", "0"],
    ["--time", "1.5"],
    ["--words", "10001"],
    ["--words", ""],
    ["--words"],
    ["--time", "1", "--words", "1"],
    ["--nope"],
    ["nope"],
  ]) {
    assert.throws(() => parseCli(args), Error, args.join(" "));
  }
});

void test("keys", () => {
  const { keys, read } = reader();
  read("a \x7f\b\x17\x1b\x7f\t\x03");
  assert.deepEqual(keys, [
    { type: "char", data: "a" },
    { type: "char", data: " " },
    { type: "backspace" },
    { type: "backspace" },
    { type: "deleteWord" },
    { type: "deleteWord" },
    { type: "restart" },
    { type: "quit" },
  ]);
});

void test("escape sequences are ignored, even when split", async () => {
  const { keys, read } = reader();
  read("\x1b[A\x1bOP\x1b[1;5C\x1bx\r");
  read("\x1b");
  read("[");
  read("B");
  await sleep(80);
  assert.deepEqual(keys, []);
});

void test("a lone escape quits", async () => {
  const { keys, read } = reader();
  read("\x1b");
  await sleep(80);
  assert.deepEqual(keys, [{ type: "quit" }]);
});
