import { connectDatabase } from "@/lib/database/connection";
import { RepositoryModel, RepositorySnapshotModel } from "@/models";
import type { HistoricalResponsivenessPoint } from "@/types";

const HISTORY_LIMIT = 24;

export async function getResponsivenessHistory(repository: string): Promise<{
  items: HistoricalResponsivenessPoint[];
  persistent: boolean;
}> {
  if (!process.env.MONGODB_URI) return { items: [], persistent: false };
  try {
    if (!(await connectDatabase())) return { items: [], persistent: false };
    const escaped = repository.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const storedRepository = await RepositoryModel.findOne({
      fullName: new RegExp(`^${escaped}$`, "i"),
    }).lean().exec() as { githubId?: number } | null;
    if (storedRepository?.githubId === undefined) return { items: [], persistent: true };

    const snapshots = await RepositorySnapshotModel.find({
      repositoryId: storedRepository.githubId,
    })
      .sort({ capturedAt: -1 })
      .limit(HISTORY_LIMIT)
      .lean()
      .exec() as Array<{
      capturedAt: Date | string;
      configurationVersion?: string;
      analysis?: {
        issues?: {
          medianFirstResponseHours?: number | null;
          responses?: number;
          responseSamplingMethod?: string;
        };
      };
    }>;
    const items = snapshots.map((snapshot) => {
      const issues = snapshot.analysis?.issues;
      const methodology =
        issues?.responseSamplingMethod === "issue-specific-v1" ||
        snapshot.configurationVersion === "2"
          ? "issue-specific-v1"
          : snapshot.configurationVersion === "1"
            ? "legacy-repository-comments"
            : "unknown";
      return {
        capturedAt: new Date(snapshot.capturedAt).toISOString(),
        medianFirstResponseHours:
          typeof issues?.medianFirstResponseHours === "number" &&
          Number.isFinite(issues.medianFirstResponseHours)
            ? issues.medianFirstResponseHours
            : null,
        observedReplies:
          typeof issues?.responses === "number" ? issues.responses : null,
        methodology,
      } satisfies HistoricalResponsivenessPoint;
    });
    return { items: items.reverse(), persistent: true };
  } catch (error) {
    console.error(
      "MongoDB responsiveness history read failed.",
      error instanceof Error ? error.name : "unknown",
    );
    return { items: [], persistent: false };
  }
}
