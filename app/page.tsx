import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";
import { createReportUrl, parseReportSearch } from "@/lib/validation/report";

type SearchParams = Record<string, string | string[] | undefined>;

function toQueryString(searchParams: SearchParams): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") params.set(key, value);
    else if (Array.isArray(value) && value.length > 0) params.set(key, value.join(","));
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const resolved = await searchParams;
  const report = parseReportSearch(toQueryString(resolved));
  const reportPath = createReportUrl(report.repository, report.comparisons, report.period);
  const ogQuery = reportPath.startsWith("/?") ? reportPath.slice(1) : "";
  const ogImageUrl = `/api/og${ogQuery}`;

  const title = report.comparisons.length
    ? `${report.repository} vs ${report.comparisons.join(" vs ")} — Pulse`
    : report.specified
      ? `${report.repository} — Pulse Open-Source Health`
      : "Pulse — Open-source project health";
  const description = report.comparisons.length
    ? `Compare ${report.repository} with ${report.comparisons.join(", ")} across commit activity, issue responsiveness, bus factor, and releases.`
    : `Explore repository health, visualize software architecture, and uncover meaningful insights with AI-powered analysis.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      url: reportPath,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${report.repository} Pulse health report`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default function Home() {
  return <LandingPage />;
}
