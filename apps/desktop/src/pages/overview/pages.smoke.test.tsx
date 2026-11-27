// Render smoke tests for the four dashboard pages with a synthetic snapshot. The canvas chart is
// replaced by a stub that still builds every option (and runs its tooltip formatters), so a broken
// option builder fails here instead of in the running app.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChartPalette, EChartsOption } from "../../components/Chart";
import type { Finding, Snapshot } from "../../lib/types";
import { useAppStore } from "../../store/app";
import Exposure from "../Exposure";
import Live from "../Live";
import Overview from "../Overview";
import Privacy from "../Privacy";
import { finding, run, summary } from "./fixtures";

const palette: ChartPalette = {
  fg: "#fff", muted: "#aaa", subtle: "#888", line: "#333", surface: "#111", surface2: "#222", accent: "#0aa", sky: "#0af",
  critical: "#f00", high: "#f80", medium: "#fc0", low: "#08f", info: "#999", success: "#0c0", series: ["#0aa"],
};

/**
 * Call every formatter found in an option with plausible params. Only tooltip formatters produce
 * HTML (series / axis label formatters draw canvas text), so only their output is collected.
 */
function exercise(node: unknown, html: string[], sample: unknown, inTooltip = false) {
  if (Array.isArray(node)) return node.forEach((n) => exercise(n, html, sample, inTooltip));
  if (typeof node !== "object" || node === null) return;
  for (const [k, v] of Object.entries(node)) {
    if (k === "formatter" && typeof v === "function") {
      const p = { name: "n", seriesName: "s", value: 1, marker: "", dataIndex: 0, data: sample ?? { key: "critical", value: 1 } };
      for (const arg of [p, [p]]) {
        try {
          const out: unknown = (v as (a: unknown) => unknown)(arg);
          if (inTooltip && typeof out === "string") html.push(out);
        } catch {
          /* a formatter given the wrong params shape (item vs axis) may throw; the other call covers it */
        }
      }
    } else exercise(v, html, sample, inTooltip || k === "tooltip");
  }
}

const tooltips: string[] = [];

vi.mock("../../components/Chart", () => ({
  Chart: ({ option, ariaLabel, onClick }: { option: (p: ChartPalette) => EChartsOption; ariaLabel: string; onClick?: (x: { name: string; dataIndex: number; data?: unknown }) => void }) => {
    const built = option(palette);
    const series = (built as { series?: Array<{ data?: unknown[] }> }).series ?? [];
    const first = series[0]?.data?.[0];
    // Once with a generic datum and once with each real datum of the first series.
    exercise(built, tooltips, undefined);
    for (const d of series[0]?.data ?? []) exercise(built, tooltips, d);
    return <button type="button" data-testid="chart" aria-label={ariaLabel} onClick={() => onClick?.({ name: "n", dataIndex: 0, data: first })} />;
  },
}));

const EVIL = `<img src=x onerror=alert(1)>`;

function snapshot(findings: Finding[]): Snapshot {
  const s = summary(findings.length);
  s.unique_fingerprints = new Set(findings.map((f) => f.fingerprint)).size;
  s.posture_score = 42;
  return {
    findings,
    suppressed: 0,
    summary: s,
    last_run: findings.length ? run(2, "2026-05-03T00:00:00Z", findings.length) : null,
    issues: [],
    statuses: [{ fingerprint: "shared", status: "rotated", note: "", updated_at: "2026-05-03T01:00:00Z" }],
    seen: { shared: ["2026-05-01T00:00:00Z", "2026-05-03T00:00:00Z"] },
    runs: findings.length ? [run(2, "2026-05-03T00:00:00Z", findings.length), run(1, "2026-05-01T00:00:00Z", 1)] : [],
    demo: false,
  };
}

const findings: Finding[] = [
  finding({ id: "a1", fingerprint: "top", rule_name: EVIL, masked: "ab****yz", level: "critical", severity: "critical", score: 97, project: `/work/${EVIL}`, session_id: "s1", timestamp: "2026-05-01T10:00:00Z" }),
  finding({ id: "b1", fingerprint: "shared", level: "high", severity: "high", score: 80, project: "/work/alpha", session_id: "s1", timestamp: "2026-05-01T10:00:00Z" }),
  finding({ id: "b2", fingerprint: "shared", level: "high", severity: "high", score: 80, agent: "codex", project: "/work/beta", session_id: "s2", timestamp: "2026-05-02T10:00:00Z" }),
  finding({ id: "p1", fingerprint: "mail", rule_id: "email-address", rule_name: "E-mail address", category: "personal-data", privacy: true, masked: "a***@example.test", level: "low", severity: "low", score: 10 }),
];

