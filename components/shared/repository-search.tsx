"use client";

import { History, Search } from "lucide-react";
import { forwardRef, useState } from "react";

interface RepositorySearchProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  submitLabel?: string;
  loading?: boolean;
  intent?: boolean;
  className?: string;
  recentRepos?: string[];
  onSelectRecent?: (repo: string) => void;
}

export const RepositorySearch = forwardRef<HTMLFormElement, RepositorySearchProps>(
  function RepositorySearch(
    {
      id,
      value,
      onChange,
      onSubmit,
      placeholder = "Paste a GitHub repository URL or owner/repository",
      submitLabel = "Analyze",
      loading = false,
      intent = false,
      className = "",
      recentRepos = [],
      onSelectRecent,
    },
    ref,
  ) {
    const [focused, setFocused] = useState(false);

    const filteredRecent = recentRepos
      .filter((repo) => {
        const q = value.trim().toLowerCase();
        return !q || repo.toLowerCase().includes(q) || q === repo.toLowerCase();
      })
      .slice(0, 6);

    const showDropdown = focused && filteredRecent.length > 0 && Boolean(onSelectRecent);

    return (
      <div className="pulse-search-container">
        <form
          ref={ref}
          id={id}
          className={`pulse-search ${className}`.trim()}
          data-intent={intent ? "true" : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            setFocused(false);
            onSubmit();
          }}
        >
          <Search size={17} aria-hidden="true" />
          <input
            value={value}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setFocused(false);
            }}
            onChange={(event) => onChange(event.target.value)}
            aria-label="GitHub repository"
            placeholder={placeholder}
            spellCheck={false}
            autoComplete="off"
          />
          <button type="submit" className="pulse-search-submit" disabled={loading}>
            {loading ? <span className="spinner" /> : submitLabel}
          </button>
        </form>

        {showDropdown && (
          <div className="pulse-search-dropdown" role="listbox" aria-label="Recent repositories">
            <div className="pulse-search-dropdown-head">Recent repositories</div>
            {filteredRecent.map((repo) => (
              <button
                key={repo}
                type="button"
                role="option"
                aria-selected={false}
                className="pulse-search-dropdown-item"
                onMouseDown={(event) => {
                  event.preventDefault();
                  setFocused(false);
                  onSelectRecent?.(repo);
                }}
              >
                <History size={13} />
                <span>{repo}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  },
);
