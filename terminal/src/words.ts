import english from "../../frontend/static/languages/english.json";

// same rules as upstream without punctuation: no "I", no repeat within 2 words
const pool = english.words.filter((word) => word !== "I");

export function randomWord(previous: string[]): string {
  const choices = pool.filter((word) => !previous.slice(-2).includes(word));
  return choices[Math.floor(Math.random() * choices.length)] as string;
}
