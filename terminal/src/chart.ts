import {
  getTimerBoundaries,
  getWpmHistory,
  type ResultStats,
} from "../../frontend/src/ts/test/engine/events/stats";
import type { EventLog } from "../../frontend/src/ts/test/engine/events/types";

export type Point = { seconds: number; wpm: number };

// braille cells are 2 dots wide, 4 tall; bits per [column][row]
const DOTS = [
  [0x01, 0x02, 0x04, 0x40],
  [0x08, 0x10, 0x20, 0x80],
];
const BRAILLE = 0x2800;

// cumulative wpm like upstream's result chart: each point is the score as if
// the test had ended there, so pauses pull it down. upstream samples whole
// seconds (getWpmHistory); the last point is the result itself at the exact
// end, which also covers a partial final second
export function wpmSeries(eventLog: EventLog, stats: ResultStats): Point[] {
  const history = getWpmHistory(eventLog);
  const points = getTimerBoundaries(eventLog).map((ms, i) => ({
    seconds: ms / 1000,
    wpm: history[i] ?? 0,
  }));
  const end = { seconds: stats.testDuration, wpm: stats.wpm };
  if (end.seconds <= 0) return [];
  while ((points.at(-1)?.seconds ?? 0) >= end.seconds) points.pop();
  points.push(end);
  return points;
}

// a round axis top, so the label reads as a scale
export function axisMax(points: Point[]): number {
  const max = Math.max(0, ...points.map((point) => point.wpm));
  let step = 10;
  if (max > 100) step = 20;
  if (max > 200) step = 50;
  return Math.max(step, Math.ceil(max / step) * step);
}

// braille rows of a line through the points: x from 0 to the last point,
// y from 0 to top
export function plot(
  points: Point[],
  width: number,
  height: number,
  top: number,
): string[] {
  const grid = Array.from({ length: height }, () =>
    new Array<number>(width).fill(0),
  );
  const maxX = width * 2 - 1;
  const maxY = height * 4 - 1;
  const duration = points.at(-1)?.seconds ?? 1;
  const dots = points.map((point) => ({
    x: Math.round((point.seconds / duration) * maxX),
    y: maxY - Math.round((Math.min(point.wpm, top) / top) * maxY),
  }));

  const set = (x: number, y: number): void => {
    const row = grid[Math.floor(y / 4)];
    const bit = DOTS[x % 2]?.[y % 4];
    if (row === undefined || bit === undefined) return;
    const cell = Math.floor(x / 2);
    row[cell] = (row[cell] ?? 0) | bit;
  };

  let previous = dots[0];
  for (const dot of dots) {
    if (previous === undefined) break;
    const dx = dot.x - previous.x;
    const dy = dot.y - previous.y;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= steps; i++) {
      set(
        Math.round(previous.x + (dx * i) / steps),
        Math.round(previous.y + (dy * i) / steps),
      );
    }
    previous = dot;
  }

  return grid.map((row) =>
    row.map((bits) => String.fromCodePoint(BRAILLE + bits)).join(""),
  );
}
