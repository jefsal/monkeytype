import { parseArgs } from "node:util";
import type { TestOptions } from "./session";

const MAX_LIMIT = 10_000;

export const HELP = `Usage: monkeytype-terminal [--time SECONDS | --words COUNT]

  -t, --time SECONDS  timed test (default: 30)
  -w, --words COUNT   fixed number of words
  -h, --help          show this help

Keys: Tab restart, Esc quit, Ctrl+W delete word`;

// throws on invalid usage
export function parseCli(args: string[]): TestOptions | "help" {
  const { values } = parseArgs({
    args,
    options: {
      time: { type: "string", short: "t" },
      words: { type: "string", short: "w" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help) return "help";
  if (values.time !== undefined && values.words !== undefined) {
    throw new Error("--time and --words cannot be combined");
  }
  if (values.words !== undefined) {
    return { mode: "words", limit: parseLimit("--words", values.words) };
  }
  return { mode: "time", limit: parseLimit("--time", values.time ?? "30") };
}

function parseLimit(name: string, value: string): number {
  const limit = Number(value);
  if (!/^\d+$/.test(value) || limit < 1 || limit > MAX_LIMIT) {
    throw new Error(`${name} must be a whole number from 1 to ${MAX_LIMIT}`);
  }
  return limit;
}
