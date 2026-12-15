"use client";

import Link from "next/link";
import React from "react";

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(
    /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((?:https?:\/\/|\/dashboard\/issues)[^)]+\)|https?:\/\/[^\s)]+)/g,
  );
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return <strong key={idx}>{renderInline(part.slice(2, -2))}</strong>;
    }
    const mdLinkMatch = /^\[([^\]]+)\]\(((?:https?:\/\/|\/dashboard\/issues)[^)]+)\)$/.exec(part);
    if (mdLinkMatch) {
      const href = mdLinkMatch[2];
      if (href.startsWith("/dashboard/issues")) {
        return (
          <Link
            key={idx}
            href={href}
            className="assistant-issue-link"
            onClick={() => {
              window.dispatchEvent(new CustomEvent("pulse-issue-link-click"));
            }}
          >
            {mdLinkMatch[1]}
          </Link>
        );
      }
      return (
        <a key={idx} href={href} target="_blank" rel="noreferrer">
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
        let tableRows: string[][] = [];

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

        const flushTable = (key: string) => {
          if (tableRows.length < 2) {
            for (const row of tableRows) {
              elements.push(<p key={`${key}-p-${elements.length}`}>{renderInline(row.join(" | "))}</p>);
            }
            tableRows = [];
            return;
          }
          const [header, ...rest] = tableRows;
          const isDivider = (row: string[]) => row.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
          const bodyRows = isDivider(rest[0]) ? rest.slice(1) : rest;
          elements.push(
            <div key={key} className="assistant-md-table-wrap">
              <table>
                <thead>
                  <tr>
                    {header.map((cell, cIdx) => (
                      <th key={cIdx}>{renderInline(cell)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx}>{renderInline(cell)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>,
          );
          tableRows = [];
        };

        lines.forEach((line, lineIdx) => {
          const trimmed = line.trim();
          if (!trimmed) {
            flushList(`list-${blockIdx}-${lineIdx}`);
            flushTable(`tbl-${blockIdx}-${lineIdx}`);
            return;
          }
          if (/^\|.+\|$/.test(trimmed)) {
            flushList(`list-${blockIdx}-${lineIdx}`);
            const cells = trimmed
              .slice(1, -1)
              .split("|")
              .map((c) => c.trim());
            tableRows.push(cells);
            return;
          }
          flushTable(`tbl-${blockIdx}-${lineIdx}`);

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
        flushTable(`tbl-end-${blockIdx}`);
        return <React.Fragment key={blockIdx}>{elements}</React.Fragment>;
      })}
    </div>
  );
}
