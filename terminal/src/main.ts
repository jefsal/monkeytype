#!/usr/bin/env node
import {
  getResultStats,
  type ResultStats,
} from "../../frontend/src/ts/test/engine/events/stats";
import { type Point, wpmSeries } from "./chart";
import { HELP, parseCli } from "./cli";
import { type Key, keyReader } from "./keys";
import { formatScore, renderResult, renderTest } from "./render";
import { Session, type TestOptions } from "./session";
import { draw, openTerminal } from "./terminal";
import { randomWord } from "./words";

const TICK_MS = 100;
const MAX_WIDTH = 72;
const MARGIN = 2;

function run(options: TestOptions): void {
  const { stdin, stdout } = process;
  let session = new Session(options, randomWord);
  let result: { stats: ResultStats; points: Point[] } | undefined;

  // derived once per finished test, off the clock
  const getResult = (): { stats: ResultStats; points: Point[] } => {
    if (result === undefined) {
      const log = session.eventLog();
      const stats = getResultStats(log);
      result = { stats, points: wpmSeries(log, stats) };
    }
    return result;
  };

  const render = (): void => {
    const width = Math.min(stdout.columns - 2 * MARGIN, MAX_WIDTH);
    let lines: string[];
    if (session.finished) {
      const { stats, points } = getResult();
      lines = renderResult(stats, points, width, stdout.rows);
    } else {
      lines = renderTest(session, performance.now(), width);
    }
    draw(stdout, lines, width);
  };

  const onKey = (key: Key): void => {
    const now = performance.now();
    if (key.type === "quit") process.exit();
    if (key.type === "restart") {
      session = new Session(options, randomWord);
      result = undefined;
    }
    if (key.type === "char") session.insert(key.data, now);
    if (key.type === "backspace") session.delete("deleteContentBackward", now);
    if (key.type === "deleteWord") session.delete("deleteWordBackward", now);
    render();
  };

  openTerminal(stdin, stdout);
  // runs after the terminal is restored, so the score outlives the test screen
  process.once("exit", () => {
    if (!session.finished) return;
    console.log(formatScore(getResult().stats));
  });
  stdin.on("data", keyReader(onKey));
  stdin.on("end", () => process.exit());
  stdout.on("resize", render);
  setInterval(() => {
    if (!session.running) return;
    session.expire(performance.now());
    render();
  }, TICK_MS);
  render();
}

function main(): void {
  let options: TestOptions | "help";
  try {
    options = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(`${(error as Error).message}\ntry --help`);
    process.exitCode = 2;
    return;
  }

  if (options === "help") {
    console.log(HELP);
  } else if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error("an interactive terminal is required");
    process.exitCode = 1;
  } else {
    run(options);
  }
}

main();
