import assert from "node:assert/strict";
import { test } from "node:test";
import { findInputValueMismatches } from "../../frontend/src/ts/test/engine/events/helpers";
import {
  getResultStats,
  type ResultStats,
} from "../../frontend/src/ts/test/engine/events/stats";
import { Session, type TestOptions } from "../src/session";

const TWO_WORDS: TestOptions = { mode: "words", limit: 2 };

function start(options = TWO_WORDS): Session {
  return new Session(options, (previous) => {
    if (previous.at(-1) === "hi") return "yo";
    return "hi";
  });
}

// "<" backspace, "^" ctrl+w
function type(session: Session, keys: string, stepMs = 500): void {
  let now = 1000;
  for (const key of keys) {
    if (key === "<") session.delete("deleteContentBackward", now);
    else if (key === "^") session.delete("deleteWordBackward", now);
    else session.insert(key, now);
    now += stepMs;
  }
}

function score(session: Session): ResultStats {
  const log = session.eventLog();
  for (const wordIndex of session.targets.keys()) {
    const inputs = log.events.filter(
      (event) => event.type === "input" && event.data.wordIndex === wordIndex,
    ) as Parameters<typeof findInputValueMismatches>[0];
    assert.deepEqual(findInputValueMismatches(inputs), []);
  }
  return getResultStats(log);
}

void test("correct run ends on the last letter", () => {
  const session = start();
  type(session, "hi yo");
  assert.equal(session.finished, true);
  const stats = score(session);
  assert.equal(stats.testDuration, 2);
  assert.equal(stats.wpm, 30);
  assert.equal(stats.rawWpm, 30);
  assert.equal(stats.acc, 100);
  assert.deepEqual(stats.charStats, [5, 0, 0, 0]);
});

void test("errors lower wpm and accuracy, not raw", () => {
  const session = start();
  type(session, "hx yo");
  const stats = score(session);
  assert.equal(stats.wpm, 12);
  assert.equal(stats.rawWpm, 30);
  assert.equal(stats.acc, 80);
});

void test("extra and missed letters are counted", () => {
  const session = start();
  type(session, "hiii y ");
  assert.equal(session.finished, true);
  // not score(): upstream drops this last space from the input it derives
  const stats = getResultStats(session.eventLog());
  assert.deepEqual(stats.charStats, [0, 1, 2, 1]);
});

void test("backspace reopens an incorrect word", () => {
  const session = start();
  type(session, "hx <");
  assert.deepEqual(session.inputs, ["hx"]);

  const corrected = start();
  type(corrected, "hx <<i yo");
  const stats = score(corrected);
  assert.deepEqual(stats.charStats, [5, 0, 0, 0]);
  assert.equal(stats.acc, 85.71);
});

void test("backspace does not reopen a correct word", () => {
  const session = start();
  type(session, "hi <^");
  assert.deepEqual(session.inputs, ["hi ", ""]);
});

void test("ctrl+w clears the current word, then an incorrect previous one", () => {
  const session = start();
  type(session, "hx y^");
  assert.deepEqual(session.inputs, ["hx ", ""]);

  const corrected = start();
  type(corrected, "hx y^^hi yo");
  assert.deepEqual(score(corrected).charStats, [5, 0, 0, 0]);
});

void test("space and delete do nothing before the first letter", () => {
  const session = start();
  type(session, " <^");
  assert.deepEqual(session.eventLog().events, []);
});

void test("space on an empty word is ignored", () => {
  const session = start();
  type(session, "hi  yo");
  assert.equal(session.finished, true);
  assert.equal(score(session).acc, 100);
});

void test("timed test ends exactly at its limit and drops late keys", () => {
  const session = start({ mode: "time", limit: 2 });
  type(session, "hi y");
  session.expire(2999);
  assert.equal(session.finished, false);
  session.insert("o", 3700);
  assert.equal(session.finished, true);
  const stats = score(session);
  assert.equal(stats.testDuration, 2);
  assert.equal(stats.wpm, 24);
  assert.deepEqual(stats.charStats, [4, 0, 0, 0]);
});

void test("timed test never runs out of words", () => {
  const session = start({ mode: "time", limit: 60 });
  type(session, "hi yo ".repeat(200), 1);
  assert.equal(session.finished, false);
  assert.equal(session.wordIndex, 400);
  assert.ok(session.targets.length > 400);
});
