import {
  filterMentionCandidates,
  formatMentionToken,
  getActiveMentionQuery,
  mentionInsertValue,
  messageContainsLlmMention,
  parseMessageIntoParts,
  MentionCandidate,
} from "./mentionUtils";
import { LLM_BOT_AUTHOR_ID } from "./store/types";

describe("[mentionUtils] formatMentionToken", () => {
  it("serialises a label and id and drops closing brackets from the label", () => {
    expect(formatMentionToken("Ada Lovelace", "u1")).toBe("@[Ada Lovelace](u:u1)");
    expect(formatMentionToken("Evil]Name", "u2")).toBe("@[EvilName](u:u2)");
  });

  it("falls back to the user id for a blank label", () => {
    expect(formatMentionToken("  ", "u3")).toBe("@[u3](u:u3)");
    expect(formatMentionToken("]", "u4")).toBe("@[u4](u:u4)");
  });
});

describe("[mentionUtils] mentionInsertValue", () => {
  it("removes the leading @, collapses whitespace and trims", () => {
    expect(mentionInsertValue("@Ada   Lovelace ")).toBe("Ada Lovelace");
  });

  it("uses the fallback id for an empty label and an empty string without one", () => {
    expect(mentionInsertValue("@", "u9")).toBe("u9");
    expect(mentionInsertValue("   ")).toBe("");
  });
});

describe("[mentionUtils] getActiveMentionQuery", () => {
  it("returns the position of the last @ and the text typed after it", () => {
    expect(getActiveMentionQuery("hello @ad", 9)).toEqual({ start: 6, query: "ad" });
    expect(getActiveMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
  });

  it("only looks at the text before the cursor", () => {
    expect(getActiveMentionQuery("hi @ada lovelace", 7)).toEqual({ start: 3, query: "ada" });
  });

  it.each([
    ["no @ at all", "plain text", 10],
    ["a finished token '@['", "see @[Ada](u:1", 14],
    ["a space after the @ word", "@ada lovelace", 13],
    ["a line break after the @", "@ada\nnext", 9],
  ])("is null for %s", (_name, value, cursor) => {
    expect(getActiveMentionQuery(value, cursor)).toBeNull();
  });
});

describe("[mentionUtils] filterMentionCandidates", () => {
  const candidates: MentionCandidate[] = [
    { id: "u1", label: "Ada", kind: "user" },
    { id: "u2", label: "Bob", kind: "user" },
    { id: "__llm_bot__", label: "AI", kind: "llm" },
  ];

  it("returns the first candidates for a blank query, up to the limit", () => {
    expect(filterMentionCandidates(candidates, "  ")).toHaveLength(3);
    expect(filterMentionCandidates(candidates, "", 2).map((c) => c.id)).toEqual(["u1", "u2"]);
  });

  it("matches the id or the label case-insensitively", () => {
    expect(filterMentionCandidates(candidates, "ADA").map((c) => c.id)).toEqual(["u1"]);
    expect(filterMentionCandidates(candidates, "u2").map((c) => c.id)).toEqual(["u2"]);
    expect(filterMentionCandidates(candidates, "llm").map((c) => c.id)).toEqual(["__llm_bot__"]);
    expect(filterMentionCandidates(candidates, "zzz")).toEqual([]);
  });

  it("applies the limit after filtering", () => {
    expect(filterMentionCandidates(candidates, "u", 1)).toHaveLength(1);
  });
});

describe("[mentionUtils] parseMessageIntoParts", () => {
  it("splits text around serialised mentions", () => {
    expect(parseMessageIntoParts("hi @[Ada](u:u1), see @[Bob](u:u2)!")).toEqual([
      { type: "text", text: "hi " },
      { type: "mention", label: "Ada", id: "u1" },
      { type: "text", text: ", see " },
      { type: "mention", label: "Bob", id: "u2" },
      { type: "text", text: "!" },
    ]);
  });

  it("returns a single text part for text without mentions, and for an empty string", () => {
    expect(parseMessageIntoParts("just text")).toEqual([{ type: "text", text: "just text" }]);
    expect(parseMessageIntoParts("")).toEqual([{ type: "text", text: "" }]);
  });

  it("handles a message that is only a mention, and parses repeatedly without state leaking", () => {
    expect(parseMessageIntoParts("@[Ada](u:u1)")).toEqual([{ type: "mention", label: "Ada", id: "u1" }]);
    expect(parseMessageIntoParts("@[Ada](u:u1)")).toEqual([{ type: "mention", label: "Ada", id: "u1" }]);
  });
});

describe("[mentionUtils] messageContainsLlmMention", () => {
  it("recognises the legacy serialised bot mention", () => {
    expect(messageContainsLlmMention(`ask @[AI](u:${LLM_BOT_AUTHOR_ID}) please`)).toBe(true);
  });

  it("recognises a custom llm user id", () => {
    expect(messageContainsLlmMention("@[Helper](u:bot-7)", "bot-7")).toBe(true);
    expect(messageContainsLlmMention("@[Helper](u:bot-7)")).toBe(false);
  });

  it("recognises a plain @label (case-insensitive, optional @ in the label) but not a longer word", () => {
    expect(messageContainsLlmMention("hey @ai what now", LLM_BOT_AUTHOR_ID, "AI")).toBe(true);
    expect(messageContainsLlmMention("hey @AI what now", LLM_BOT_AUTHOR_ID, "@ai")).toBe(true);
    expect(messageContainsLlmMention("hey @airplane", LLM_BOT_AUTHOR_ID, "AI")).toBe(false);
  });

  it("is false for other mentions, a missing or blank label and regex characters in the label", () => {
    expect(messageContainsLlmMention("@[Ada](u:u1)")).toBe(false);
    expect(messageContainsLlmMention("@ai", LLM_BOT_AUTHOR_ID)).toBe(false);
    expect(messageContainsLlmMention("@ai", LLM_BOT_AUTHOR_ID, "  ")).toBe(false);
    expect(messageContainsLlmMention("@ai", LLM_BOT_AUTHOR_ID, "@")).toBe(false);
    expect(messageContainsLlmMention("ping @A.I now", LLM_BOT_AUTHOR_ID, "A.I")).toBe(true);
    expect(messageContainsLlmMention("ping @AxI now", LLM_BOT_AUTHOR_ID, "A.I")).toBe(false);
  });
});

describe("[mentionUtils] plain @label next to other text", () => {
  it("precondition: a plain mention at the start of the text or after punctuation is found", () => {
    expect(messageContainsLlmMention("@AI summarise", LLM_BOT_AUTHOR_ID, "AI")).toBe(true);
    expect(messageContainsLlmMention("thanks, @AI.", LLM_BOT_AUTHOR_ID, "AI")).toBe(true);
  });

  // COV-DEF-352: an e-mail address such as ada@ai.com counts as a mention of the AI (plans/coverage-defects.md)
  it.failing("COV-DEF-352 an e-mail address whose domain equals the AI label is not a mention of the AI", () => {
    expect(messageContainsLlmMention("write to ada@ai.com please", LLM_BOT_AUTHOR_ID, "AI")).toBe(false);
  });
});
