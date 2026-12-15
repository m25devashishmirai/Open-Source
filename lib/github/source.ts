import { getOrSet } from "@/lib/cache/memory";
import { assertPublicRepository } from "@/lib/github/analyze";
import {
  getRequestTokenScope,
  githubRequest,
  githubRequestOutcome,
  hasRequestGitHubToken,
} from "@/lib/github/client";
import type {
  IssueSourceContext,
  RepositoryMetadata,
  SourceExcerpt,
} from "@/types";

const SOURCE_CACHE_TTL_SEC = 600;
const MAX_RETRIEVED_FILES = 5;
const MAX_FILE_BYTES = 80_000;
const MAX_SNIPPET_CHARS = 2_800;
const MAX_TOTAL_EXCERPT_CHARS = 12_000;
const MAX_TRAVERSAL_DIRS = 6;

const EXCLUDED_PATH_RE =
  /(^|\/)(node_modules|dist|build|\.next|out|coverage|\.git|vendor|__pycache__|target)(\/|$)/i;
const BINARY_OR_LOCK_RE =
  /(\.(png|jpe?g|gif|webp|ico|svg|woff2?|ttf|eot|pdf|zip|tar|gz|wasm|map|lock)|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.min\.(js|css))$/i;
const CREDENTIAL_PATH_RE = /(^|\/)(\.env($|\..*)|.*secret.*|.*credential.*|id_rsa|.*\.pem|.*\.key)$/i;

export function isExcludedSourcePath(path: string): boolean {
  return (
    EXCLUDED_PATH_RE.test(path) ||
    BINARY_OR_LOCK_RE.test(path) ||
    CREDENTIAL_PATH_RE.test(path)
  );
}

export function detectLanguageFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs")) return "javascript";
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".java")) return "java";
  if (lower.endsWith(".go")) return "go";
  if (lower.endsWith(".rs")) return "rust";
  if (lower.endsWith(".cpp") || lower.endsWith(".cc") || lower.endsWith(".hpp") || lower.endsWith(".h")) return "cpp";
  if (lower.endsWith(".css") || lower.endsWith(".scss")) return "css";
  if (lower.endsWith(".html")) return "html";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".md") || lower.endsWith(".mdx")) return "markdown";
  return "text";
}

