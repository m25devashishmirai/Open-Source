"use client";

import { Activity, ArrowUpRight, Network, Sparkles } from "lucide-react";

interface FeatureShowcaseProps {
  onNavigate: (route: string) => void;
}

const features = [
  {
    index: "01",
    title: "Health, decoded.",
    description:
      "Weighted signals for commit pace, issue responsiveness, bus factor, PR merge speed, and release cadence — with transparent metric coverage.",
    cta: "Dashboard",
    route: "/dashboard",
    icon: <Activity size={38} strokeWidth={1.6} />,
  },
  {
    index: "02",
    title: "Beyond folders.",
    description:
      "Navigate codebases as interactive layer flowcharts, file-to-file import graphs, and 3D spatial structures.",
    cta: "Explore",
    route: "/dashboard/architecture",
    icon: <Network size={38} strokeWidth={1.6} />,
  },
  {
    index: "03",
    title: "Meet Pulse AI.",
    description:
      "Turn complex repository analytics into clear, report-grounded explanations across every workspace view.",
    cta: "Try assistant",
    route: "/dashboard/ai",
    icon: <Sparkles size={38} strokeWidth={1.6} />,
  },
];

export function FeatureShowcase({ onNavigate }: FeatureShowcaseProps) {
  return (
    <section className="landing-section landing-secondary" id="features">
      <div className="landing-section-head">
        <span className="landing-section-kicker">01 — The intelligence layer</span>
        <h2>Less noise. More signal.</h2>
      </div>
      <div className="landing-feature-grid-3">
        {features.map((item) => (
          <article className="landing-feature-card" key={item.index}>
            <div className="landing-feature-top">
              <div className="landing-feature-visual" aria-hidden="true">
                {item.icon}
              </div>
              <span className="landing-feature-idx">{item.index}</span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </div>
            <button
              type="button"
              className="landing-feature-cta"
              onClick={() => onNavigate(item.route)}
            >
              {item.cta}
              <ArrowUpRight size={15} />
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
