import { getOrSet } from "@/lib/cache/memory";
import { connectDatabase } from "@/lib/database/connection";
import { analyzeRepository } from "@/lib/github/analyze";
import { githubRequest } from "@/lib/github/client";
import { AnalyticsCacheModel, RepositoryModel, RepositorySnapshotModel, SearchHistoryModel } from "@/models";
import type { RepositoryAnalysis } from "@/types";

function configuredTtl(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

const analysisTtl = configuredTtl(process.env.ANALYTICS_CACHE_TTL, 1800);
const metadataTtl = configuredTtl(process.env.REPOSITORY_CACHE_TTL, 3600);

export async function getAnalysis(repository: string): Promise<RepositoryAnalysis> {
  const cached = await getOrSet(`analysis:${repository}`, analysisTtl, async () => {
    let databaseEnabled = false;
    let source: "fresh" | "mongo" = "fresh";
    try {
      databaseEnabled = Boolean(await connectDatabase());
      if (databaseEnabled) {
        const stored = await AnalyticsCacheModel.findOne({
          key: `analysis:${repository}`,
          expiresAt: { $gt: new Date() },
        }).lean().exec() as { value?: unknown } | null;
        if (stored?.value) {
          source = "mongo";
          return { analysis: stored.value as Omit<RepositoryAnalysis, "cache">, source };
        }
      }
    } catch (error) {
      console.error("MongoDB cache read failed; using GitHub API.", error instanceof Error ? error.name : "unknown");
    }

    const metadataResult = await getOrSet(
      `metadata:${repository}`,
      metadataTtl,
      () => githubRequest<RepositoryAnalysis["repository"]>(`/repos/${repository}`),
    );
    const analysis = await analyzeRepository(repository, metadataResult.value);
    if (databaseEnabled) {
      try {
        await Promise.all([
          RepositoryModel.findOneAndUpdate(
            { githubId: analysis.repository.id },
            { githubId: analysis.repository.id, fullName: analysis.repository.full_name, metadata: analysis.repository, updatedFromGithubAt: new Date() },
            { upsert: true, new: true, setDefaultsOnInsert: true },
          ),
          AnalyticsCacheModel.findOneAndUpdate(
            { key: `analysis:${repository}` },
            { key: `analysis:${repository}`, value: analysis, expiresAt: new Date(Date.now() + analysisTtl * 1000) },
            { upsert: true },
          ),
          RepositorySnapshotModel.create({
            repositoryId: analysis.repository.id,
            capturedAt: new Date(),
            analysis,
            configurationVersion: "1",
          }),
          SearchHistoryModel.create({ repository }),
        ]);
      } catch (error) {
        console.error("MongoDB cache write failed; analysis remains available.", error instanceof Error ? error.name : "unknown");
      }
    }
    return { analysis, source };
  });
  return {
    ...cached.value.analysis,
    cache: {
      source: cached.hit ? "memory" : cached.value.source,
      expiresAt: new Date(cached.expiresAt).toISOString(),
    },
  };
}

export const cacheTtl = { analysis: analysisTtl, metadata: metadataTtl };