export function extractIssueHints(text: string): {
  explicitPaths: string[];
  symbols: string[];
} {
  const explicitPaths = new Set<string>();
  const symbols = new Set<string>();

  // Explicit file paths & stack-trace file references
  const pathRe = /(?:^|[\s(`"'[])([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+\.[a-zA-Z0-9]{1,8}|[a-zA-Z0-9_-]+\.(?:ts|tsx|js|jsx|py|go|rs|java|cpp|css|json|md))\b/g;
  let match: RegExpExecArray | null;
  while ((match = pathRe.exec(text)) !== null) {
    const candidate = match[1].replace(/^\/+/, "");
    if (!isExcludedSourcePath(candidate) && candidate.length <= 140) {
      explicitPaths.add(candidate);
    }
  }

  // Function / method / class / identifier references like andThen(), Result, getStaticPaths
  const symRe = /\b([A-Za-z_][A-Za-z0-9_]{2,40})(?:\(\))?/g;
  const stopWords = new Set([
    "the", "this", "that", "with", "from", "have", "when", "where", "what", "which",
    "issue", "error", "expected", "actual", "behavior", "steps", "reproduce", "version",
    "react", "next", "true", "false", "null", "undefined", "const", "return", "function",
    "import", "export", "async", "await", "https", "http", "github", "com",
  ]);
  while ((match = symRe.exec(text)) !== null) {
    const sym = match[1];
    if (!stopWords.has(sym.toLowerCase()) && (/[A-Z]/.test(sym) || text.includes(`${sym}(`))) {
      symbols.add(sym);
    }
  }

  return {
    explicitPaths: [...explicitPaths].slice(0, 12),
    symbols: [...symbols].slice(0, 16),
  };
}

export function extractRelevantExcerpts(
  rawContent: string,
  path: string,
  symbols: ReadonlyArray<string>,
  matchReason: SourceExcerpt["matchReason"],
  githubUrlBase: string,
): SourceExcerpt | null {
  if (!rawContent || rawContent.includes("\u0000")) return null;
  const lines = rawContent.replace(/\r\n/g, "\n").split("\n");
  const language = detectLanguageFromPath(path);

  // Find lines matching issue symbols
  const matchedIndices: number[] = [];
  if (symbols.length > 0) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (symbols.some((sym) => line.includes(sym))) {
        matchedIndices.push(i);
      }
    }
  }

  let startIdx = 0;
  let endIdx = Math.min(lines.length - 1, 75);

  if (matchedIndices.length > 0) {
    const anchor = matchedIndices[0];
    startIdx = Math.max(0, anchor - 14);
    endIdx = Math.min(lines.length - 1, anchor + 55);
  }

  // Always preserve top import block if close, or prepend imports when deep in file
  const headerLines: string[] = [];
  if (startIdx > 0) {
    for (let i = 0; i < Math.min(12, startIdx); i += 1) {
      if (/^(import|from|use|#include|package)\b/.test(lines[i].trim())) {
        headerLines.push(`${i + 1}: ${lines[i]}`);
      }
    }
  }

  const bodyLines = lines
    .slice(startIdx, endIdx + 1)
    .map((line, offset) => `${startIdx + offset + 1}: ${line}`);

  let snippet =
    headerLines.length > 0
      ? [...headerLines, "// ...", ...bodyLines].join("\n")
      : bodyLines.join("\n");

  let truncated = endIdx < lines.length - 1 || startIdx > 0;
  if (snippet.length > MAX_SNIPPET_CHARS) {
    snippet = `${snippet.slice(0, MAX_SNIPPET_CHARS - 20)}\n// ... (truncated)`;
    truncated = true;
  }

  const startLine = startIdx + 1;
  const endLine = endIdx + 1;
  return {
    path,
    language,
    startLine,
    endLine,
    snippet,
    githubUrl: `${githubUrlBase}/${path}#L${startLine}-L${endLine}`,
    matchReason,
    truncated,
  };
}

interface TreeEntry {
  path: string;
  type: "blob" | "tree";
  size?: number;
}

interface TreeResponse {
  sha: string;
  truncated?: boolean;
  tree: TreeEntry[];
}

interface ContentResponse {
  type?: string;
  size?: number;
  encoding?: string;
  content?: string;
}

async function fetchTextFile(
  fullName: string,
  path: string,
  commitSha: string,
): Promise<string | null> {
  try {
    const res = await githubRequestOutcome<ContentResponse>(
      `/repos/${fullName}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(commitSha)}`,
    );
    if (res.kind !== "ok" || res.data.type !== "file") return null;
    if ((res.data.size ?? 0) > MAX_FILE_BYTES) return null;
    if (res.data.encoding === "base64" && res.data.content) {
      return Buffer.from(res.data.content.replace(/\n/g, ""), "base64").toString("utf8");
    }
    return null;
  } catch {
    return null;
  }
}

function detectTestCommandHint(manifestPath: string, content: string): string | null {
  if (manifestPath === "package.json") {
    try {
      const pkg = JSON.parse(content) as {
        packageManager?: string;
        scripts?: Record<string, string>;
      };
      const pm = pkg.packageManager?.startsWith("pnpm")
        ? "pnpm"
        : pkg.packageManager?.startsWith("yarn")
          ? "yarn"
          : "npm";
      if (pkg.scripts?.test) {
        return pm === "npm" ? `npm test (${pkg.scripts.test})` : `${pm} test (${pkg.scripts.test})`;
      }
    } catch {
      return null;
    }
  }
  if (manifestPath === "pyproject.toml") return "pytest";
  if (manifestPath === "Cargo.toml") return "cargo test";
  if (manifestPath === "go.mod") return "go test ./...";
  return null;
}

export async function getIssueSourceContext(params: {
  repository: string;
  issueText: string;
  linkedPullNumbers?: number[];
  forceRefresh?: boolean;
}): Promise<IssueSourceContext> {
  const scope = getRequestTokenScope();
  const normalized = params.repository.toLowerCase();
  const { explicitPaths, symbols } = extractIssueHints(params.issueText);
  const cacheKey = `issues:source:v1:${scope}:${normalized}:${explicitPaths.join(",")}:${symbols.slice(0, 6).join(",")}`;

  const cached = await getOrSet<Omit<IssueSourceContext, "cacheSource">>(
    cacheKey,
    SOURCE_CACHE_TTL_SEC,
    async () => {
      let metadata: RepositoryMetadata;
      if (hasRequestGitHubToken()) {
        metadata = await githubRequest<RepositoryMetadata>(`/repos/${params.repository}`);
      } else {
        metadata = (
          await getOrSet<RepositoryMetadata>(`metadata:v2:${scope}:${normalized}`, 3600, async () => {
            const fetched = await githubRequest<RepositoryMetadata>(`/repos/${params.repository}`);
            assertPublicRepository(fetched);
            return fetched;
          })
        ).value;
      }
      assertPublicRepository(metadata);

      const fullName = metadata.full_name || params.repository;
      const defaultBranch = metadata.default_branch || "main";

      // 1. Pin consistent commit SHA for default branch
      const branchCommit = await githubRequest<{ sha: string }>(
        `/repos/${fullName}/commits/${encodeURIComponent(defaultBranch)}`,
      );
      const commitSha = branchCommit.sha;
      const githubUrlBase = `https://github.com/${fullName}/blob/${commitSha}`;

      // 2. Fetch repository tree pinned to commitSha
      const treeRes = await githubRequest<TreeResponse>(
        `/repos/${fullName}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
      );
      const blobs = (treeRes.tree ?? []).filter(
        (entry) =>
          entry.type === "blob" &&
          !isExcludedSourcePath(entry.path) &&
          (entry.size ?? 0) <= MAX_FILE_BYTES,
      );

      // Bounded directory traversal when GitHub truncates large recursive trees
      const extraPaths: string[] = [];
      if (treeRes.truncated && explicitPaths.length > 0) {
        const dirs = [
          ...new Set(
            explicitPaths
              .map((p) => p.split("/").slice(0, -1).join("/"))
              .filter(Boolean),
          ),
        ].slice(0, MAX_TRAVERSAL_DIRS);
        const dirResults = await Promise.allSettled(
          dirs.map((dir) =>
            githubRequest<{ path: string; type: string }[]>(
              `/repos/${fullName}/contents/${dir.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(commitSha)}`,
            ),
          ),
        );
        for (const r of dirResults) {
          if (r.status === "fulfilled" && Array.isArray(r.value)) {
            for (const item of r.value) {
              if (item.type === "file" && !isExcludedSourcePath(item.path)) {
                extraPaths.push(item.path);
              }
            }
          }
        }
      }

      const allPaths = [...new Set([...blobs.map((b) => b.path), ...extraPaths])];

      // 3. Collect linked PR changed files if available
      const prFilePaths: string[] = [];
      for (const prNum of (params.linkedPullNumbers ?? []).slice(0, 2)) {
        try {
          const prFiles = await githubRequest<{ filename: string }[]>(
            `/repos/${fullName}/pulls/${prNum}/files?per_page=15`,
          );
          for (const f of prFiles) {
            if (!isExcludedSourcePath(f.filename)) prFilePaths.push(f.filename);
          }
        } catch {
          // Linked PR files are optional
        }
      }

      // 4. Score and rank candidate files
      const chosen: { path: string; reason: SourceExcerpt["matchReason"] }[] = [];
      const seen = new Set<string>();
      const addCandidate = (path: string, reason: SourceExcerpt["matchReason"]) => {
        if (seen.has(path) || chosen.length >= MAX_RETRIEVED_FILES || isExcludedSourcePath(path)) return;
        seen.add(path);
        chosen.push({ path, reason });
      };

      for (const hint of explicitPaths) {
        const exact = allPaths.find((p) => p === hint);
        if (exact) {
          addCandidate(exact, "explicit_path");
          continue;
        }
        const suffix = allPaths.find((p) => p.endsWith(`/${hint}`) || p.endsWith(hint));
        if (suffix) addCandidate(suffix, "explicit_path");
      }

      for (const prPath of prFilePaths) {
        addCandidate(prPath, "linked_pr");
      }

      for (const sym of symbols) {
        const lowerSym = sym.toLowerCase();
        const matchPath = allPaths.find((p) => {
          const base = p.split("/").pop()?.toLowerCase() ?? "";
          return base.includes(lowerSym) && !/\.(test|spec)\./i.test(base);
        });
        if (matchPath) addCandidate(matchPath, "symbol_match");
      }

      // Add related test file for the top matched implementation file
      if (chosen.length > 0) {
        const primaryBase = chosen[0].path.split("/").pop()?.replace(/\.[^.]+$/, "").toLowerCase();
        if (primaryBase) {
          const testMatch = allPaths.find(
            (p) =>
              p.toLowerCase().includes(primaryBase) &&
              /(\.test\.|\.spec\.|-test\.|__tests__)/i.test(p),
          );
          if (testMatch) addCandidate(testMatch, "related_test");
        }
      }

      // 5. Fetch manifest for test command hint + selected source files concurrently
      const manifestPath = ["package.json", "pyproject.toml", "Cargo.toml", "go.mod"].find((m) =>
        allPaths.includes(m),
      );

      const [manifestText, ...fileTexts] = await Promise.all([
        manifestPath ? fetchTextFile(fullName, manifestPath, commitSha) : Promise.resolve(null),
        ...chosen.map((c) => fetchTextFile(fullName, c.path, commitSha)),
      ]);

      const testCommandHint =
        manifestPath && manifestText ? detectTestCommandHint(manifestPath, manifestText) : null;

      const files: SourceExcerpt[] = [];
      let totalChars = 0;
      for (let i = 0; i < chosen.length; i += 1) {
        const content = fileTexts[i];
        if (!content) continue;
        const excerpt = extractRelevantExcerpts(
          content,
          chosen[i].path,
          symbols,
          chosen[i].reason,
          githubUrlBase,
        );
        if (!excerpt) continue;
        if (totalChars + excerpt.snippet.length > MAX_TOTAL_EXCERPT_CHARS) break;
        totalChars += excerpt.snippet.length;
        files.push(excerpt);
      }

      return {
        repository: fullName,
        defaultBranch,
        commitSha,
        truncatedTree: Boolean(treeRes.truncated),
        testCommandHint,
        files,
      };
    },
  );

  return {
    ...cached.value,
    cacheSource: cached.hit ? "memory" : "fresh",
  };
}
