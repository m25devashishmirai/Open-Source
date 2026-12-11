import type { HealthScore, RepositoryAnalysis } from "@/types";

const weights = {
  activity: 0.2,
  responsiveness: 0.2,
  resolution: 0.15,
  contributors: 0.15,
  releases: 0.15,
  engagement: 0.15,
};

function bounded(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function scoreDays(days: number | null, good: number, poor: number): number | null {
  if (days === null || !Number.isFinite(days)) return null;
  return bounded(((poor - days) / (poor - good)) * 100);
}

export function calculateHealth(analysis: RepositoryAnalysis): HealthScore {
  const weekly = analysis.activity.weekly.slice(-12).map((week) => week.total);
  const activityScore = weekly.length
    ? bounded((Math.min(weekly.reduce((sum, total) => sum + total, 0), 120) / 120) * 100)
    : null;
  const response = scoreDays(
    analysis.issues.medianFirstResponseHours === null
      ? null
      : analysis.issues.medianFirstResponseHours / 24,
    0.25,
    14,
  );
  const resolution = scoreDays(analysis.issues.medianClosingDays, 1, 60);
  const contributors =
    analysis.contributors.top.length > 0
      ? bounded((Math.min(analysis.contributors.totalSampled, 25) / 25) * 75 +
          (new Set(analysis.contributors.top.map((person) => person.login)).size >= 5 ? 25 : 0))
      : null;
  const releaseDates = analysis.releases.items
    .filter((release) => !release.draft && !release.prerelease && release.published_at)
    .map((release) => new Date(release.published_at as string).getTime())
    .sort((a, b) => b - a);
  const releaseGap =
    releaseDates.length > 0
      ? (Date.now() - releaseDates[0]) / 86_400_000
      : null;
  const releaseScore = scoreDays(releaseGap, 30, 365);
  const stars = analysis.repository.stargazers_count;
  const engagement =
    stars + analysis.repository.forks_count > 0
      ? bounded(Math.log10(stars + analysis.repository.forks_count + 1) * 18)
      : 0;

  const metrics = [
    { key: "activity", label: "Commit activity", weight: weights.activity, score: activityScore, explanation: activityScore === null ? "Commit activity data is unavailable." : `${weekly.reduce((sum, total) => sum + total, 0)} commits across the last ${weekly.length} available weeks.` },
    { key: "responsiveness", label: "Issue responsiveness", weight: weights.responsiveness, score: response, explanation: response === null ? "No usable first-response sample is available." : `Median first response: ${analysis.issues.medianFirstResponseHours!.toFixed(1)} hours, from sampled issues.` },
    { key: "resolution", label: "Issue resolution", weight: weights.resolution, score: resolution, explanation: resolution === null ? "No usable issue closing-time sample is available." : `Median issue closing time: ${analysis.issues.medianClosingDays!.toFixed(1)} days, from sampled issues.` },
    { key: "contributors", label: "Contributor activity", weight: weights.contributors, score: contributors, explanation: contributors === null ? "Contributor statistics are unavailable." : `${analysis.contributors.totalSampled} contributors in the API's top-contributors sample.` },
    { key: "releases", label: "Release consistency", weight: weights.releases, score: releaseScore, explanation: releaseGap === null ? "No published stable release date is available." : `Most recent stable release was ${Math.floor(releaseGap)} days ago.` },
    { key: "engagement", label: "Community engagement", weight: weights.engagement, score: engagement, explanation: `Based on ${analysis.repository.stargazers_count.toLocaleString()} stars and ${analysis.repository.forks_count.toLocaleString()} forks.` },
  ];
  const available = metrics.filter((metric) => metric.score !== null);
  const totalWeight = available.reduce((sum, metric) => sum + metric.weight, 0);
  const score =
    totalWeight > 0
      ? Math.round(available.reduce((sum, metric) => sum + metric.score! * metric.weight, 0) / totalWeight)
      : null;
  const confidence = Math.round(totalWeight * 100);
  return { score, confidence, metrics };
}
