import { NextResponse } from "next/server";
import { isExcludedArchitecturePath, isSafeRepositoryPath } from "@/lib/architecture/schema";
import { assertPublicRepository } from "@/lib/github/analyze";
import { GitHubApiError, githubRequest, withGitHubToken } from "@/lib/github/client";
import { parseRepositoryInput } from "@/lib/validation/repository";
import type { RepositoryMetadata } from "@/types";
import type { ArchitectureFilePreview } from "@/types/architecture";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PREVIEW_BYTES = 150_000;

function sanitizeTokenHeader(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 255 || /[\r\n\s]/.test(trimmed)) return undefined;
  return trimmed;
}

function detectLanguage(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    mjs: "javascript",
    cjs: "javascript",
    py: "python",
    go: "go",
    rs: "rust",
    cc: "cpp",
    cpp: "cpp",
    cxx: "cpp",
    c: "c",
    h: "c",
    hpp: "cpp",
    java: "java",
    json: "json",
    yml: "yaml",
    yaml: "yaml",
    md: "markdown",
    css: "css",
    html: "html",
    sh: "bash",
    sql: "sql",
  };
  return map[ext] ?? "text";
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const repository = parseRepositoryInput(url.searchParams.get("repo") ?? "");
    const rawPath = (url.searchParams.get("path") ?? "").trim().replace(/^\/+/, "");
    const ref = (url.searchParams.get("ref") ?? "HEAD").trim();

    if (!isSafeRepositoryPath(rawPath) || isExcludedArchitecturePath(rawPath)) {
      return NextResponse.json(
        { error: "This file path cannot be previewed (excluded, binary, or restricted)." },
        { status: 400 },
      );
    }

    const token = sanitizeTokenHeader(request.headers.get("x-github-token"));
    const preview = await withGitHubToken(token, async (): Promise<ArchitectureFilePreview> => {
      const repoMetadata = await githubRequest<RepositoryMetadata>(`/repos/${repository}`);
      assertPublicRepository(repoMetadata);

      const encodedPath = rawPath.split("/").map(encodeURIComponent).join("/");
      const data = await githubRequest<{
        type?: string;
        size?: number;
        content?: string;
        encoding?: string;
      }>(`/repos/${repository}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`);

      const size = typeof data.size === "number" ? data.size : 0;
      if (data.type !== "file" || typeof data.content !== "string" || data.encoding !== "base64") {
        return {
          repository,
          path: rawPath,
          ref,
          language: detectLanguage(rawPath),
          size,
          lines: 0,
          truncated: false,
          binary: true,
          content: "",
        };
      }

      const rawBuffer = Buffer.from(data.content, "base64");
      const truncated = rawBuffer.byteLength > MAX_PREVIEW_BYTES || size > MAX_PREVIEW_BYTES;
      const sliced = rawBuffer.subarray(0, MAX_PREVIEW_BYTES);
      const isBinary = sliced.includes(0);

      if (isBinary) {
        return {
          repository,
          path: rawPath,
          ref,
          language: detectLanguage(rawPath),
          size,
          lines: 0,
          truncated: false,
          binary: true,
          content: "",
        };
      }

      const content = sliced.toString("utf8");
      return {
        repository,
        path: rawPath,
        ref,
        language: detectLanguage(rawPath),
        size,
        lines: content.split("\n").length,
        truncated,
        binary: false,
        content,
      };
    });

    return NextResponse.json(preview);
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message, status: error.status, retryAfter: error.retryAfter },
        { status: error.status },
      );
    }
    return NextResponse.json({ error: "Could not load file preview." }, { status: 400 });
  }
}
