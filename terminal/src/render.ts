import type { ResultStats } from "../../frontend/src/ts/test/engine/events/stats";
import type { Session } from "./session";

const VISIBLE_LINES = 3;
const DIM = "2";
const BOLD = "1";
const ERROR = "4;31"; // underlined, readable without color
const CARET = "7";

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

export function renderResult(stats: ResultStats): string[] {
  const raw = Math.round(stats.rawWpm);
  const consistency = Math.round(stats.consistency);
  return [
    "",
    "",
    paint(formatScore(stats), BOLD),
    "",
    paint(`raw ${raw}  consistency ${consistency}%`, DIM),
    "",
    HINTS,
  ];
}
