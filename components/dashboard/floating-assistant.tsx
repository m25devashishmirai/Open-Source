"use client";

import { Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";
import { usePulse } from "@/components/shared/pulse-provider";
import type { HealthScore, RepositoryAnalysis } from "@/types";

const PulseAssistantPanel = dynamic(
  () => import("@/components/assistant/pulse-assistant-panel").then((m) => m.PulseAssistantPanel),
  { ssr: false },
);

export function FloatingAssistant({
  analysis,
  health,
  loadingRepo = false,
}: {
  analysis: RepositoryAnalysis | null;
  health: HealthScore | null;
  loadingRepo?: boolean;
}) {
  const {
    assistantMessages,
    assistantDraft,
    setAssistantDraft,
    assistantBusy,
    assistantStatus,
    assistantWaveState,
    floatingAssistantOpen: open,
    setFloatingAssistantOpen: setOpen,
    attachedIssue,
    clearAttachedIssue,
    submitAssistantQuestion,
    stopAssistantGeneration,
    regenerateAssistantLast,
    clearAssistantConversation,
  } = usePulse();
  const [expanded, setExpanded] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);

  const closeAssistant = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => launcherRef.current?.focus());
  }, [setOpen]);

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
        <PulseAssistantPanel
          mode="floating"
          open={open}
          expanded={expanded}
          onToggleExpand={() => setExpanded((prev) => !prev)}
          onClose={closeAssistant}
          analysis={analysis}
          health={health}
          loadingRepo={loadingRepo}
          messages={assistantMessages}
          draft={assistantDraft}
          onChangeDraft={setAssistantDraft}
          busy={assistantBusy}
          statusLabel={assistantStatus}
          waveState={assistantWaveState}
          attachedIssue={attachedIssue}
          onClearAttachedIssue={clearAttachedIssue}
          onSubmit={(q) => void submitAssistantQuestion(q)}
          onStop={stopAssistantGeneration}
          onRegenerate={regenerateAssistantLast}
          onClear={clearAssistantConversation}
        />
      )}
    </>
  );
}
