import { describe, expect, it } from "vitest";
import { average, busFactor, hoursBetween, median } from "@/lib/analytics/metrics";
import { parseRepositoryInput, repositoryInputSchema } from "@/lib/validation/repository";

describe("repository input", () => {
  it("normalizes repository identifiers and GitHub URLs", () => {
    expect(parseRepositoryInput("https://github.com/Facebook/React.git/")).toBe("facebook/react");
    expect(parseRepositoryInput("vercel/next.js")).toBe("vercel/next.js");
  });

  it("rejects non-repository URLs and malformed input", () => {
    expect(repositoryInputSchema.safeParse("https://example.com/owner/repo").success).toBe(false);
    expect(repositoryInputSchema.safeParse("owner/repo/extra").success).toBe(false);
    expect(repositoryInputSchema.safeParse("owner name/repo").success).toBe(false);
    expect(repositoryInputSchema.safeParse("owner/../secrets").success).toBe(false);
  });
});

describe("time analytics", () => {
  it("calculates mean, median, and elapsed hours", () => {
    expect(average([2, 4, 9])).toBe(5);
    expect(median([9, 2, 4])).toBe(4);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(hoursBetween("2024-01-01T00:00:00Z", "2024-01-02T12:00:00Z")).toBe(36);
  });

  it("keeps empty and invalid durations as missing data", () => {
    expect(average([])).toBeNull();
    expect(median([])).toBeNull();
    expect(hoursBetween("not-a-date", "2024-01-02T12:00:00Z")).toBeNull();
    expect(hoursBetween("2024-01-03T00:00:00Z", "2024-01-02T12:00:00Z")).toBeNull();
  });

  it("calculates bus factor and top contributor share", () => {
    expect(busFactor([60, 20, 10, 10])).toEqual({ count: 1, topSharePct: 60 });
    expect(busFactor([30, 30, 20, 20])).toEqual({ count: 2, topSharePct: 30 });
    expect(busFactor([])).toEqual({ count: null, topSharePct: null });
    expect(busFactor([0, -5])).toEqual({ count: null, topSharePct: null });
  });
});
