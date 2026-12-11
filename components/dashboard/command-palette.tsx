"use client";

import {
  Activity,
  BarChart3,
  CircleHelp,
  Clock3,
  Copy,
  GitPullRequest,
  Github,
  History,
  KeyRound,
  LayoutDashboard,
  Moon,
  Network,
  Plus,
  Search,
  Settings2,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseRepositoryInput } from "@/lib/validation/repository";
import type { NavItem, Period } from "./formatters";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface CommandPaletteProps {
  onClose: () => void;
  history: string[];
  dark: boolean;
  canCompareMore: boolean;
  comparedNames: string[];
  onAnalyzeRepo: (repo: string) => void;
  onCompareRepo: (repo: string) => void;
  onSelectSection: (section: NavItem) => void;
  onToggleTheme: () => void;
  onCopyReportLink: () => void;
  onChangePeriod: (period: Period) => void;
  onOpenTokenModal: () => void;
}

const popularRepos = [
  "facebook/react",
  "vercel/next.js",
  "vitejs/vite",
  "tailwindlabs/tailwindcss",
];

const sectionEntries: { name: NavItem; icon: React.ReactNode }[] = [
  { name: "Overview", icon: <LayoutDashboard size={15} /> },
  { name: "Analytics", icon: <BarChart3 size={15} /> },
  { name: "Architecture", icon: <Network size={15} /> },
  { name: "Issues", icon: <CircleHelp size={15} /> },
  { name: "Contributors", icon: <Users size={15} /> },
  { name: "Releases", icon: <GitPullRequest size={15} /> },
  { name: "Compare", icon: <Activity size={15} /> },
  { name: "History", icon: <History size={15} /> },
  { name: "Settings", icon: <Settings2 size={15} /> },
];

