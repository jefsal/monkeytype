import type { ResultStats } from "../../frontend/src/ts/test/engine/events/stats";
import { axisMax, plot, type Point } from "./chart";
import type { Session } from "./session";

const VISIBLE_LINES = 3;
const DIM = "2";
const BOLD = "1";
const ERROR = "4;31"; // underlined, readable without color
const CARET = "7";
const CHART_ROWS = { min: 3, max: 8 };
const CHART_MIN_WIDTH = 24;

const HINTS = paint("tab restart  esc quit", DIM);

function paint(text: string, style: string): string {
  return `\x1b[${style}m${text}\x1b[0m`;
}

function wordLength(session: Session, index: number): number {
  const target = session.targets[index] ?? "";
  const input = session.inputs[index] ?? "";
  return Math.max(target.trimEnd().length, input.trimEnd().length);
}

// word indexes per line
function wrap(session: Session, width: number): number[][] {
  let line: number[] = [];
  const lines = [line];
  let used = 0;
  for (const index of session.targets.keys()) {
    const length = wordLength(session, index);
    if (line.length > 0 && used + length > width) {
      line = [];
      lines.push(line);
      used = 0;
    }
    line.push(index);
    used += length + 1;
  }
  return lines;
}

// includes the cell after the word, where the caret sits once it is complete
function renderWord(session: Session, index: number): string {
  const target = (session.targets[index] ?? "").trimEnd();
  const input = (session.inputs[index] ?? "").trimEnd();
  let text = "";
  for (let i = 0; i <= wordLength(session, index); i++) {
    const char = target[i] ?? input[i] ?? " ";
    if (index === session.wordIndex && i === input.length) {
      text += paint(char, CARET);
    } else if (index >= session.wordIndex && i >= input.length) {
      text += paint(char, DIM);
    } else if (input[i] === target[i]) {
      text += char;
    } else {
      text += paint(char, ERROR);
    }
  }
  return text;
}

function renderProgress(session: Session, now: number): string {
  const { mode, limit } = session.options;
  if (mode === "words") return `${session.wordIndex}/${limit}`;
  return `${Math.ceil(limit - session.elapsed(now) / 1000)}`;
}

// both screens are 7 rows with the essentials in the middle (see draw)
export function renderTest(
  session: Session,
  now: number,
  width: number,
): string[] {
  const lines = wrap(session, width);
  const active = lines.findIndex((line) => line.includes(session.wordIndex));
  const first = Math.max(0, active - 1);

  const rows = [renderProgress(session, now), ""];
  for (let i = first; i < first + VISIBLE_LINES; i++) {
    const line = lines[i] ?? [];
    rows.push(line.map((index) => renderWord(session, index)).join(""));
  }
  rows.push("");
  if (!session.running) rows.push(HINTS);
  else rows.push("");
  return rows;
}

// rounded like upstream: accuracy down, so 100% means no mistakes
export function formatScore(stats: ResultStats): string {
  return `${Math.round(stats.wpm)} wpm  ${Math.floor(stats.acc)}% accuracy`;
}

function renderChart(points: Point[], width: number, height: number): string[] {
  const top = axisMax(points);
  const gutter = `${top}`.length;
  const plotWidth = width - gutter - 1;
  const rows = plot(points, plotWidth, height, top).map((row, i) => {
    let label = `${" ".repeat(gutter)}│`;
    if (i === 0) label = `${`${top}`.padStart(gutter)}┤`;
    if (i === height - 1) label = `${"0".padStart(gutter)}┤`;
    return paint(label, DIM) + row;
  });

  let end = (points.at(-1)?.seconds ?? 0).toFixed(1);
  if (end.endsWith(".0")) end = end.slice(0, -2);
  const start = `${" ".repeat(gutter)}0`;
  const gap = " ".repeat(Math.max(1, width - start.length - end.length - 1));
  rows.push(paint(`${" ".repeat(gutter)}└${"─".repeat(plotWidth)}`, DIM));
  rows.push(paint(`${start}${gap}${end}s`, DIM));
  return rows;
}

// the chart takes what space is left; without room for it the screen is the
// same 7 rows as the test (see renderTest)
export function renderResult(
  stats: ResultStats,
  points: Point[],
  width: number,
  rows: number,
): string[] {
  const raw = Math.round(stats.rawWpm);
  const consistency = Math.round(stats.consistency);
  const score = paint(formatScore(stats), BOLD);
  const details = paint(`raw ${raw}  consistency ${consistency}%`, DIM);

  const fixed = 8; // score, details, x axis, labels, hints and gaps
  const height = Math.min(CHART_ROWS.max, rows - fixed - 2);
  if (points.length < 2 || height < CHART_ROWS.min || width < CHART_MIN_WIDTH) {
    return ["", "", score, "", details, "", HINTS];
  }
  return [
    score,
    "",
    details,
    "",
    ...renderChart(points, width, height),
    "",
    HINTS,
  ];
}
