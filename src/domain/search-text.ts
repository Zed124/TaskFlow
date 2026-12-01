/**
 * Search text without a full-text engine. Every searchable row stores a *folded* copy of its text
 * (`search_text`): lowercase, accents removed, punctuation turned into spaces, padded with spaces,
 * e.g. "Café, 2nd try!" → " cafe 2nd try ". A query token then matches the start of any word with
 * a plain `LIKE '% tok%'`, which works on every SQLite-compatible engine (including Turso, which
 * has no FTS5). Ranking, highlighting and snippets happen here, in tested TypeScript.
 */

/** Letters that don't decompose into base letter + accent under Unicode normalization. */
const SPECIAL: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

const MARKS = /\p{M}/gu;
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

/** Folds one character (may return "", one or two characters). */
function foldChar(ch: string): string {
  const lower = ch.toLowerCase();
  const special = SPECIAL[lower];
  if (special !== undefined) return special;
  return lower.normalize("NFKD").replace(MARKS, "");
}

/** Folds every character (iterating by code point, so emoji and surrogate pairs stay whole). */
function foldText(text: string): string {
  let out = "";
  for (const ch of text) out += foldChar(ch);
  return out;
}

/** The stored form: folded words separated by single spaces, with a space at each end. */
export function foldForSearch(...parts: readonly (string | null | undefined)[]): string {
  const words = parts
    .filter((p): p is string => typeof p === "string" && p.length > 0)
    .map((p) => foldText(p).replace(NOT_WORD, " "))
    .join(" ")
    .split(" ")
    .filter((w) => w.length > 0);
  return words.length === 0 ? "" : ` ${words.join(" ")} `;
}

/** Query → folded tokens (at most 12). Operators and quotes are just text. */
export function searchTokens(query: string): string[] {
  return foldForSearch(query).trim().split(" ").filter(Boolean).slice(0, 12);
}

/** `LIKE` pattern matching a word that starts with `token` (wildcards in the token escaped). */
export function wordPrefixPattern(token: string): string {
  return `% ${token.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** SQL for "`column` contains every token as a word prefix", with its parameters. */
export function searchClause(
  column: string,
  tokens: readonly string[],
): { sql: string; params: string[] } {
  return {
    sql: tokens.map(() => `${column} LIKE ? ESCAPE '\\'`).join(" AND "),
    params: tokens.map(wordPrefixPattern),
  };
}

interface FoldedText {
  folded: string;
  /** Original index where each folded character came from. */
  origin: number[];
}

function foldWithOrigins(text: string): FoldedText {
  let folded = "";
  const origin: number[] = [];
  let index = 0;
  for (const ch of text) {
    const f = foldChar(ch);
    for (const out of f) {
      folded += out;
      origin.push(index);
    }
    index += ch.length;
  }
  return { folded, origin };
}

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

/** [start, end) ranges in the original text where a word starts with one of the tokens. */
function matchRanges(text: string, tokens: readonly string[]): [number, number][] {
  const { folded, origin } = foldWithOrigins(text);
  const ranges: [number, number][] = [];
  for (const token of tokens) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(token, from);
      if (at < 0) break;
      from = at + 1;
      if (isWordChar(folded[at - 1])) continue; // not the start of a word
      const start = origin[at] ?? 0;
      const lastOrigin = origin[at + token.length - 1] ?? start;
      // Extend to the end of the original character (surrogate pairs, decomposed accents).
      let end = lastOrigin + 1;
      while (end < text.length && /\p{M}/u.test(text[end] ?? "")) end++;
      ranges.push([start, end]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

/** Wraps every match in `start`/`end` markers. */
export function highlight(
  text: string,
  tokens: readonly string[],
  start: string,
  end: string,
): string {
  let out = "";
  let pos = 0;
  for (const [a, b] of matchRanges(text, tokens)) {
    out += text.slice(pos, a) + start + text.slice(a, b) + end;
    pos = b;
  }
  return out + text.slice(pos);
}

/**
 * About `words` words of `text` around the first match, highlighted, with "…" where text was cut.
 * Without a match it is the beginning of the text. Empty text gives "".
 */
export function snippet(
  text: string,
  tokens: readonly string[],
  start: string,
  end: string,
  words = 12,
): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const parts = clean.split(" ");
  const first = matchRanges(clean, tokens)[0];
  let firstWord = 0;
  if (first) {
    let offset = 0;
    for (let i = 0; i < parts.length; i++) {
      const len = (parts[i] ?? "").length;
      if (first[0] < offset + len + 1) {
        firstWord = i;
        break;
      }
      offset += len + 1;
    }
  }
  const from = Math.max(0, Math.min(firstWord - Math.floor(words / 3), parts.length - words));
  const to = Math.min(parts.length, from + words);
  const body = highlight(parts.slice(from, to).join(" "), tokens, start, end);
  return `${from > 0 ? "…" : ""}${body}${to < parts.length ? "…" : ""}`;
}

/**
 * Relevance: a token found in the title counts 8, in the body 1 (the weights the FTS5 index used),
 * plus a bonus when the title starts with the first token. Higher is better.
 */
export function relevance(title: string, body: string, tokens: readonly string[]): number {
  const t = foldForSearch(title);
  const b = foldForSearch(body);
  let score = 0;
  for (const token of tokens) {
    if (t.includes(` ${token}`)) score += 8;
    else if (b.includes(` ${token}`)) score += 1;
  }
  if (tokens[0] && t.startsWith(` ${tokens[0]}`)) score += 4;
  return score;
}
