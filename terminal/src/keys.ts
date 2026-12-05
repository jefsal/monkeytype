/* oxlint-disable no-control-regex -- terminal input is control chars */
export type Key =
  | { type: "char"; data: string }
  | { type: "backspace" | "deleteWord" | "restart" | "quit" };

const ESCAPE_WAIT_MS = 50;
const TOKEN = /\x1b(?:\[[\d;?]*[ -/]*[@-~]|O.|[^[O])|[^]/g;
const BACKSPACE = new Set(["\x7f", "\b"]); // depends on the terminal
const DELETE_WORD = new Set(["\x17", "\x1b\x7f"]); // ctrl+w, alt+backspace
const PARTIAL_ESCAPE = /\x1b(?:\[[\d;?]*[ -/]*|O)?$/;

// the returned reader turns raw stdin text into keys. a trailing escape may be
// the esc key or a split sequence, so it waits briefly for the rest
export function keyReader(onKey: (key: Key) => void): (text: string) => void {
  let pending = "";
  let timer: NodeJS.Timeout | undefined;

  return (text) => {
    clearTimeout(timer);
    const input = pending + text;
    pending = PARTIAL_ESCAPE.exec(input)?.[0] ?? "";

    const complete = input.slice(0, input.length - pending.length);
    for (const token of complete.match(TOKEN) ?? []) {
      const key = toKey(token);
      if (key !== undefined) onKey(key);
    }

    if (pending === "") return;
    timer = setTimeout(() => {
      const escape = pending === "\x1b";
      pending = "";
      if (escape) onKey({ type: "quit" });
    }, ESCAPE_WAIT_MS);
  };
}

function toKey(token: string): Key | undefined {
  if (token === "\x03") return { type: "quit" };
  if (token === "\t") return { type: "restart" };
  if (BACKSPACE.has(token)) return { type: "backspace" };
  if (DELETE_WORD.has(token)) return { type: "deleteWord" };
  // ignores escape sequences, control chars and surrogates (emoji)
  if (/^[^\p{C}]$/u.test(token)) return { type: "char", data: token };
  return undefined;
}
