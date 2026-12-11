import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildArchitectureGraph } from "@/lib/github/architecture";
import { GitHubApiError } from "@/lib/github/client";

const getArchitectureMock = vi.fn();

vi.mock("@/lib/github/architecture", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/architecture")>();
  return {
    ...actual,
    getRepositoryArchitecture: (...args: unknown[]) => getArchitectureMock(...args),
  };
});

import { GET } from "@/app/api/architecture/[...repository]/route";

describe("Repository architecture analyzer", () => {
  beforeEach(() => {
    getArchitectureMock.mockReset();
  });

  it("classifies repository paths into layers, edges, stack, and Mermaid flowchart", () => {
    const paths = [
      "app/page.tsx",
      "components/dashboard/dashboard.tsx",
      "app/api/analyze/[...repository]/route.ts",
      "lib/github/analyze.ts",
      "models/index.ts",
      "tests/scoring.test.ts",
      ".github/workflows/ci.yml",
      "next.config.ts",
      "tailwind.config.ts",
      "vitest.config.mts",
    ];

    const arch = buildArchitectureGraph("m25devashishmirai/Open-Source", "main", paths, false);
    expect(arch.totalFiles).toBe(paths.length);
    expect(arch.nodes.map((n) => n.id)).toEqual(["ui", "api", "core", "data", "tests", "infra"]);
    expect(arch.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: "ui", to: "api" }),
        expect.objectContaining({ from: "api", to: "core" }),
        expect.objectContaining({ from: "core", to: "data" }),
        expect.objectContaining({ from: "tests", to: "core" }),
      ]),
    );
    expect(arch.stack).toEqual(
      expect.arrayContaining(["TypeScript", "Next.js", "React", "Tailwind CSS", "Vitest", "GitHub Actions"]),
    );
    expect(arch.mermaid).toContain("flowchart LR");
    expect(arch.mermaid).toContain("ui -->|HTTP / API calls| api");
  });

  it("serves architecture JSON and handles invalid/404 requests", async () => {
    const sample = buildArchitectureGraph("facebook/react", "main", ["packages/react/index.js"], false);
    getArchitectureMock.mockResolvedValue(sample);

    const ok = await GET(new Request("http://localhost:3000/api/architecture/facebook/react?branch=main"), {
      params: Promise.resolve({ repository: ["facebook", "react"] }),
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ repository: "facebook/react", totalFiles: 1 });

    getArchitectureMock.mockRejectedValue(new GitHubApiError("Not found", 404));
    const missing = await GET(new Request("http://localhost:3000/api/architecture/org/missing"), {
      params: Promise.resolve({ repository: ["org", "missing"] }),
    });
    expect(missing.status).toBe(404);
  });
});
