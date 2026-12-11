"use client";

import { KeyRound, ShieldCheck, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getSessionGitHubToken, setSessionGitHubToken } from "./formatters";

interface TokenModalProps {
  onClose: () => void;
  onTokenChange: (hasToken: boolean) => void;
}

export function TokenModal({ onClose, onTokenChange }: TokenModalProps) {
  const [token, setToken] = useState(() => getSessionGitHubToken());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, []);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const clean = token.trim();
    setSessionGitHubToken(clean);
    onTokenChange(Boolean(clean));
    onClose();
  }

  function handleClear() {
    setToken("");
    setSessionGitHubToken("");
    onTokenChange(false);
    onClose();
  }

  return (
    <div
      className="cmd-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="cmd-dialog token-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Session GitHub token"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <div className="token-modal-header">
          <div className="token-modal-title">
            <KeyRound size={16} />
            <strong>Session GitHub token</strong>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close token dialog"
          >
            <X size={15} />
          </button>
        </div>

        <form className="token-modal-body" onSubmit={handleSave}>
          <p>
            Paste a personal GitHub token (no scopes required for public repos) to raise your API
            quota from 60 to 5,000 requests/hour.
          </p>
          <input
            ref={inputRef}
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="ghp_... or github_pat_..."
            aria-label="GitHub personal access token"
            autoComplete="off"
            spellCheck={false}
          />
          <div className="token-security-note">
            <ShieldCheck size={14} />
            <span>
              Stored only in this tab&apos;s <code>sessionStorage</code> and sent via{" "}
              <code>x-github-token</code>. Cleared when you close the tab.
            </span>
          </div>
          <div className="token-modal-actions">
            <button type="button" className="token-clear-button" onClick={handleClear}>
              <Trash2 size={13} />
              Clear token
            </button>
            <button type="submit" className="token-save-button">
              Save for session
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
