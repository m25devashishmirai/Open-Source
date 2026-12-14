"use client";

import { ArrowUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PulseLogo } from "@/components/shared/pulse-logo";
import { usePulse } from "@/components/shared/pulse-provider";
import { FeatureShowcase } from "./feature-showcase";
import { HeroSection } from "./hero-section";
import { LandingNavbar } from "./landing-navbar";
import { ProductPreview } from "./product-preview";

export function LandingPage() {
  const router = useRouter();
  const {
    dark,
    toggleTheme,
    openCommandPalette,
    repoInput,
    setRepoInput,
    transitionPhase,
    enterDashboard,
  } = usePulse();

  // Preserve legacy /?repo=... share links by forwarding to /dashboard?...
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.has("repo") || params.has("compare") || params.has("period")) {
      router.replace(`/dashboard${window.location.search}`);
    }
  }, [router]);

  const isLeaving = transitionPhase === "intent" || transitionPhase === "dissolve";

  return (
    <div className="landing-root" data-leaving={isLeaving ? "true" : undefined}>
      <LandingNavbar
        dark={dark}
        onToggleTheme={toggleTheme}
        onOpenSearch={openCommandPalette}
        onOpenDashboard={() => enterDashboard({ route: "/dashboard" })}
      />

      <main>
        <HeroSection
          repoInput={repoInput}
          onChangeRepoInput={setRepoInput}
          intent={transitionPhase === "intent"}
          onAnalyze={(repo, sourceEl) =>
            enterDashboard({ route: "/dashboard", repository: repo, sourceElement: sourceEl })
          }
          onExploreDashboard={() => enterDashboard({ route: "/dashboard" })}
        />

        <FeatureShowcase onNavigate={(route) => enterDashboard({ route })} />

        <ProductPreview onOpenDashboard={(route) => enterDashboard({ route })} />

        <section className="landing-section landing-secondary">
          <div className="landing-cta-box">
            <div>
              <h2>Ready to explore your next repository?</h2>
              <p>Analyze any public GitHub project in seconds — no sign-up required.</p>
            </div>
            <button
              type="button"
              className="landing-open-btn"
              onClick={() => enterDashboard({ route: "/dashboard", repository: repoInput })}
            >
              Analyze Repository
              <ArrowUpRight size={16} />
            </button>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <PulseLogo />
        <span>
          Open-source intelligence powered by the GitHub REST API ·{" "}
          <a
            href="https://github.com/m25devashishmirai/Open-Source"
            target="_blank"
            rel="noreferrer"
            style={{ color: "var(--purple)", textDecoration: "none" }}
          >
            Source on GitHub
          </a>
        </span>
      </footer>
    </div>
  );
}
