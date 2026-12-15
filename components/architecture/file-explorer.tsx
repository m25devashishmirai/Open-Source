"use client";

import {
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  ExternalLink,
  FileCode2,
  Folder,
  FolderOpen,
  Search,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { getSessionGitHubToken } from "@/components/dashboard/formatters";
import type { ArchitectureFilePreview } from "@/types/architecture";

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: Map<string, TreeNode>;
}

function buildTree(paths: string[]): TreeNode {
  const root: TreeNode = { name: "", path: "", isDir: true, children: new Map() };
  for (const rawPath of paths) {
    const parts = rawPath.split("/").filter(Boolean);
    let curr = root;
    let acc = "";
    parts.forEach((part, idx) => {
      acc = acc ? `${acc}/${part}` : part;
      const isDir = idx < parts.length - 1;
      let next = curr.children.get(part);
      if (!next) {
        next = { name: part, path: acc, isDir, children: new Map() };
        curr.children.set(part, next);
      }
      curr = next;
    });
  }
  return root;
}

function sortTreeChildren(map: Map<string, TreeNode>): TreeNode[] {
  return [...map.values()].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

interface FileExplorerProps {
  repository: string;
  commitSha: string;
  treePaths: string[];
  initialFilePath?: string | null;
  onLocateInArchitecture: (path: string) => void;
  onAskAiAboutFile: (path: string, excerpt: string) => void;
}

export function FileExplorer({
  repository,
  commitSha,
  treePaths,
  initialFilePath,
  onLocateInArchitecture,
  onAskAiAboutFile,
}: FileExplorerProps) {
  const [search, setSearch] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => {
    const init = new Set<string>();
    if (initialFilePath) {
      const parts = initialFilePath.split("/").slice(0, -1);
      let acc = "";
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        init.add(acc);
      }
    }
    return init;
  });
  const [selectedPath, setSelectedPath] = useState<string | null>(() => initialFilePath ?? treePaths[0] ?? null);
  const [preview, setPreview] = useState<ArchitectureFilePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const filteredPaths = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return treePaths;
    return treePaths.filter((p) => p.toLowerCase().includes(q)).slice(0, 120);
  }, [treePaths, search]);

  const rootTree = useMemo(() => buildTree(filteredPaths), [filteredPaths]);

  useEffect(() => {
    if (!selectedPath) return;
    const ctrl = new AbortController();
    const token = getSessionGitHubToken();
    const headers: Record<string, string> = {};
    if (token) headers["x-github-token"] = token;

    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/architecture/file?repo=${encodeURIComponent(repository)}&path=${encodeURIComponent(selectedPath)}&ref=${encodeURIComponent(commitSha || "HEAD")}`,
          { headers, signal: ctrl.signal },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load file preview.");
        if (!ctrl.signal.aborted) setPreview(data as ArchitectureFilePreview);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load file preview.");
        setPreview(null);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();

    return () => ctrl.abort();
  }, [repository, commitSha, selectedPath]);

  const toggleDir = (path: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const isExpanded = search.trim().length > 0 || expandedDirs.has(node.path);
    if (node.isDir) {
      const children = sortTreeChildren(node.children);
      return (
        <div key={node.path}>
          <button
            type="button"
            className="arch-fe-row dir"
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            onClick={() => toggleDir(node.path)}
          >
            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {isExpanded ? <FolderOpen size={13} /> : <Folder size={13} />}
            <span>{node.name}</span>
          </button>
          {isExpanded && children.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    return (
      <button
        key={node.path}
        type="button"
        className={`arch-fe-row file ${selectedPath === node.path ? "active" : ""}`}
        style={{ paddingLeft: `${24 + depth * 14}px` }}
        onClick={() => setSelectedPath(node.path)}
      >
        <FileCode2 size={13} />
        <span className="mono">{node.name}</span>
      </button>
    );
  };

  const breadcrumbs = selectedPath ? selectedPath.split("/") : [];

  return (
    <div className="arch-fe-shell">
      <div className="arch-fe-sidebar">
        <div className="arch-fe-search">
          <Search size={14} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter repository files…"
            aria-label="Filter repository files"
          />
        </div>
        <div className="arch-fe-tree" role="tree" aria-label="Repository file tree">
          {sortTreeChildren(rootTree.children).map((node) => renderNode(node, 0))}
          {filteredPaths.length === 0 && (
            <div className="arch-fe-empty">No files match &ldquo;{search}&rdquo;.</div>
          )}
        </div>
      </div>

      <div className="arch-fe-viewer">
        {selectedPath ? (
          <>
            <div className="arch-fe-header">
              <div className="arch-fe-breadcrumbs mono" aria-label="File breadcrumb">
                {breadcrumbs.map((seg, i) => (
                  <span key={`${seg}-${i}`}>
                    {i > 0 && <span className="arch-fe-sep">/</span>}
                    {seg}
                  </span>
                ))}
              </div>
              <div className="arch-fe-actions">
                <button
                  type="button"
                  onClick={() => onLocateInArchitecture(selectedPath)}
                  title="Locate containing component in System Diagram"
                >
                  <Compass size={13} />
                  Locate in architecture
                </button>
                {preview && !preview.binary && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAiAboutFile(
                        selectedPath,
                        preview.content.split("\n").slice(0, 80).join("\n"),
                      )
                    }
                  >
                    <Sparkles size={13} />
                    Ask AI
                  </button>
                )}
                {preview && !preview.binary && (
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(preview.content);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                )}
                <a
                  href={`https://github.com/${repository}/blob/${encodeURIComponent(commitSha || "HEAD")}/${selectedPath}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} />
                  GitHub
                </a>
              </div>
            </div>

            {loading && <div className="arch-fe-state">Loading source preview…</div>}
            {error && <div className="arch-fe-state error">{error}</div>}
            {!loading && !error && preview?.binary && (
              <div className="arch-fe-state">
                Binary or unsupported file preview ({preview.size} bytes). Open on GitHub to inspect.
              </div>
            )}
            {!loading && !error && preview && !preview.binary && (
              <div className="arch-fe-code-wrap">
                {preview.truncated && (
                  <div className="arch-fe-notice">
                    Preview truncated at 150 KB ({preview.lines} lines shown).
                  </div>
                )}
                <pre className="arch-fe-code mono">
                  {preview.content.split("\n").map((line, idx) => (
                    <div key={idx} className="arch-fe-line">
                      <span className="arch-fe-ln">{idx + 1}</span>
                      <span className="arch-fe-txt">{line || " "}</span>
                    </div>
                  ))}
                </pre>
              </div>
            )}
          </>
        ) : (
          <div className="arch-fe-state">Select a file from the tree to preview its source.</div>
        )}
      </div>
    </div>
  );
}
