import { Activity, ArrowDown, ArrowUpRight, Diamond, Network, Sparkles, Sun, Moon } from "lucide-react";
import { useState } from "react";
import { useReducedMotion } from "./use-reduced-motion";
import { ParticleWave } from "./particle-wave";

export function SignatureLanding({ dark, onTheme, onSearch }: {
  dark: boolean;
  onTheme: () => void;
  onSearch: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [morphed, setMorphed] = useState(false);

  return (
    <div className="signature-landing" id="home">
      <header className="landing-header">
        <a className="landing-brand" href="#home"><Activity /><strong>pulse<span>.</span></strong><small>Signature</small></a>
        <nav aria-label="Landing page">
          <a href="#home">Home</a><a href="#architecture">Explorer</a><a href="#compare">Compare</a>
        </nav>
        <div className="landing-actions">
          <button type="button" aria-label="Open landing search" onClick={onSearch}>⌘ K</button>
          <button type="button" aria-label="Switch landing theme" onClick={onTheme}>
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <a className="landing-primary" href="#overview">Launch <ArrowUpRight size={17} /></a>
        </div>
      </header>
      <section className="landing-hero">
        <div className="landing-intro">
          <p className="landing-kicker"><i /> Open source intelligence / 02</p>
          <h1>Code has<br />a heartbeat.<br /><em>Find it.</em></h1>
          <p>Go beyond popularity. Discover the health, architecture and human activity that make open-source software thrive.</p>
          <div className="landing-cta">
            <a className="landing-primary" href="#overview">Analyze a repository <ArrowUpRight size={19} /></a>
            <a href="#architecture">Explore in 3D →</a>
          </div>
        </div>
        <div className="landing-sculpture">
          <div className="landing-orbits" aria-hidden="true"><i /><i /><i /></div>
          <ParticleWave paused={paused} morphed={morphed} />
          <div className="landing-metric landing-health"><small>Health index</small><strong>86<sub>/100</sub></strong><span>Healthy ecosystem</span></div>
          <div className="landing-metric landing-activity"><small>Activity signal</small><strong>2,481</strong><span>Illustrative commits</span></div>
          <a className="landing-down" href="#intelligence" aria-label="Explore Pulse features"><ArrowDown size={22} /></a>
          <div className="landing-motion">
            <button type="button" aria-pressed={morphed} onClick={() => setMorphed((value) => !value)}>Morph <Diamond size={13} /></button>
            {!reducedMotion && <button type="button" aria-label={paused ? "Play particle animation" : "Pause particle animation"}
              onClick={() => setPaused((value) => !value)}>{paused ? "Play ▷" : "Pause Ⅱ"}</button>}
          </div>
        </div>
        <div className="landing-caption"><span>01 / Intelligence, reimagined</span><span>Illustrative data</span></div>
      </section>
      <div className="landing-index">
        <a href="#overview">◈ Repository health</a><a href="#architecture">⬡ Spatial intelligence</a>
        <a href="#assistant">✳ AI copilot</a><a href="#compare">⇄ Compare projects</a>
      </div>
      <section className="landing-features" id="intelligence">
        <p className="landing-kicker">01 — The intelligence layer</p>
        <h2>Less noise.<br />More signal.</h2>
        <div className="landing-feature-grid">
          <article><div className="landing-feature-icon"><span className="landing-ring" aria-label="Illustrative health score">86</span></div>
            <small>01 / Analyze</small><h3>Health, decoded.</h3>
            <p>Meaningful metrics with transparent scoring and data coverage.</p><a href="#overview">Dashboard ↗</a>
          </article>
          <article><div className="landing-feature-icon"><Network size={78} strokeWidth={1} /></div>
            <small>02 / Explore</small><h3>Beyond folders.</h3>
            <p>Navigate codebases as interactive spatial structures.</p><a href="#architecture">Explore ↗</a>
          </article>
          <article><div className="landing-feature-icon"><Sparkles size={78} strokeWidth={1} /></div>
            <small>03 / Understand</small><h3>Meet Pulse AI.</h3>
            <p>Turn complex analytics into clear explanations.</p><a href="#assistant">Try assistant ↗</a>
          </article>
        </div>
      </section>
    </div>
  );
}