function setSnapshot(s: Snapshot | null) {
  useAppStore.setState({ snapshot: s, loadError: null, lang: "en", filter: {}, route: "overview", selectedFinding: null });
}

beforeEach(() => {
  tooltips.length = 0;
});
afterEach(cleanup);

describe("Overview", () => {
  it("shows skeletons while loading and an empty state before the first scan", () => {
    setSnapshot(null);
    const { unmount } = render(<Overview />);
    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    unmount();
    setSnapshot(snapshot([]));
    render(<Overview />);
    expect(screen.getByText("No scan yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start Full Scan" })).toBeInTheDocument();
  });

  it("renders real numbers, escapes untrusted text and wires clicks to filters", () => {
    setSnapshot(snapshot(findings));
    render(<Overview />);
    expect(screen.getByRole("img", { name: /score 42 out of 100/ })).toBeInTheDocument();
    expect(screen.getByText("Top risks")).toBeInTheDocument();
    // Untrusted rule name is rendered as text, never as an element.
    expect(screen.getAllByText(EVIL).length).toBeGreaterThan(0);
    expect(document.querySelector("img[src='x']")).toBeNull();
    expect(tooltips.length).toBeGreaterThan(0);
    for (const html of tooltips) expect(html).not.toContain("<img");

    // Top risks: the rotated "shared" secret is closed, so only open secrets are listed; click opens the drawer.
    fireEvent.click(screen.getAllByText(EVIL)[0]!.closest("button")!);
    expect(useAppStore.getState().selectedFinding).toBe("a1");

    // Severity donut segment → Findings Explorer filter.
    fireEvent.click(screen.getByRole("button", { name: /Donut chart/ }));
    expect(useAppStore.getState().route).toBe("findings");
    expect(useAppStore.getState().filter).toEqual({ severity: ["critical"] });
  });
});

describe("Exposure Map", () => {
  it("renders the graph, the reuse story and a detail panel for a selected node", () => {
    setSnapshot(snapshot(findings));
    render(<Exposure />);
    expect(screen.getByRole("button", { name: /Network graph/ })).toBeInTheDocument();
    for (const html of tooltips) expect(html).not.toContain("<img");
    expect(screen.getByText("Select a node")).toBeInTheDocument();
    // The reused credential ("shared": two sessions, projects and agents) is listed and selectable by keyboard.
    const reused = screen.getByText("Seen in 2 session(s), 2 project(s) and 2 agent(s)").closest("button")!;
    fireEvent.click(reused);
    expect(screen.getByRole("button", { name: "Open finding" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show in Findings" }));
    expect(useAppStore.getState().filter).toEqual({ fingerprint: "shared" });
  });

  it("shows an empty state when filters exclude everything", () => {
    setSnapshot(snapshot(findings));
    render(<Exposure />);
    fireEvent.click(screen.getByRole("button", { name: "Informational" }));
    expect(screen.getByText("No nodes match these filters")).toBeInTheDocument();
  });
});

describe("Privacy Center", () => {
  it("lists possible privacy findings per rule with the caveat and guidance", () => {
    setSnapshot(snapshot(findings));
    render(<Privacy />);
    expect(screen.getByText("These are possible findings.")).toBeInTheDocument();
    expect(screen.getByText(/does not prove that it belongs to a real person/)).toBeInTheDocument();
    expect(screen.getByText("GDPR / AVG guidance")).toBeInTheDocument();
    fireEvent.click(screen.getByText("E-mail address").closest("button")!);
    expect(useAppStore.getState().filter).toEqual({ privacy: true, ruleId: "email-address" });
  });

  it("offers a privacy scan before the first scan", () => {
    setSnapshot(snapshot([]));
    render(<Privacy />);
    expect(screen.getByText("No privacy scan yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start Privacy Scan" })).toBeInTheDocument();
  });
});

describe("Live Monitor", () => {
  it("explains its limits and reports an unavailable backend without crashing", async () => {
    setSnapshot(snapshot(findings));
    render(<Live />);
    expect(screen.getByText(/This is detection, not prevention/)).toBeInTheDocument();
    expect(await screen.findByText(/monitor status could not be read/)).toBeInTheDocument();
    // Without a status the monitor cannot be started.
    expect(screen.getByRole("button", { name: "Start monitoring" })).toBeDisabled();
  });
});
