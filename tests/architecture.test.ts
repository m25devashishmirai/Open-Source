import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildArchitectureGraph, extractImports, parsePackageManifest } from "@/lib/github/architecture";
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
      ".github/ISSUE_TEMPLATE/bug.md",
      "CONTRIBUTING.md",
      "LICENSE",
      "next.config.ts",
      "tailwind.config.ts",
      "vitest.config.mts",
    ];

    const arch = buildArchitectureGraph("m25devashishmirai/Open-Source", "main", paths, false);
    expect(arch.totalFiles).toBe(paths.length);
    expect(arch.readiness).toEqual({
      contributing: true,
      codeOfConduct: false,
      security: false,
      issueTemplates: true,
      license: true,
    });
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

  it("extracts relative and alias imports resolved against known repository files", () => {
    const known = new Set([
      "components/dashboard/dashboard.tsx",
      "components/dashboard/formatters.ts",
      "lib/scoring/health.ts",
      "types/index.ts",
    ]);
    const code = `
      import { useState } from "react";
      import { calculateHealth } from "@/lib/scoring/health";
      import { formatNumber } from "./formatters";
      import type { HealthScore } from "@/types";
    `;
    const imports = extractImports("components/dashboard/dashboard.tsx", code, known);
    expect(imports).toEqual([
      "lib/scoring/health.ts",
      "components/dashboard/formatters.ts",
      "types/index.ts",
    ]);
  });

  it("parses package.json manifest dependencies and scripts", () => {
    const manifest = parsePackageManifest(
      JSON.stringify({
        name: "open-source-health-dashboard",
        version: "1.0.0",
        dependencies: { next: "^16.5.1", react: "^19.0.0" },
        devDependencies: { vitest: "^5.1.2" },
        scripts: { dev: "next dev", test: "vitest run" },
      }),
    );
    expect(manifest).toEqual({
      name: "open-source-health-dashboard",
      version: "1.0.0",
      dependencyCount: 2,
      devDependencyCount: 1,
      topDependencies: [
        { name: "next", version: "^16.5.1" },
        { name: "react", version: "^19.0.0" },
      ],
      scripts: ["dev", "test"],
    });
  });
});
