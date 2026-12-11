import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/page";

const getAnalysisMock = vi.fn();

vi.mock("@/lib/cache/analysis", () => ({
  getAnalysis: (...args: unknown[]) => getAnalysisMock(...args),
}));

import { GET } from "@/app/api/og/route";

describe("Dynamic OpenGraph metadata and image", () => {
  beforeEach(() => {
    getAnalysisMock.mockReset();
  });

  it("generates dynamic OpenGraph and Twitter metadata for shared reports", async () => {
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({
        repo: "vercel/next.js",
        compare: "vitejs/vite",
        period: "26",
      }),
    });

    expect(metadata.title).toBe("vercel/next.js vs vitejs/vite — Pulse");
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({
        url: "/api/og?repo=vercel%2Fnext.js&compare=vitejs%2Fvite&period=26",
        width: 1200,
        height: 630,
      }),
    ]);
  });

  it("returns a PNG image even if repository lookup fails", async () => {
    getAnalysisMock.mockRejectedValue(new Error("Rate limited"));
    const response = await GET(new Request("http://localhost:3000/api/og?repo=facebook/react&period=12"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("image/png");
    expect(response.headers.get("Cache-Control")).toContain("max-age=1800");
  });
});
