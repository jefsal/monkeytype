import { roundTo2 } from "@monkeytype/util/numbers";
import {
  EVENT_LOG_VERSION,
  type EventLog,
  type InputEventData,
  type TestEventNoMs,
} from "../../frontend/src/ts/test/engine/events/types";

export type TestOptions = { mode: "time" | "words"; limit: number };

const WORDS_AHEAD = 100;
const MAX_EXTRA = 20;

type DeleteInputType = "deleteContentBackward" | "deleteWordBackward";

// one test: typing rules follow frontend/src/ts/input/handlers,
// scoring is left to upstream via eventLog()
export class Session {
  // both keep the trailing space that commits a word
  readonly targets: string[] = [];
  readonly inputs: string[] = [""];
  finished = false;
  readonly options: TestOptions;
  readonly #nextWord: (previous: string[]) => string;
  readonly #events: TestEventNoMs[] = [];
  #start: { now: number; date: number } | undefined;

  constructor(options: TestOptions, nextWord: (previous: string[]) => string) {
    this.options = options;
    this.#nextWord = nextWord;
    this.#addWords();
  }

  get wordIndex(): number {
    return this.inputs.length - 1;
  }

  get running(): boolean {
    return this.#start !== undefined && !this.finished;
  }

  elapsed(now: number): number {
    if (this.#start === undefined) return 0;
    return now - this.#start.now;
  }

  insert(data: string, now: number): void {
    this.expire(now);
    if (this.finished) return;

    const { wordIndex } = this;
    const input = this.#input(wordIndex);
    const target = this.#target(wordIndex);
    const commits = data === " ";

    if (this.#start === undefined) {
      if (commits) return;
      this.#begin(now);
    }
    this.#logKeydown(now);

    if (commits && input === "") return;
    if (!commits && input.length >= target.length + MAX_EXTRA) return;

    const inputValue = input + data;
    const lastWord = wordIndex === this.targets.length - 1;
    this.inputs[wordIndex] = inputValue;
    this.#logInput(now, {
      inputType: "insertText",
      data,
      correct: data === target[input.length],
      wordIndex,
      charIndex: input.length,
      inputValue,
      ...(commits && { commitsWord: true }),
      ...(lastWord && { lastWord: true }),
    });

    if (lastWord && (commits || inputValue === target)) {
      this.#finish(this.#testMs(now));
    } else if (commits) {
      this.inputs.push("");
      this.#addWords();
    }
  }

  delete(inputType: DeleteInputType, now: number): void {
    this.expire(now);
    if (!this.running) return;
    this.#logKeydown(now);

    const input = this.#input(this.wordIndex);
    if (input === "") {
      this.#deleteIntoPrevious(inputType, now);
      return;
    }

    let inputValue = "";
    if (inputType === "deleteContentBackward") inputValue = input.slice(0, -1);
    this.#logDelete(inputType, input.length, inputValue, now);
  }

  // ends a timed test at exactly its limit, however late the call is
  expire(now: number): void {
    const limitMs = this.options.limit * 1000;
    if (!this.running || this.options.mode !== "time") return;
    if (this.elapsed(now) >= limitMs) this.#finish(limitMs);
  }

  eventLog(): EventLog {
    return {
      version: EVENT_LOG_VERSION,
      events: this.#events,
      context: {
        targetWords: this.targets,
        mode: this.options.mode,
        mode2: `${this.options.limit}`,
        bailedOut: false,
        hasKorean: false,
      },
    };
  }

  #input(wordIndex: number): string {
    return this.inputs[wordIndex] as string;
  }

  #target(wordIndex: number): string {
    return this.targets[wordIndex] as string;
  }

  #addWords(): void {
    const { mode, limit } = this.options;
    let count = limit;
    if (mode === "time") count = this.wordIndex + WORDS_AHEAD;

    while (this.targets.length < count) {
      const previous = this.targets.slice(-2).map((word) => word.trimEnd());
      let word = this.#nextWord(previous);
      if (mode === "time" || this.targets.length < count - 1) word += " ";
      this.targets.push(word);
    }
  }

  // only an incorrect previous word can be reopened
  #deleteIntoPrevious(inputType: DeleteInputType, now: number): void {
    const previous = this.wordIndex - 1;
    if (previous < 0) return;
    if (this.#input(previous) === this.#target(previous)) return;

    let inputValue = "";
    if (inputType === "deleteContentBackward") {
      inputValue = this.#input(previous).slice(0, -1);
    }
    this.inputs.pop();
    this.#logDelete(inputType, inputValue.length, inputValue, now);
  }

  #begin(now: number): void {
    this.#start = { now, date: Date.now() };
    this.#events.push({
      type: "timer",
      testMs: 0,
      data: { event: "start", timer: 0, date: this.#start.date },
    });
  }

  #finish(testMs: number): void {
    this.finished = true;
    this.#events.push({
      type: "timer",
      testMs,
      data: {
        event: "end",
        timer: Math.floor(testMs / 1000),
        date: (this.#start?.date ?? 0) + testMs,
      },
    });
  }

  #testMs(now: number): number {
    return roundTo2(this.elapsed(now));
  }

  // terminals report neither key codes nor releases
  #logKeydown(now: number): void {
    this.#events.push({
      type: "keydown",
      testMs: this.#testMs(now),
      data: { code: "NoCode" },
    });
  }

  #logInput(now: number, data: InputEventData): void {
    this.#events.push({ type: "input", testMs: this.#testMs(now), data });
  }

  #logDelete(
    inputType: DeleteInputType,
    charIndex: number,
    inputValue: string,
    now: number,
  ): void {
    const { wordIndex } = this;
    this.inputs[wordIndex] = inputValue;
    this.#logInput(now, { inputType, wordIndex, charIndex, inputValue });
  }
}
