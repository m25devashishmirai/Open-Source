import { deleteMemoryCacheKey, getOrSet } from "@/lib/cache/memory";
import { analyzeRepository, assertPublicRepository } from "@/lib/github/analyze";
import { getRequestTokenScope, githubRequest, hasRequestGitHubToken } from "@/lib/github/client";
import type { RepositoryAnalysis, RepositoryMetadata } from "@/types";

function configuredTtl(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

const analysisTtl = configuredTtl(process.env.ANALYTICS_CACHE_TTL, 1800);
const metadataTtl = configuredTtl(process.env.REPOSITORY_CACHE_TTL, 3600);
const partialTtl = 90;
const pendingStatsTtl = 45;

function resolveAnalysisTtl(analysis: Omit<RepositoryAnalysis, "cache">): number {
  if (analysis.activity.coverage === "pending") return pendingStatsTtl;
  const hasFailureOrRateLimit = [
    analysis.activity.coverage,
    analysis.issues.coverage,
    analysis.pulls.coverage,
    analysis.contributors.coverage,
    analysis.releases.coverage,
  ].some((cov) => cov === "unavailable" || cov === "rate_limited" || cov === "failed");
  if (hasFailureOrRateLimit) return partialTtl;
  return analysisTtl;
}

/**
 * Retrieves a public repository analysis using bounded, instance-local in-memory caching.
 * Authenticated requests verify public repository visibility before sharing or caching results.
 */
export async function getAnalysis(
  repository: string,
  options?: { forceRefresh?: boolean },
): Promise<RepositoryAnalysis> {
  const normalized = repository.toLowerCase();
  const hasToken = hasRequestGitHubToken();
  const scope = getRequestTokenScope();

  // When a user supplies a session token, verify public visibility with their token first
  // and isolate their results in a token-scoped cache partition so privileged data never
  // enters the shared public cache or leaks across users.
  let verifiedMetadata: RepositoryMetadata | undefined;
  if (hasToken) {
    verifiedMetadata = await githubRequest<RepositoryMetadata>(`/repos/${repository}`);
    assertPublicRepository(verifiedMetadata);
  }

  const analysisKey = `analysis:v3:${scope}:${normalized}`;
  const metadataKey = `metadata:v2:${scope}:${normalized}`;
  if (options?.forceRefresh) {
    deleteMemoryCacheKey(analysisKey);
    deleteMemoryCacheKey(metadataKey);
  }

  const cached = await getOrSet<Omit<RepositoryAnalysis, "cache">>(
    analysisKey,
    resolveAnalysisTtl,
    async () => {
      const metadata =
        verifiedMetadata ??
        (
          await getOrSet<RepositoryMetadata>(metadataKey, metadataTtl, async () => {
            const fetched = await githubRequest<RepositoryMetadata>(`/repos/${repository}`);
            assertPublicRepository(fetched);
            return fetched;
          })
        ).value;

      assertPublicRepository(metadata);
      return analyzeRepository(metadata.full_name || repository, metadata);
    },
  );

  return {
    ...cached.value,
    cache: {
      source: cached.hit ? "memory" : "fresh",
      expiresAt: new Date(cached.expiresAt).toISOString(),
    },
  };
}

export const cacheTtl = {
  analysis: analysisTtl,
  metadata: metadataTtl,
  partial: partialTtl,
  pending: pendingStatsTtl,
};
