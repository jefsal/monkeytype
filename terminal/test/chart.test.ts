import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getResultStats,
  getWpmHistory,
} from "../../frontend/src/ts/test/engine/events/stats";
import { plot, type Point, wpmSeries } from "../src/chart";
import { renderResult } from "../src/render";
import { Session, type TestOptions } from "../src/session";

// targets alternate "hi", "yo"
function start(options: TestOptions): Session {
  return new Session(options, (previous) => {
    if (previous.at(-1) === "hi") return "yo";
    return "hi";
  });
}

// keys at the given test times in ms; "<" is backspace
function type(session: Session, keys: [string, number][]): void {
  for (const [key, ms] of keys) {
    if (key === "<") session.delete("deleteContentBackward", 1000 + ms);
    else session.insert(key, 1000 + ms);
  }
}

function at(text: string, ...ms: number[]): [string, number][] {
  return text.split("").map((key, i) => [key, ms[i] as number]);
}

function series(session: Session): Point[] {
  const log = session.eventLog();
  return wpmSeries(log, getResultStats(log));
}

function plain(line: string): string {
  // oxlint-disable-next-line no-control-regex -- strips styles
  return line.replace(/\x1b\[[\d;]*m/g, "");
}

const BLANK = "\u2800";

void test("points are cumulative wpm at each second", () => {
  const session = start({ mode: "words", limit: 2 });
  type(session, at("hi yo", 0, 500, 1000, 1500, 2000));
  assert.deepEqual(series(session), [
    { seconds: 1, wpm: 36 },
    { seconds: 2, wpm: 30 },
  ]);
});

void test("the last point is the result at the exact end", () => {
  const short = start({ mode: "words", limit: 2 });
  type(short, at("hi yo", 0, 300, 600, 900, 2300));
  assert.deepEqual(series(short), [
    { seconds: 1, wpm: 48 },
    { seconds: 2, wpm: 24 },
    { seconds: 2.3, wpm: 26.09 },
  ]);

  // upstream adds its own tail point past .5s; it is replaced, not repeated
  const long = start({ mode: "words", limit: 2 });
  type(long, at("hi yo", 0, 300, 600, 900, 2700));
  const points = series(long);
  assert.deepEqual(
    points.map((point) => point.seconds),
    [1, 2, 2.7],
  );
  assert.equal(points.at(-1)?.wpm, getResultStats(long.eventLog()).wpm);
});

void test("whole seconds match upstream's wpm history", () => {
  const session = start({ mode: "words", limit: 4 });
  type(
    session,
    at("hi yo hi yo", ...[...Array(11).keys()].map((i) => i * 370)),
  );
  const log = session.eventLog();
  const history = getWpmHistory(log);
  const points = series(session);
  assert.deepEqual(
    points.slice(0, -1).map((point) => point.wpm),
    history.slice(0, points.length - 1),
  );
});

void test("timed test ends at its limit, late keys aside", () => {
  const session = start({ mode: "time", limit: 3 });
  type(session, at("hi yo hi", 0, 200, 400, 600, 800, 1000, 1200, 1400));
  session.insert(" ", 4700);
  const points = series(session);
  assert.deepEqual(
    points.map((point) => point.seconds),
    [1, 2, 3],
  );
  assert.equal(points.at(-1)?.wpm, getResultStats(session.eventLog()).wpm);
});

void test("a pause pulls the line down", () => {
  const session = start({ mode: "time", limit: 4 });
  type(session, at("hi ", 0, 200, 400));
  session.expire(5500);
  assert.deepEqual(series(session), [
    { seconds: 1, wpm: 36 },
    { seconds: 2, wpm: 18 },
    { seconds: 3, wpm: 12 },
    { seconds: 4, wpm: 9 },
  ]);
});

void test("a corrected mistake counts once fixed", () => {
  const session = start({ mode: "words", limit: 2 });
  type(session, [
    ...at("hx", 0, 200),
    ["<", 1500],
    ...at("i yo", 1700, 1800, 1900, 2900),
  ]);
  const [first, second, last] = series(session);
  assert.ok(first !== undefined && second !== undefined);
  assert.ok(first.wpm < second.wpm, "fix raises the line");
  assert.equal(last?.wpm, getResultStats(session.eventLog()).wpm);
});

void test("no chart without data", () => {
  assert.deepEqual(series(start({ mode: "words", limit: 2 })), []);

  const instant = new Session({ mode: "words", limit: 1 }, () => "a");
  type(instant, at("a", 0));
  assert.deepEqual(series(instant), []);

  const short = start({ mode: "words", limit: 1 });
  type(short, at("hi", 0, 400));
  const points = series(short);
  assert.deepEqual(points, [{ seconds: 0.4, wpm: 60 }]);
  const stats = getResultStats(short.eventLog());
  assert.equal(renderResult(stats, points, 72, 40).length, 7);
});

void test("deriving the chart leaves the log untouched", () => {
  const session = start({ mode: "time", limit: 3 });
  type(session, [
    ...at("hx", 0, 300),
    ["<", 900],
    ...at("i yo", 1100, 1300, 1600, 2200),
  ]);
  session.expire(9000);
  const log = session.eventLog();
  const before = JSON.stringify(log);
  const freeze = (value: unknown): void => {
    if (typeof value !== "object" || value === null) return;
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  };
  freeze(log);
  wpmSeries(log, getResultStats(log));
  assert.equal(JSON.stringify(log), before);
});

void test("result screen fits the pane and keeps score and hints", () => {
  const session = start({ mode: "time", limit: 30 });
  const keys = "hi yo ".repeat(40);
  type(session, at(keys, ...keys.split("").map((_, i) => i * 140)));
  session.expire(99_000);
  const log = session.eventLog();
  const stats = getResultStats(log);
  const points = wpmSeries(log, stats);
  assert.equal(points.length, 30);

  for (let width = 10; width <= 72; width++) {
    for (let rows = 1; rows <= 40; rows++) {
      const lines = renderResult(stats, points, width, rows).map(plain);
      const chart = lines.length > 7;
      if (chart) assert.ok(lines.length <= rows - 2, `${width}x${rows}`);
      if (width >= 24) {
        for (const line of lines) assert.ok(line.length <= width, line);
      }
      assert.match(lines.join("\n"), /\d+ wpm .*\n\nraw /);
      assert.equal(lines.at(-1), "tab restart  esc quit");
      if (width >= 24 && rows >= 13) assert.ok(chart, `${width}x${rows}`);
    }
  }

  const lines = renderResult(stats, points, 40, 40).map(plain);
  assert.equal(lines.length, 16); // 8 chart rows
  assert.match(lines[4] ?? "", /^\d+┤/);
  assert.match(lines.at(-5) ?? "", /^ +0┤/);
  assert.match(lines.at(-4) ?? "", /^ +└─+$/);
  assert.match(lines.at(-3) ?? "", /^ +0 +30s$/);
});

void test("plot draws a line between points", () => {
  const rows = plot(
    [
      { seconds: 1, wpm: 0 },
      { seconds: 2, wpm: 10 },
    ],
    4,
    2,
    10,
  );
  assert.equal(rows.length, 2);
  for (const row of rows) assert.equal(row.length, 4);
  // starts halfway along at the bottom, ends top right
  assert.equal(rows[1]?.slice(0, 2), BLANK.repeat(2));
  assert.notEqual(rows[1]?.[2], BLANK);
  assert.notEqual(rows[0]?.[3], BLANK);
  assert.equal(rows[0]?.slice(0, 3), BLANK.repeat(3));
});
