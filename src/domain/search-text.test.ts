import { describe, expect, it } from "vitest";
import {
  foldForSearch,
  highlight,
  relevance,
  searchClause,
  searchTokens,
  snippet,
  wordPrefixPattern,
} from "./search-text";

describe("search text folding", () => {
  it("lowercases, strips accents and punctuation, and pads with spaces", () => {
    expect(foldForSearch("Café, 2nd try!")).toBe(" cafe 2nd try ");
    expect(foldForSearch("Straße", "Ærø — Łódź")).toBe(" strasse aero lodz ");
    expect(foldForSearch("مُحَمَّد")).toBe(" محمد ");
    expect(foldForSearch("", null, "   ")).toBe("");
  });

  it("turns queries into word tokens, treating operators as text", () => {
    expect(searchTokens('  "C++" AND -draft (Café)  ')).toEqual(["c", "and", "draft", "cafe"]);
    expect(searchTokens("   ")).toEqual([]);
    expect(searchTokens(Array.from({ length: 20 }, (_, i) => `w${i}`).join(" "))).toHaveLength(12);
  });

  it("escapes LIKE wildcards so they match literally", () => {
    expect(wordPrefixPattern("50%_off\\")).toBe("% 50\\%\\_off\\\\%");
    expect(searchClause("x.search_text", ["a", "b"])).toEqual({
      sql: "x.search_text LIKE ? ESCAPE '\\' AND x.search_text LIKE ? ESCAPE '\\'",
      params: ["% a%", "% b%"],
    });
  });
});

describe("highlighting and snippets", () => {
  it("highlights word prefixes, ignoring accents, in the original text", () => {
    expect(highlight("Café visit, pricing café", ["cafe", "pric"], "[", "]")).toBe(
      "[Café] visit, [pric]ing [café]",
    );
    // Not inside a word.
    expect(highlight("Repricing", ["pric"], "[", "]")).toBe("Repricing");
    expect(highlight("Straße", ["strass"], "[", "]")).toBe("[Straß]e");
  });

  it("cuts a window of words around the first match", () => {
    const text = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ") + " target end";
    const s = snippet(text, ["target"], "[", "]", 6);
    expect(s.startsWith("…")).toBe(true);
    expect(s).toContain("[target]");
    expect(snippet("short text", ["zzz"], "[", "]")).toBe("short text");
    expect(snippet("   ", ["a"], "[", "]")).toBe("");
  });

  it("ranks title matches above body matches", () => {
    const tokens = searchTokens("passport");
    expect(relevance("Renew passport", "", tokens)).toBeGreaterThan(
      relevance("Trip", "Passport", tokens),
    );
    expect(relevance("Passport photos", "", tokens)).toBeGreaterThan(
      relevance("Renew passport", "", tokens),
    );
  });
});
