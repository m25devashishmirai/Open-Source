import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDeterministicSystemArchitecture,
  detectEntryPoints,
  detectRepositoryTechnologies,
} from "@/lib/architecture/analyzer";
import { computeGraphHighlightSet } from "@/lib/architecture/elk-layout";
import {
  buildSystemMermaid,
  isExcludedArchitecturePath,
  validateAndRepairSystemArchitecture,
} from "@/lib/architecture/schema";
import { GET as getFilePreview } from "@/app/api/architecture/file/route";
import { GET as getSystemArch } from "@/app/api/architecture/system/route";

describe("Phase 2C.4 Intelligent Repository Architecture", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("excludes secrets, binaries, lockfiles, and build artifacts while keeping source files", () => {
    expect(isExcludedArchitecturePath(".env")).toBe(true);
    expect(isExcludedArchitecturePath(".env.local")).toBe(true);
    expect(isExcludedArchitecturePath("config/credentials.json")).toBe(true);
    expect(isExcludedArchitecturePath("node_modules/react/index.js")).toBe(true);
    expect(isExcludedArchitecturePath("dist/bundle.min.js")).toBe(true);
    expect(isExcludedArchitecturePath("package-lock.json")).toBe(true);
    expect(isExcludedArchitecturePath("src/proxy/http/HttpSM.cc")).toBe(false);
    expect(isExcludedArchitecturePath("lib/architecture/analyzer.ts")).toBe(false);
  });

  it("detects technologies and entry points across C++, Next.js, and Python repositories", () => {
    const atsPaths = [
      "CMakeLists.txt",
      "include/proxy/http/HttpSM.h",
      "include/iocore/eventsystem/EventSystem.h",
      "src/proxy/http/HttpSM.cc",
      "src/iocore/cache/Cache.cc",
    ];
    expect(detectRepositoryTechnologies(atsPaths)).toEqual(expect.arrayContaining(["C++"]));
    expect(detectEntryPoints(atsPaths).map((e) => e.path)).toEqual(
      expect.arrayContaining(["include/proxy/http/HttpSM.h", "include/iocore/eventsystem/EventSystem.h"]),
    );

    const nextPaths = ["package.json", "next.config.ts", "app/layout.tsx", "app/page.tsx", "lib/core.ts"];
    expect(detectRepositoryTechnologies(nextPaths, '{"dependencies":{"@xyflow/react":"1.0"}}')).toEqual(
      expect.arrayContaining(["TypeScript", "Next.js", "React", "React Flow"]),
    );
    expect(detectEntryPoints(nextPaths).map((e) => e.path)).toEqual(
      expect.arrayContaining(["app/layout.tsx", "app/page.tsx"]),
    );
  });

  it("validates and repairs duplicate nodes, invalid group refs, invalid file paths, and invalid edge endpoints", () => {
    const known = new Set(["src/proxy/HttpSM.cc", "src/iocore/Cache.cc"]);
    const repaired = validateAndRepairSystemArchitecture(
      {
        overview: "Apache Traffic Server routes HTTP sessions through event-driven I/O and cache subsystems.",
        pattern: "Event-driven network proxy",
        groups: [{ id: "proxy", label: "HTTP Proxy", category: "api" }],
        nodes: [
          {
            id: "http_sm",
            groupId: "proxy",
            label: "HTTP Session",
            files: [{ path: "src/proxy/HttpSM.cc" }, { path: "fabricated/nonexistent.cc" }, { path: ".env.local" }],
            evidence: "verified",
          },
          {
            id: "http_sm", // duplicate ID
            groupId: "missing_group", // invalid group ref
            label: "Cache Core",
            files: [{ path: "fabricated/only.cc" }],
            evidence: "verified",
          },
          {
            id: "cache_core",
            groupId: "proxy",
            label: "Cache Engine",
            files: [{ path: "src/iocore/Cache.cc" }],
            evidence: "verified",
          },
        ],
        edges: [
          { source: "http_sm", target: "cache_core", label: "checks cache", evidence: "verified" },
          { source: "http_sm", target: "ghost_node", label: "broken edge", evidence: "inferred" },
        ],
      },
      {
        repository: "apache/trafficserver",
        branch: "master",
        commitSha: "abc1234567",
        technologies: ["C++"],
        knownPaths: known,
        inspectedFiles: 2,
        totalFiles: 100,
        truncatedTree: false,
        sourceMode: "gemini",
        coverageNote: "Sampled",
      },
    );

    expect(repaired).not.toBeNull();
    expect(repaired!.nodes).toHaveLength(3);
    expect(repaired!.nodes[0].id).toBe("http_sm");
    expect(repaired!.nodes[1].id).toBe("http_sm_2");
    expect(repaired!.nodes[1].groupId).toBe("proxy");
    expect(repaired!.nodes[0].files.map((f) => f.path)).toEqual(["src/proxy/HttpSM.cc"]);
    expect(repaired!.nodes[1].evidence).toBe("inferred"); // downgraded because no valid files/dirs
    expect(repaired!.edges).toHaveLength(1);
    expect(repaired!.edges[0].target).toBe("cache_core");
  });

  it("rejects malformed Gemini JSON and strips unsafe Mermaid directives", () => {
    expect(
      validateAndRepairSystemArchitecture(
        { overview: "too short", groups: [], nodes: [], edges: [] },
        {
          repository: "org/repo",
          branch: "main",
          commitSha: "1234567",
          technologies: [],
          knownPaths: new Set(),
          inspectedFiles: 0,
          totalFiles: 0,
          truncatedTree: false,
          sourceMode: "gemini",
          coverageNote: "",
        },
      ),
    ).toBeNull();

    const mermaid = buildSystemMermaid(
      [{ id: "g1", label: "%%{init: {'theme':'dark'}}%% Core", description: "", category: "primary" }],
      [
        {
          id: "n1",
          groupId: "g1",
          label: 'Node "A" <script>',
          description: "",
          responsibilities: [],
          category: "primary",
          type: "component",
          files: [],
          directories: [],
          evidence: "verified",
        },
      ],
      [],
    );
    expect(mermaid).not.toContain("%%{init");
    expect(mermaid).not.toContain("<script>");
  });

  it("handles empty repositories, circular graphs, and upstream/downstream/path highlighting", () => {
    const empty = buildDeterministicSystemArchitecture({
      repository: "org/empty",
      description: "",
      branch: "main",
      commitSha: "0000000",
      blobPaths: [],
      truncatedTree: false,
      technologies: [],
      entryPoints: [],
      verifiedImports: [],
      inspectedFiles: 0,
    });
    expect(empty.pattern).toBe("Empty repository");
    expect(empty.nodes).toHaveLength(1);

    const edges = [
      { id: "e1", source: "a", target: "b", label: "calls", type: "control" as const, evidence: "verified" as const },
      { id: "e2", source: "b", target: "c", label: "reads", type: "data" as const, evidence: "verified" as const },
      { id: "e3", source: "c", target: "a", label: "notifies", type: "event" as const, evidence: "inferred" as const },
    ];
    const down = computeGraphHighlightSet(edges, "a", "downstream");
    expect([...down.nodeIds]).toEqual(expect.arrayContaining(["a", "b", "c"]));
    const path = computeGraphHighlightSet(edges, "a", "path", "c");
    expect(path.nodeIds.has("c")).toBe(true);
  });

  it("blocks restricted paths in /api/architecture/file and validates repo param in /api/architecture/system", async () => {
    const badFile = await getFilePreview(
      new Request("http://localhost:3000/api/architecture/file?repo=facebook/react&path=.env.local"),
    );
    expect(badFile.status).toBe(400);

    const badRepo = await getSystemArch(
      new Request("http://localhost:3000/api/architecture/system?repo=not_a_repo"),
    );
    expect(badRepo.status).toBe(400);
  });
});
