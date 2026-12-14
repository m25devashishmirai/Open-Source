"use client";

import { Search } from "lucide-react";
import { forwardRef } from "react";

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
    },
    ref,
  ) {
    return (
      <form
        ref={ref}
        id={id}
        className={`pulse-search ${className}`.trim()}
        data-intent={intent ? "true" : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Search size={17} aria-hidden="true" />
        <input
          value={value}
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
    );
  },
);
