"use client";

import React from "react";

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\)|https?:\/\/[^\s)]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    const mdLinkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(part);
    if (mdLinkMatch) {
      return (
        <a key={idx} href={mdLinkMatch[2]} target="_blank" rel="noreferrer">
          {mdLinkMatch[1]}
        </a>
      );
    }
    if (/^https?:\/\//.test(part)) {
      return (
        <a key={idx} href={part} target="_blank" rel="noreferrer">
          {part}
        </a>
      );
    }
    return part;
  });
}

export function AssistantMarkdown({ content }: { content: string }) {
  const blocks = content.split(/```([\s\S]*?)```/g);

  return (
    <div className="assistant-md">
      {blocks.map((block, blockIdx) => {
        if (blockIdx % 2 === 1) {
          const lines = block.trim().split("\n");
          const codeBody = lines.length > 1 && /^[a-z0-9_-]+$/i.test(lines[0]) ? lines.slice(1).join("\n") : block.trim();
          return (
            <pre key={blockIdx} className="assistant-md-pre">
              <code>{codeBody}</code>
            </pre>
          );
        }

        const lines = block.split("\n").map((l) => l.trimEnd());
        const elements: React.ReactNode[] = [];
        let listItems: { ordered: boolean; text: string }[] = [];

        const flushList = (key: string) => {
          if (!listItems.length) return;
          const ordered = listItems[0].ordered;
          const Tag = ordered ? "ol" : "ul";
          elements.push(
            <Tag key={key}>
              {listItems.map((item, i) => (
                <li key={i}>{renderInline(item.text)}</li>
              ))}
            </Tag>,
          );
          listItems = [];
        };

        lines.forEach((line, lineIdx) => {
          const trimmed = line.trim();
          if (!trimmed) {
            flushList(`list-${blockIdx}-${lineIdx}`);
            return;
          }
          const ulMatch = /^[-*]\s+(.*)$/.exec(trimmed);
          const olMatch = /^\d+\.\s+(.*)$/.exec(trimmed);
          if (ulMatch) {
            if (listItems.length && listItems[0].ordered) flushList(`list-${blockIdx}-${lineIdx}`);
            listItems.push({ ordered: false, text: ulMatch[1] });
            return;
          }
          if (olMatch) {
            if (listItems.length && !listItems[0].ordered) flushList(`list-${blockIdx}-${lineIdx}`);
            listItems.push({ ordered: true, text: olMatch[1] });
            return;
          }
          flushList(`list-${blockIdx}-${lineIdx}`);

          if (trimmed.startsWith("### ")) {
            elements.push(<h4 key={`h-${blockIdx}-${lineIdx}`}>{renderInline(trimmed.slice(4))}</h4>);
          } else if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
            elements.push(
              <h3 key={`h-${blockIdx}-${lineIdx}`}>
                {renderInline(trimmed.replace(/^#+\s+/, ""))}
              </h3>,
            );
          } else {
            elements.push(<p key={`p-${blockIdx}-${lineIdx}`}>{renderInline(trimmed)}</p>);
          }
        });
        flushList(`list-end-${blockIdx}`);
        return <React.Fragment key={blockIdx}>{elements}</React.Fragment>;
      })}
    </div>
  );
}
