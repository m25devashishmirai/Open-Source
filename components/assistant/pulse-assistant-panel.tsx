"use client";

import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  GitBranch,
  GitPullRequest,
  HelpCircle,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AssistantMarkdown } from "@/components/assistant/assistant-markdown";
import { AssistantWave, type AssistantWaveState } from "@/components/assistant/assistant-wave";
import type { ResponseSource } from "@/lib/assistant/assistant-engine";
import type { DecisionVerdict } from "@/lib/assistant/recommendation-engine";
import type { HealthScore, IssueDetail, RepositoryAnalysis } from "@/types";

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  streaming?: boolean;
  error?: boolean;
  verdict?: DecisionVerdict;
  responseSource?: ResponseSource;
  truncated?: boolean;
}

interface PulseAssistantPanelProps {
  mode: "floating" | "page";
  open?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onClose?: () => void;
  analysis: RepositoryAnalysis | null;
  health: HealthScore | null;
  loadingRepo?: boolean;
  messages: AssistantMessage[];
  draft: string;
  onChangeDraft: (value: string) => void;
  busy: boolean;
  statusLabel: string;
  waveState: AssistantWaveState;
  attachedIssue?: IssueDetail | null;
  onClearAttachedIssue?: () => void;
  attachedArchitecture?: { label: string; summary: string; files: string[] } | null;
  onClearAttachedArchitecture?: () => void;
  onSubmit: (question?: string) => void;
  onStop: () => void;
  onRegenerate: () => void;
  onClear: () => void;
}

