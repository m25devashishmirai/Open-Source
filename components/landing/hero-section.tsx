"use client";

import { ArrowRight, Diamond, Pause, Play, Waves } from "lucide-react";
import { useRef, useState } from "react";
import { ParticleWave } from "@/components/dashboard/particle-wave";
import { useReducedMotion } from "@/components/dashboard/use-reduced-motion";
import { RepositorySearch } from "@/components/shared/repository-search";
import { parseRepositoryInput } from "@/lib/validation/repository";

const exampleRepos = ["facebook/react", "vercel/next.js", "vitejs/vite", "fastapi/fastapi"];

interface HeroSectionProps {
  repoInput: string;
  onChangeRepoInput: (value: string) => void;
  intent: boolean;
  onAnalyze: (repo: string, sourceEl: HTMLElement | null) => void;
  onExploreDashboard: () => void;
}

export function HeroSection({
  repoInput,
  onChangeRepoInput,
  intent,
  onAnalyze,
  onExploreDashboard,
}: HeroSectionProps) {
  const searchRef = useRef<HTMLFormElement>(null);
  const reducedMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [morphed, setMorphed] = useState(false);
  const [validationError, setValidationError] = useState("");

  function submitSearch(overrideRepo?: string) {
    const candidate = (overrideRepo ?? repoInput).trim() || "facebook/react";
    try {
      const clean = parseRepositoryInput(candidate);
      setValidationError("");
      onAnalyze(clean, searchRef.current);
    } catch {
      setValidationError("Enter a public repository as owner/name or paste its GitHub URL.");
    }
  }

  return (
    <section className="landing-section landing-hero-section">
      <div className="landing-hero-grid">
        <div className="landing-hero-copy">
          <span className="landing-badge">
            <i aria-hidden="true" />
            Pulse Signature Edition 2.0
          </span>
          <h1>
            Understand code.
            <br />
            <span>Beyond the surface.</span>
          </h1>
          <p>
            Explore repository health, visualize software architecture, and uncover meaningful
            insights with AI-powered analysis.
          </p>

          <div className="landing-search-wrap">
            <RepositorySearch
              ref={searchRef}
              value={repoInput}
              onChange={(val) => {
                onChangeRepoInput(val);
                if (validationError) setValidationError("");
              }}
              onSubmit={() => submitSearch()}
              submitLabel="Analyze repository"
              intent={intent}
            />
            {validationError && (
              <p className="inline-error" role="alert" style={{ margin: 0 }}>
                {validationError}
              </p>
            )}
            <div className="landing-examples">
              <span>Try:</span>
              {exampleRepos.map((repo) => (
                <button
                  key={repo}
                  type="button"
                  onClick={() => {
                    onChangeRepoInput(repo);
                    submitSearch(repo);
                  }}
                >
                  {repo}
                </button>
              ))}
            </div>
          </div>

          <div className="landing-hero-actions">
            <button type="button" className="landing-secondary-btn" onClick={onExploreDashboard}>
              Explore dashboard
              <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <div className="landing-sculpture-column">
          <div className="landing-sculpture-stage">
            <ParticleWave paused={paused} morphed={morphed || intent} />
          </div>

          <div className="sculpture-dock-wrap">
            <div className="sculpture-dock" role="toolbar" aria-label="Particle sculpture controls">
              <button
                type="button"
                className="dock-pill"
                data-active={!morphed ? "true" : undefined}
                onClick={() => setMorphed(false)}
                title="Wave geometry"
              >
                <Waves size={13} />
                <span>Wave</span>
              </button>
              <button
                type="button"
                className="dock-pill"
                aria-pressed={morphed}
                data-active={morphed ? "true" : undefined}
                onClick={() => setMorphed((prev) => !prev)}
                title="Morph particle geometry"
              >
                <Diamond size={13} />
                <span>Morph</span>
              </button>
              {!reducedMotion && (
                <button
                  type="button"
                  className="dock-pill"
                  aria-pressed={paused}
                  data-active={paused ? "true" : undefined}
                  onClick={() => setPaused((prev) => !prev)}
                  title={paused ? "Resume animation" : "Pause animation"}
                >
                  {paused ? <Play size={13} /> : <Pause size={13} />}
                  <span>{paused ? "Play" : "Pause"}</span>
                </button>
              )}
            </div>
            <span className="sculpture-caption">1,200 particles · Interactive</span>
          </div>
        </div>
      </div>
    </section>
  );
}
