import { constants } from "node:os";
import type { ReadStream, WriteStream } from "node:tty";

// alternate screen, hidden cursor, no autowrap
const ENTER = "\x1b[?1049h\x1b[?25l\x1b[?7l";
const LEAVE = "\x1b[?7h\x1b[?25h\x1b[?1049l";

// restores the terminal on every exit path short of SIGKILL
export function openTerminal(stdin: ReadStream, stdout: WriteStream): void {
  let restored = false;
  const restore = (): void => {
    if (restored) return;
    restored = true;
    stdout.write(LEAVE);
    stdin.setRawMode(false);
  };

  process.once("exit", restore);
  process.once("uncaughtException", (error) => {
    restore(); // before printing, the alternate screen would swallow it
    console.error(error);
    process.exit(1);
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => process.exit(128 + constants.signals[signal]));
  }

  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdout.write(ENTER);
}

// centers a block of text; short terminals crop its top and bottom
export function draw(
  stdout: WriteStream,
  lines: string[],
  width: number,
): void {
  const top = Math.trunc((stdout.rows - lines.length) / 2);
  const left = Math.max(0, Math.floor((stdout.columns - width) / 2));
  const rows = [
    ...new Array<string>(Math.max(0, top)).fill(""),
    ...lines.slice(Math.max(0, -top)),
  ].slice(0, stdout.rows);

  const indent = " ".repeat(left);
  stdout.write(
    `\x1b[H${rows.map((row) => `\x1b[2K${indent}${row}`).join("\r\n")}\x1b[J`,
  );
}
