"use client";

import { Copy, Plus, Search } from "lucide-react";
import Image from "next/image";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { calculateHealth } from "@/lib/scoring/health";
import { benchmarkPresets } from "@/lib/scoring/verdict";
import type { RepositoryAnalysis } from "@/types";
import { formatDuration, formatNumber } from "./formatters";
import { ScoreLabel } from "./health-overview";

interface ComparePanelProps {
  allCompared: RepositoryAnalysis[];
  compareInput: string;
  onChangeCompareInput: (value: string) => void;
  compareLoading: boolean;
  compareError: string;
  copyFeedback: string;
  onAddComparison: () => void;
  onLoadPreset: (repos: string[]) => void;
  onCopyReportLink: () => void;
}

export function ComparePanel({
  allCompared,
  compareInput,
  onChangeCompareInput,
  compareLoading,
  compareError,
  copyFeedback,
  onAddComparison,
  onLoadPreset,
  onCopyReportLink,
}: ComparePanelProps) {
  return (
    <section className="panel compare-panel" id="compare">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">SIDE BY SIDE</div>
          <h2>Compare repositories</h2>
          <p>Benchmark up to three projects using the same signals.</p>
        </div>
        <div className="report-actions">
          <button className="copy-report-button" type="button" onClick={onCopyReportLink}>
            <Copy size={14} />
            Copy report link
          </button>
          <span className="outline-tag">{allCompared.length} / 3</span>
          <span className="sr-only" aria-live="polite">
            {copyFeedback}
          </span>
        </div>
      </div>
      <form
        className="compare-form"
        onSubmit={(event) => {
          event.preventDefault();
          onAddComparison();
        }}
      >
        <Search size={16} />
        <input
          value={compareInput}
          onChange={(event) => onChangeCompareInput(event.target.value)}
          placeholder="Add a repository · e.g. vercel/next.js"
          aria-label="Repository to compare"
        />
        <button type="submit" disabled={compareLoading || allCompared.length >= 3}>
          {compareLoading ? (
            <span className="spinner" />
          ) : (
            <>
              <Plus size={15} /> Add repository
            </>
          )}
        </button>
      </form>
      {compareError && <p className="inline-error">{compareError}</p>}
      <div className="benchmark-presets">
        <span>BENCHMARKS</span>
        {benchmarkPresets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={compareLoading}
            onClick={() => onLoadPreset(preset.repos)}
            title={preset.repos.join(" vs ")}
          >
            {preset.label}
          </button>
        ))}
      </div>
      {copyFeedback && (
        <p className="copy-feedback" role="status">
          {copyFeedback}
        </p>
      )}
      {allCompared.length > 0 && (
        <>
          <div className="comparison-chart">
            <div className="eyebrow">HEALTH SCORE COMPARISON · OUT OF 100</div>
            <div className="comparison-chart-area">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={allCompared.map((item) => ({
                    repository: item.repository.full_name,
                    health: calculateHealth(item).score ?? 0,
                  }))}
                  margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="repository"
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "var(--tooltip)",
                      border: "1px solid var(--border)",
                      borderRadius: 9,
                      color: "var(--text)",
                    }}
                  />
                  <Bar
                    dataKey="health"
                    name="Health score"
                    fill="#8978ff"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={56}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="comparison-table-wrap">
            <table className="comparison-table">
              <thead>
                <tr>
                  <th>REPOSITORY</th>
                  <th>HEALTH</th>
                  <th>METRIC COVERAGE</th>
                  <th>STARS</th>
                  <th>FORKS</th>
                  <th>12W COMMITS</th>
                  <th>MEDIAN RESPONSE</th>
                  <th>PR MERGE</th>
                  <th>BUS FACTOR</th>
                  <th>CONTRIBUTORS</th>
                  <th>12M RELEASES</th>
                </tr>
              </thead>
              <tbody>
                {allCompared.map((item, index) => {
                  const score = calculateHealth(item);
                  return (
                    <tr key={item.repository.id}>
                      <td>
                        <span className="table-repo">
                          <Image src={item.repository.owner.avatar_url} alt="" width={21} height={21} unoptimized />
                          <strong>{item.repository.full_name}</strong>
                          {index === 0 && <small>Current</small>}
                        </span>
                      </td>
                      <td>
                        <ScoreLabel score={score.score} />
                      </td>
                      <td>{score.coverage}%</td>
                      <td>{formatNumber(item.repository.stargazers_count)}</td>
                      <td>{formatNumber(item.repository.forks_count)}</td>
                      <td>
                        {formatNumber(item.activity.weekly.slice(-12).reduce((sum, week) => sum + week.total, 0))}
                      </td>
                      <td>{formatDuration(item.issues.medianFirstResponseHours)}</td>
                      <td>{formatDuration(item.pulls.medianMergeHours ?? null)}</td>
                      <td>{item.contributors.busFactor50 ?? "—"}</td>
                      <td>{item.contributors.totalSampled}</td>
                      <td>
                        {item.releases.coverage === "unavailable"
                          ? "—"
                          : item.releases.monthly.reduce((total, release) => total + release.count, 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
