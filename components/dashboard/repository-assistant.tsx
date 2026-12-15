"use client";

import { PulseAssistantPanel } from "@/components/assistant/pulse-assistant-panel";
import { usePulse } from "@/components/shared/pulse-provider";
import type { HealthScore, RepositoryAnalysis } from "@/types";

export function RepositoryAssistant({
  analysis,
  health,
}: {
  analysis: RepositoryAnalysis | null;
  health: HealthScore | null;
}) {
  const {
    loading,
    assistantMessages,
    assistantDraft,
    setAssistantDraft,
    assistantBusy,
    assistantStatus,
    assistantWaveState,
    attachedIssue,
    clearAttachedIssue,
    submitAssistantQuestion,
    stopAssistantGeneration,
    regenerateAssistantLast,
    clearAssistantConversation,
  } = usePulse();

  return (
    <PulseAssistantPanel
      mode="page"
      open
      analysis={analysis}
      health={health}
      loadingRepo={loading}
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
  );
}
