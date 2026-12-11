import { describe, expect, it } from "vitest";
import { createReportUrl, parseReportSearch } from "@/lib/validation/report";

describe("shareable report selection", () => {
  it("validates, deduplicates case-insensitively, and caps the total at three", () => {
    const selection = parseReportSearch(
      "?repo=facebook/react&compare=VERCEL/next.js,vercel/next.js,python/cpython,extra/repo&period=26",
    );
    expect(selection).toMatchObject({
      repository: "facebook/react",
      comparisons: ["vercel/next.js", "python/cpython"],
      period: 26,
      specified: true,
    });
  });

  it("preserves the default report when no parameters are provided", () => {
    expect(parseReportSearch("")).toEqual({
      repository: "facebook/react",
      comparisons: [],
      period: 12,
      specified: false,
    });
  });

  it("serializes the primary repository, comparisons, and selected period", () => {
    expect(createReportUrl("facebook/react", ["vercel/next.js"], 52)).toBe(
      "/?repo=facebook%2Freact&compare=vercel%2Fnext.js&period=52",
    );
  });

  it("does not serialize case-insensitive duplicates of the primary or comparison", () => {
    expect(createReportUrl(
      "facebook/react",
      ["FACEBOOK/react", "vercel/next.js", "VERCEL/next.js", "python/cpython"],
      26,
    )).toBe("/?repo=facebook%2Freact&compare=vercel%2Fnext.js%2Cpython%2Fcpython&period=26");
  });
});
