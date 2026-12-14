"use client";

import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  GitBranch,
  GitPullRequest,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Square,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AssistantMarkdown } from "@/components/assistant/assistant-markdown";
import { AssistantWave, type AssistantWaveState } from "@/components/assistant/assistant-wave";
import { generateDiagnostics } from "@/lib/scoring/diagnostics";
import { computeAdoptionVerdict } from "@/lib/scoring/verdict";
import type { HealthScore, RepositoryAnalysis } from "@/types";
import { formatDuration } from "./formatters";

type ModelSession = {
  prompt: (text: string, options: { signal: AbortSignal }) => Promise<string>;
  destroy: () => void;
};
type LocalModel = {
  availability: () => Promise<string>;
  create: (options: { signal: AbortSignal }) => Promise<ModelSession>;
};

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  error?: boolean;
}

function answerFromReport(
  question: string,
  analysis: RepositoryAnalysis,
  health: HealthScore,
): string {
  const q = question.toLowerCase();
  const { issues, pulls, contributors, releases, activity } = analysis;

  if (q.includes("health") || q.includes("score") || q.includes("affect") || q.includes("coverage")) {
    const available = health.metrics.filter((m) => m.score !== null);
    const missing = health.metrics.filter((m) => m.score === null).map((m) => m.label);
    const breakdown = available.map((m) => `- **${m.label}**: ${m.score}/100`).join("\n");
    const verdict = computeAdoptionVerdict(analysis, health);
    return [
      health.score === null
        ? `Not enough signals are available to compute a health score for **${analysis.repository.full_name}**.`
        : `**${analysis.repository.full_name}** has a health score of **${health.score}/100** (${health.coverage}% metric coverage, ${available.length} of 6 signals).`,
      breakdown,
      missing.length ? `Unavailable in this sample: ${missing.join(", ")}.` : "",
      verdict.summary,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  if (q.includes("issue") || q.includes("answer") || q.includes("response") || q.includes("reply") || q.includes("triage")) {
    if (issues.coverage === "unavailable" || issues.medianFirstResponseHours == null) {
      return `Issue response timing is unavailable for **${analysis.repository.full_name}** in the current sample (${issues.sampled} sampled issues, ${issues.responses} observed replies).`;
    }
    return `Median first human response is **${formatDuration(issues.medianFirstResponseHours)}** across **${issues.responses}** observed replies (average ${formatDuration(issues.averageFirstResponseHours)}). In the ${issues.sampled} sampled issues, ${issues.open} are open and ${issues.closed} are closed.`;
  }

  if (q.includes("pr") || q.includes("pull") || q.includes("merge")) {
    if (pulls.coverage === "unavailable" || pulls.medianMergeHours == null) {
      return `Pull request merge timing is unavailable in the current sample (${pulls.sampled} PRs sampled, ${pulls.merged} merged).`;
    }
    return `Sampled pull requests merge in a median of **${formatDuration(pulls.medianMergeHours)}** with a **${pulls.mergeRatePct ?? "—"}%** merge rate (${pulls.merged} merged of ${pulls.closed} closed PRs).`;
  }

  if (q.includes("bus") || q.includes("maintain") || q.includes("contributor") || q.includes("who") || q.includes("code")) {
    if (contributors.coverage === "unavailable" || contributors.totalSampled === 0) {
      return `Contributor statistics are unavailable for **${analysis.repository.full_name}** right now.`;
    }
    const topNames = contributors.top
      .slice(0, 3)
      .map((c) => `\`${c.login}\` (${c.contributions})`)
      .join(", ");
    const busLine =
      contributors.busFactor50 != null
        ? `**${contributors.busFactor50}** ${contributors.busFactor50 === 1 ? "author accounts" : "authors account"} for at least 50% of top-100 sampled contributions (top author share: ${contributors.topSharePct ?? "—"}%).`
        : "";
    return [`${contributors.totalSampled} contributors were returned in the top-100 sample. Top contributors: ${topNames}.`, busLine]
      .filter(Boolean)
      .join("\n\n");
  }

  if (q.includes("release") || q.includes("version") || q.includes("ship")) {
    return releases.latest
      ? `Latest stable release is **${releases.latest.tag_name}** (${releases.latest.published_at ? new Date(releases.latest.published_at).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" }) : "date unknown"}). ${releases.totalSampled} releases sampled.`
      : `No published stable releases were found in the sampled release list.`;
  }

  if (q.includes("commit") || q.includes("activity")) {
    if (activity.weekly.length === 0) {
      return `Weekly commit statistics are currently unavailable from GitHub for **${analysis.repository.full_name}**.`;
    }
    const commits12w = activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0);
    return `**${commits12w.toLocaleString()}** commits were recorded across the last 12 weeks (${activity.coverage} commit coverage).`;
  }

  const diagnostics = generateDiagnostics(analysis, health);
  const topInsights = diagnostics.map((d) => `- **${d.title}**: ${d.detail}`).join("\n");
  return [
    `**${analysis.repository.full_name}** — Health score **${health.score ?? "—"}/100** (${health.coverage}% coverage).`,
    topInsights,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function FloatingAssistant({
  analysis,
  health,
  loadingRepo = false,
}: {
  analysis: RepositoryAnalysis | null;
  health: HealthScore | null;
  loadingRepo?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [conversationsByRepo, setConversationsByRepo] = useState<Record<string, ChatMessage[]>>({});
  const [busy, setBusy] = useState(false);
  const [statusLabel, setStatusLabel] = useState("");
  const [waveState, setWaveState] = useState<AssistantWaveState>("idle");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nearBottom, setNearBottom] = useState(true);

  const requestRef = useRef<AbortController | null>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);

  const repoKey = analysis?.repository.full_name.toLowerCase() ?? "__none__";
  const messages = useMemo(() => conversationsByRepo[repoKey] ?? [], [conversationsByRepo, repoKey]);
  const inConversation = messages.length > 0;

  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => textareaRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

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

  const closeAssistant = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => launcherRef.current?.focus());
  }, []);

  const appendMessage = useCallback((targetRepo: string, msg: ChatMessage) => {
    setConversationsByRepo((prev) => ({
      ...prev,
      [targetRepo]: [...(prev[targetRepo] ?? []), msg],
    }));
  }, []);

  const submitQuestion = useCallback(
    async (rawQuestion?: string) => {
      const promptText = (rawQuestion ?? draft).trim();
      if (!promptText || !analysis || !health || requestRef.current) return;

      const activeRepoKey = analysis.repository.full_name.toLowerCase();
      if (!rawQuestion) setDraft("");
      appendMessage(activeRepoKey, {
        id: `u-${Date.now()}`,
        role: "user",
        text: promptText,
      });
      setNearBottom(true);

      const model = (globalThis as typeof globalThis & { LanguageModel?: LocalModel }).LanguageModel;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 30_000);
      requestRef.current = controller;
      setBusy(true);
      setWaveState("thinking");
      setStatusLabel("Preparing response...");
      let session: ModelSession | undefined;

      try {
        const availability = await model?.availability();
        if (!model || availability === "unavailable" || !availability) {
          setWaveState("responding");
          setStatusLabel("Reviewing repository data...");
          const fallback = answerFromReport(promptText, analysis, health);
          appendMessage(activeRepoKey, {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: fallback,
          });
          setWaveState("idle");
          setStatusLabel("");
          return;
        }
        if (controller.signal.aborted) return;
        setStatusLabel("Generating response...");
        session = await model.create({ signal: controller.signal });
        const report = {
          repository: analysis.repository.full_name,
          analyzedAt: analysis.analyzedAt,
          health,
          commitCoverage: analysis.activity.coverage,
          sampledIssues: analysis.issues.sampled,
          medianFirstResponseHours: analysis.issues.medianFirstResponseHours,
          sampledPullRequests: analysis.pulls.sampled,
          medianPullRequestMergeHours: analysis.pulls.medianMergeHours ?? null,
          sampledContributors: analysis.contributors.totalSampled,
          busFactor50: analysis.contributors.busFactor50 ?? null,
          latestRelease: analysis.releases.latest?.tag_name ?? null,
        };
        const response = await session.prompt(
          `Answer concisely in markdown using only the supplied Pulse report. Explain sampling limits and say when data is missing.\nReport: ${JSON.stringify(report)}\nQuestion: ${JSON.stringify(promptText)}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setWaveState("responding");
          appendMessage(activeRepoKey, {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: response,
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setWaveState("error");
          appendMessage(activeRepoKey, {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: answerFromReport(promptText, analysis, health),
          });
        }
      } finally {
        session?.destroy();
        window.clearTimeout(timeout);
        requestRef.current = null;
        setBusy(false);
        setStatusLabel("");
        window.setTimeout(() => setWaveState("idle"), 400);
      }
    },
    [analysis, appendMessage, draft, health],
  );

  const stopGeneration = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setBusy(false);
    setStatusLabel("");
    setWaveState("idle");
  };

  const regenerateLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) void submitQuestion(lastUser.text);
  };

  const suggestions = [
    { icon: <Activity size={16} />, text: "What affects the health score?" },
    { icon: <Clock size={16} />, text: "How quickly are issues answered?" },
    { icon: <GitPullRequest size={16} />, text: "How long do pull requests take?" },
    { icon: <Users size={16} />, text: "Who maintains most of the code?" },
  ];

  const contextState = loadingRepo
    ? { kind: "loading", label: "Loading report" }
    : !analysis || !health
      ? { kind: "none", label: "No report attached" }
      : health.coverage < 50
        ? { kind: "partial", label: "Partial report" }
        : { kind: "ready", label: "Report attached" };

  return (
    <>
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          className="ai-launcher-orb"
          onClick={() => setOpen(true)}
          aria-label="Ask Pulse AI"
          title="Ask Pulse AI"
        >
          <Sparkles size={21} />
        </button>
      )}

      {open && (
        <section
          className={`ai-panel ${expanded ? "expanded" : ""}`}
          role="dialog"
          aria-modal="false"
          aria-label="Pulse AI Assistant"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeAssistant();
            }
          }}
        >
          {/* Sticky Header */}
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
              <button
                type="button"
                className="ai-icon-btn"
                onClick={() => setExpanded((prev) => !prev)}
                aria-label={expanded ? "Minimize assistant" : "Expand assistant"}
                title={expanded ? "Minimize" : "Expand"}
              >
                {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
              <button
                type="button"
                className="ai-icon-btn"
                onClick={closeAssistant}
                aria-label="Close assistant"
                title="Close"
              >
                <X size={17} />
              </button>
            </div>
          </header>

          {/* Body: Welcome OR Conversation */}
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

              {analysis && (
                <div className="ai-suggestions" role="list">
                  {suggestions.map((item) => (
                    <button
                      key={item.text}
                      type="button"
                      className="ai-suggestion-row"
                      onClick={() => void submitQuestion(item.text)}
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
                    {msg.role === "assistant" ? (
                      <AssistantMarkdown content={msg.text} />
                    ) : (
                      <p>{msg.text}</p>
                    )}
                    {msg.role === "assistant" && (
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
                        {idx === messages.length - 1 && !busy && (
                          <button type="button" onClick={regenerateLast} title="Regenerate response">
                            <RotateCcw size={12} />
                            Regenerate
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {busy && (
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

          {/* Multiline Composer */}
          <form
            className="ai-composer"
            onSubmit={(event) => {
              event.preventDefault();
              void submitQuestion();
            }}
          >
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
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !isComposingRef.current) {
                  event.preventDefault();
                  void submitQuestion();
                }
              }}
              placeholder="Ask a question..."
              aria-label="Ask Pulse AI a question"
              disabled={!analysis}
              maxLength={800}
            />
            <div className="ai-composer-bar">
              <span className={`ai-context-pill ${contextState.kind}`}>
                <i aria-hidden="true" />
                {contextState.label}
              </span>
              {busy ? (
                <button
                  type="button"
                  className="ai-send-btn"
                  onClick={stopGeneration}
                  aria-label="Stop response"
                  title="Stop"
                >
                  <Square size={14} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="ai-send-btn"
                  disabled={!analysis || !draft.trim()}
                  aria-label="Send message"
                  title="Send"
                >
                  <ArrowUp size={17} strokeWidth={2.3} />
                </button>
              )}
            </div>
          </form>
        </section>
      )}
    </>
  );
}