export function CommandPalette({
  onClose,
  history,
  dark,
  canCompareMore,
  comparedNames,
  onAnalyzeRepo,
  onCompareRepo,
  onSelectSection,
  onToggleTheme,
  onCopyReportLink,
  onChangePeriod,
  onOpenTokenModal,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, []);

  const parsedRepo = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return null;
    try {
      return parseRepositoryInput(trimmed);
    } catch {
      return null;
    }
  }, [query]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [];

    if (parsedRepo) {
      list.push({
        id: `analyze:${parsedRepo}`,
        group: "REPOSITORY",
        label: `Analyze ${parsedRepo}`,
        hint: "Open dashboard",
        icon: <Github size={15} />,
        onSelect: () => {
          onAnalyzeRepo(parsedRepo);
          onClose();
        },
      });
      const alreadyCompared = comparedNames.some(
        (name) => name.toLowerCase() === parsedRepo.toLowerCase(),
      );
      if (canCompareMore && !alreadyCompared) {
        list.push({
          id: `compare:${parsedRepo}`,
          group: "REPOSITORY",
          label: `Compare with ${parsedRepo}`,
          hint: "Add to side-by-side",
          icon: <Plus size={15} />,
          onSelect: () => {
            onCompareRepo(parsedRepo);
            onSelectSection("Compare");
            onClose();
          },
        });
      }
    }

    for (const repo of history) {
      if (q && !repo.toLowerCase().includes(q)) continue;
      list.push({
        id: `recent:${repo}`,
        group: "RECENT",
        label: repo,
        hint: "Recent search",
        icon: <History size={15} />,
        onSelect: () => {
          onAnalyzeRepo(repo);
          onClose();
        },
      });
    }

    for (const repo of popularRepos) {
      if (history.some((item) => item.toLowerCase() === repo.toLowerCase())) continue;
      if (q && !repo.toLowerCase().includes(q)) continue;
      list.push({
        id: `popular:${repo}`,
        group: "POPULAR",
        label: repo,
        hint: "Analyze repository",
        icon: <Github size={15} />,
        onSelect: () => {
          onAnalyzeRepo(repo);
          onClose();
        },
      });
    }

    for (const entry of sectionEntries) {
      if (q && !entry.name.toLowerCase().includes(q) && !"jump navigate section".includes(q)) {
        continue;
      }
      list.push({
        id: `section:${entry.name}`,
        group: "SECTIONS",
        label: `Go to ${entry.name}`,
        hint: "Section",
        icon: entry.icon,
        onSelect: () => {
          onSelectSection(entry.name);
          onClose();
        },
      });
    }

    const actions: CommandItem[] = [
      {
        id: "action:theme",
        group: "ACTIONS",
        label: dark ? "Switch to light theme" : "Switch to dark theme",
        hint: "Appearance",
        icon: dark ? <Sun size={15} /> : <Moon size={15} />,
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: "action:copy-link",
        group: "ACTIONS",
        label: "Copy shareable report link",
        hint: "Clipboard",
        icon: <Copy size={15} />,
        onSelect: () => {
          onCopyReportLink();
          onClose();
        },
      },
      {
        id: "action:token",
        group: "ACTIONS",
        label: "Configure session GitHub token",
        hint: "Rate limit",
        icon: <KeyRound size={15} />,
        onSelect: () => {
          onOpenTokenModal();
          onClose();
        },
      },
      {
        id: "action:period-12",
        group: "ACTIONS",
        label: "Set commit window to 12 weeks",
        hint: "12W",
        icon: <Clock3 size={15} />,
        onSelect: () => {
          onChangePeriod(12);
          onClose();
        },
      },
      {
        id: "action:period-26",
        group: "ACTIONS",
        label: "Set commit window to 26 weeks",
        hint: "26W",
        icon: <Clock3 size={15} />,
        onSelect: () => {
          onChangePeriod(26);
          onClose();
        },
      },
      {
        id: "action:period-52",
        group: "ACTIONS",
        label: "Set commit window to 1 year",
        hint: "1Y",
        icon: <Clock3 size={15} />,
        onSelect: () => {
          onChangePeriod(52);
          onClose();
        },
      },
    ];

    for (const action of actions) {
      if (q && !action.label.toLowerCase().includes(q) && !(action.hint ?? "").toLowerCase().includes(q)) {
        continue;
      }
      list.push(action);
    }

    return list;
  }, [
    query,
    parsedRepo,
    history,
    dark,
    canCompareMore,
    comparedNames,
    onAnalyzeRepo,
    onCompareRepo,
    onSelectSection,
    onToggleTheme,
    onCopyReportLink,
    onChangePeriod,
    onOpenTokenModal,
    onClose,
  ]);

  const boundedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;

  const grouped = items.reduce<Record<string, { item: CommandItem; index: number }[]>>(
    (acc, item, index) => {
      if (!acc[item.group]) acc[item.group] = [];
      acc[item.group].push({ item, index });
      return acc;
    },
    {},
  );

  return (
    <div
      className="cmd-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="cmd-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
          } else if (event.key === "Enter" && items[boundedIndex]) {
            event.preventDefault();
            items[boundedIndex].onSelect();
          }
        }}
      >
        <div className="cmd-input-row">
          <Search size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            placeholder="Type owner/repo, GitHub URL, section, or action…"
            aria-label="Search commands and repositories"
          />
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close command palette">
            <X size={15} />
          </button>
        </div>

        <div className="cmd-list" role="listbox">
          {items.length === 0 ? (
            <div className="cmd-empty">
              No matching commands. Enter <code>owner/repository</code> to analyze any public repo.
            </div>
          ) : (
            Object.entries(grouped).map(([group, entries]) => (
              <div className="cmd-group" key={group}>
                <div className="cmd-group-label">{group}</div>
                {entries.map(({ item, index }) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={index === boundedIndex}
                    className={`cmd-item ${index === boundedIndex ? "active" : ""}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={item.onSelect}
                  >
                    <span className="cmd-item-icon">{item.icon}</span>
                    <span className="cmd-item-label">{item.label}</span>
                    {item.hint && <span className="cmd-item-hint">{item.hint}</span>}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="cmd-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>↵</kbd> select
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}
