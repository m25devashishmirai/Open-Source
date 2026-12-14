import type { AssistantIntent } from "./intent-classifier";

export function buildInstantConversationalResponse(
  intent: Extract<AssistantIntent, "greeting" | "farewell" | "gratitude" | "help" | "unsupported">,
  repositoryName?: string | null,
): string {
  switch (intent) {
    case "greeting":
      return repositoryName
        ? `Hey! 👋 What would you like to know about **${repositoryName}**?`
        : "Hey! 👋 I can help you explore GitHub repositories. Which project would you like to analyze?";
    case "farewell":
      return "See you later! Feel free to open Pulse AI anytime you want to inspect a repository.";
    case "gratitude":
      return "You're welcome! Let me know if you'd like to explore anything else.";
    case "help":
      return repositoryName
        ? `I can answer questions about **${repositoryName}** using the active Pulse report — including health score breakdown, commit pace, issue responsiveness, PR merge times, contributor bus factor, and release cadence.`
        : "I answer questions grounded in Pulse repository reports — health score breakdown, commit activity, issue responsiveness, PR merge times, contributor concentration, and releases. Select a repository to get started.";
    case "unsupported":
      return repositoryName
        ? `I can only answer questions about **${repositoryName}** using its Pulse repository report (metrics, contributors, issues, PRs, and releases).`
        : "I can only help with GitHub repository health and analytics in Pulse.";
  }
}