function VerdictBadge({ verdict }: { verdict: DecisionVerdict }) {
  const meta =
    verdict === "YES"
      ? { cls: "yes", label: "Recommended", Icon: CheckCircle2 }
      : verdict === "NO"
        ? { cls: "no", label: "Not recommended", Icon: XCircle }
        : verdict === "CONDITIONAL"
          ? { cls: "conditional", label: "Conditional", Icon: AlertTriangle }
          : { cls: "insufficient", label: "Insufficient evidence", Icon: HelpCircle };
  const Icon = meta.Icon;
  return (
    <span className={`ai-verdict-pill ${meta.cls}`}>
      <Icon size={13} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

function buildContextAwareSuggestions(
  analysis: RepositoryAnalysis | null,
  health: HealthScore | null,
) {
  if (!analysis || !health) return [];
  const items: { icon: React.ReactNode; text: string }[] = [];

  if (health.score !== null) {
    items.push({ icon: <Activity size={16} />, text: "What affects the health score?" });
  }
  if (analysis.issues.coverage === "sampled" && analysis.issues.medianFirstResponseHours != null) {
    items.push({ icon: <Clock size={16} />, text: "How quickly are issues answered?" });
  }
  if (analysis.pulls.coverage === "sampled" && analysis.pulls.medianMergeHours != null) {
    items.push({ icon: <GitPullRequest size={16} />, text: "How long do pull requests take?" });
  }
  if (analysis.contributors.coverage === "top-100" && analysis.contributors.totalSampled > 0) {
    items.push({ icon: <Users size={16} />, text: "Who maintains most of the code?" });
  }
  if (items.length < 4 && analysis.activity.weekly.length > 0) {
    items.push({ icon: <Activity size={16} />, text: "Is this project actively maintained?" });
  }
  if (items.length < 4) {
    items.push({ icon: <GitPullRequest size={16} />, text: "What data is missing?" });
  }
  return items.slice(0, 4);
}

export function PulseAssistantPanel({
  mode,
  open = true,
  expanded = false,
  onToggleExpand,
  onClose,
  analysis,
  health,
  loadingRepo = false,
  messages,
  draft,
  onChangeDraft,
  busy,
  statusLabel,
  waveState,
  attachedIssue,
  onClearAttachedIssue,
  attachedArchitecture,
  onClearAttachedArchitecture,
  onSubmit,
  onStop,
  onRegenerate,
  onClear,
}: PulseAssistantPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nearBottom, setNearBottom] = useState(true);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);

  const inConversation = messages.length > 0;
  const hasStreamingMessage = messages.some((m) => m.streaming);
  const suggestions = buildContextAwareSuggestions(analysis, health);

  useEffect(() => {
    if (!open || mode !== "floating") return;
    const id = window.requestAnimationFrame(() => textareaRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open, mode]);

  useEffect(() => {
    if (nearBottom && threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, busy, nearBottom]);

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [draft, resizeTextarea]);

  const contextState = loadingRepo
    ? { kind: "loading", label: "Loading report" }
    : !analysis || !health
      ? { kind: "none", label: "No report attached" }
      : health.coverage < 50
        ? { kind: "partial", label: "Partial report" }
        : { kind: "ready", label: "Report attached" };

  return (
    <section
      className={
        mode === "page"
          ? "ai-panel ai-panel-inline"
          : `ai-panel ${expanded ? "expanded" : ""}`
      }
      role={mode === "floating" ? "dialog" : "region"}
      aria-modal={mode === "floating" ? "false" : undefined}
      aria-label="Pulse AI Assistant"
      onKeyDown={(event) => {
        if (mode === "floating" && event.key === "Escape") {
          event.preventDefault();
          onClose?.();
        }
      }}
    >
      <header className="ai-header">
        <div className="ai-header-left">
          <Sparkles size={17} className="ai-header-sparkle" />
          <h2 className="ai-header-title">Pulse AI</h2>
          {analysis && (
            <span className="ai-repo-badge" title={analysis.repository.full_name}>
              <GitBranch size={12} />
              <span>{analysis.repository.full_name}</span>
            </span>
          )}
          {inConversation && <AssistantWave state={waveState} compact active={open} />}
        </div>

        <div className="ai-header-actions">
          {inConversation && !busy && (
            <button
              type="button"
              className="ai-icon-btn"
              onClick={onClear}
              aria-label="New chat"
              title="New chat"
            >
              <Trash2 size={15} />
            </button>
          )}
          {mode === "floating" && onToggleExpand && (
            <button
              type="button"
              className="ai-icon-btn"
              onClick={onToggleExpand}
              aria-label={expanded ? "Minimize assistant" : "Expand assistant"}
              title={expanded ? "Minimize" : "Expand"}
            >
              {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          )}
          {mode === "floating" && onClose && (
            <button
              type="button"
              className="ai-icon-btn"
              onClick={onClose}
              aria-label="Close assistant"
              title="Close"
            >
              <X size={17} />
            </button>
          )}
        </div>
      </header>

      {!inConversation ? (
        <div className="ai-welcome">
          <AssistantWave state={waveState} active={open} />

          <div className="ai-welcome-copy">
            {analysis ? (
              <>
                <h3>
                  Ask about <span>{analysis.repository.full_name}</span>
                </h3>
                <p>Explore the latest repository report.</p>
              </>
            ) : (
              <>
                <h3>How can I help?</h3>
                <p>Select a repository to explore its health and architecture.</p>
              </>
            )}
          </div>

          {analysis && suggestions.length > 0 && (
            <div className="ai-suggestions" role="list">
              {suggestions.map((item) => (
                <button
                  key={item.text}
                  type="button"
                  className="ai-suggestion-row"
                  onClick={() => onSubmit(item.text)}
                >
                  <span className="ai-suggestion-icon">{item.icon}</span>
                  <span className="ai-suggestion-text">{item.text}</span>
                  <ArrowUpRight size={15} className="ai-suggestion-arrow" />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div
          className="ai-thread"
          ref={threadRef}
          onScroll={() => {
            const el = threadRef.current;
            if (!el) return;
            setNearBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
          }}
        >
          {messages.map((msg, idx) => (
            <div key={msg.id} className={`ai-msg ${msg.role}`}>
              {msg.role === "assistant" && (
                <span className="ai-msg-mark" aria-hidden="true">
                  <Sparkles size={14} />
                </span>
              )}
              <div className="ai-msg-content">
                {msg.role === "assistant" && msg.verdict && !msg.streaming && (
                  <div className="ai-verdict-row">
                    <VerdictBadge verdict={msg.verdict} />
                  </div>
                )}
                {msg.role === "assistant" ? (
                  <AssistantMarkdown content={msg.text} />
                ) : (
                  <p>{msg.text}</p>
                )}
                {msg.role === "assistant" && !msg.streaming && (
                  <div className="ai-msg-actions">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(msg.text);
                        setCopiedId(msg.id);
                        window.setTimeout(() => setCopiedId(null), 2000);
                      }}
                      title="Copy response"
                    >
                      {copiedId === msg.id ? <Check size={12} /> : <Copy size={12} />}
                      {copiedId === msg.id ? "Copied" : "Copy"}
                    </button>
                    {(idx === messages.length - 1 || msg.error) && !busy && (
                      <button type="button" onClick={onRegenerate} title="Retry response">
                        <RotateCcw size={12} />
                        {msg.error ? "Retry" : "Regenerate"}
                      </button>
                    )}
                    {msg.truncated && idx === messages.length - 1 && !busy && (
                      <button
                        type="button"
                        onClick={() => onSubmit("Continue the code and explanation from where you stopped.")}
                        title="Continue truncated response"
                      >
                        Continue generation
                      </button>
                    )}
                    {msg.responseSource && msg.responseSource !== "instant" && (
                      <span
                        className={`ai-source-badge ${msg.responseSource === "gemini" ? "gemini" : ""}`}
                        title={
                          msg.responseSource === "gemini"
                            ? "Generated by Google Gemini"
                            : msg.responseSource === "report"
                              ? "Answered directly from the local repository report"
                              : msg.responseSource === "browser-model"
                                ? "Generated by the on-device browser model"
                                : "Generated using deterministic report fallback because Gemini was unavailable"
                        }
                      >
                        {msg.responseSource === "gemini"
                          ? "Gemini"
                          : msg.responseSource === "report"
                            ? "Local report"
                            : msg.responseSource === "browser-model"
                              ? "On-device AI"
                              : "Basic mode"}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {busy && !hasStreamingMessage && (
            <div className="ai-thinking" aria-live="polite">
              <AssistantWave state="thinking" compact active={open} />
              <span>{statusLabel || "Generating response..."}</span>
            </div>
          )}

          {!nearBottom && (
            <button
              type="button"
              className="ai-scroll-bottom"
              onClick={() => {
                if (threadRef.current) {
                  threadRef.current.scrollTop = threadRef.current.scrollHeight;
                }
                setNearBottom(true);
              }}
            >
              <ArrowDown size={13} />
              Latest
            </button>
          )}
        </div>
      )}

      <form
        className="ai-composer"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {attachedArchitecture && (
          <div className="ai-attached-issue-chip" role="status">
            <span className="ai-attached-issue-label" title={attachedArchitecture.summary}>
              Architecture · {attachedArchitecture.label}
            </span>
            {onClearAttachedArchitecture && (
              <button
                type="button"
                className="ai-attached-issue-clear"
                onClick={onClearAttachedArchitecture}
                aria-label={`Remove attached architecture ${attachedArchitecture.label}`}
                title="Remove architecture context"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}
        {attachedIssue && (
          <div className="ai-attached-issue-chip" role="status">
            <Link
              href={`/dashboard/issues?repo=${encodeURIComponent(analysis?.repository.full_name ?? "")}&issue=${attachedIssue.number}`}
              className="ai-attached-issue-label"
              title={`Open #${attachedIssue.number}: ${attachedIssue.title}`}
              onClick={() => {
                if (mode === "floating") onClose?.();
              }}
            >
              #{attachedIssue.number} · Issue attached
            </Link>
            {onClearAttachedIssue && (
              <button
                type="button"
                className="ai-attached-issue-clear"
                onClick={onClearAttachedIssue}
                aria-label={`Remove attached issue #${attachedIssue.number}`}
                title="Remove issue context"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}
        <textarea
          ref={textareaRef}
          rows={1}
          value={draft}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
          }}
          onChange={(event) => onChangeDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !isComposingRef.current) {
              event.preventDefault();
              onSubmit();
            }
          }}
          placeholder="Ask a question..."
          aria-label="Ask Pulse AI a question"
          maxLength={800}
        />
        <div className="ai-composer-bar">
          <span
            className={`ai-context-pill ${contextState.kind}`}
            title="Uses public repository metrics only. GitHub tokens and private data are never sent to AI providers."
          >
            <i aria-hidden="true" />
            {contextState.label}
          </span>
          {busy ? (
            <button
              type="button"
              className="ai-send-btn"
              onClick={onStop}
              aria-label="Stop response"
              title="Stop"
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              className="ai-send-btn"
              disabled={!draft.trim()}
              aria-label="Send message"
              title="Send"
            >
              <ArrowUp size={17} strokeWidth={2.3} />
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
