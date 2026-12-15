"use client";

import { Fragment, type ReactNode } from "react";

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe =
    /(`[^`]+`|!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\n]+)\*|~~([^~\n]+)~~)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={key} className="md-inline-code">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("![")) {
      const alt = match[2] || "Issue attachment";
      const src = match[3] || "";
      if (isSafeHttpUrl(src)) {
        nodes.push(
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={key}
            src={src}
            alt={alt}
            loading="lazy"
            className="md-safe-image"
            referrerPolicy="no-referrer"
          />,
        );
      } else {
        nodes.push(`[image: ${alt}]`);
      }
    } else if (token.startsWith("[")) {
      const label = match[4];
      const href = match[5];
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a key={key} href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(<strong key={key}>{match[6] ?? match[7]}</strong>);
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key}>{match[8]}</em>);
    } else if (token.startsWith("~~")) {
      nodes.push(<del key={key}>{match[9]}</del>);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.map((item, i) => <Fragment key={`${keyPrefix}-f-${i}`}>{item}</Fragment>);
}

export function SafeMarkdown({ content }: { content: string }) {
  const normalized = content.replace(/\r\n/g, "\n");
  if (!normalized.trim()) {
    return <p className="md-empty">No description provided.</p>;
  }

  const lines = normalized.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceMatch = /^```([a-zA-Z0-9_-]*)\s*$/.exec(line.trim());
    if (fenceMatch) {
      const lang = fenceMatch[1] || "text";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <div key={`code-${blockKey++}`} className="md-code-block">
          <div className="md-code-lang">{lang}</div>
          <pre>
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>,
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = renderInline(headingMatch[2], `h-${blockKey}`);
      const key = `h-${blockKey++}`;
      if (level === 1) blocks.push(<h3 key={key}>{headingText}</h3>);
      else if (level === 2) blocks.push(<h4 key={key}>{headingText}</h4>);
      else blocks.push(<h5 key={key}>{headingText}</h5>);
      i += 1;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote key={`bq-${blockKey++}`} className="md-blockquote">
          {renderInline(quoteLines.join(" "), `bq-${blockKey}`)}
        </blockquote>,
      );
      continue;
    }

    // Unordered or ordered list
    if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (
        i < lines.length &&
        (ordered ? /^\s*\d+\.\s+/.test(lines[i]) : /^\s*[-*+]\s+/.test(lines[i]))
      ) {
        items.push(lines[i].replace(/^\s*(?:[-*+]|\d+\.)\s+/, ""));
        i += 1;
      }
      const ListTag = ordered ? "ol" : "ul";
      const key = `list-${blockKey++}`;
      blocks.push(
        <ListTag key={key} className="md-list">
          {items.map((item, idx) => (
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`)}</li>
          ))}
        </ListTag>,
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith(">") &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${blockKey++}`} className="md-paragraph">
        {renderInline(paraLines.join(" "), `p-${blockKey}`)}
      </p>,
    );
  }

  return <div className="safe-markdown">{blocks}</div>;
}
