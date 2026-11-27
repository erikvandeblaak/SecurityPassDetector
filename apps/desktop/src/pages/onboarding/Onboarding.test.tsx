import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AreaSummary, Snapshot, SourceSummary } from "../../lib/types";

const mocks = vi.hoisted(() => ({
  discover: vi.fn(),
  getSetting: vi.fn(),
  setSetting: vi.fn(),
  startScan: vi.fn(),
  cancelScan: vi.fn(),
}));

vi.mock("../../lib/api", async (original) => {
  const actual = await original<typeof import("../../lib/api")>();
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { useAppStore } from "../../store/app";
import Onboarding from "../Onboarding";

const AREA: AreaSummary = {
  id: "claude.projects",
  agent: "claude_code",
  label: "Session transcripts",
  path: "/demo/claude/projects",
  exists: true,
  readable: true,
  files: 12,
  bytes: 3 * 1024 * 1024,
  sessions: 6,
  compressed_files: 0,
  last_modified: null,
  default_enabled: true,
  deep_only: false,
  description: "d",
  skipped_links: 0,
};

const FOUND: SourceSummary[] = [
  { agent: "claude_code", root: "/demo/claude", root_origin: "default", exists: true, status: "supported", areas: [AREA], files: 12, bytes: 3 * 1024 * 1024, sessions: 6, last_modified: null, format_hint: "jsonl" },
];

const SNAPSHOT: Snapshot = {
  findings: [],
  suppressed: 0,
  summary: { total: 7, unique_fingerprints: 5, by_severity: { critical: 2, high: 1, medium: 4 }, by_category: {}, by_agent: {}, by_origin: {}, by_project: {}, files_with_findings: 3, sessions_with_findings: 2, privacy_findings: 1, posture_score: 41 },
  last_run: { id: 1, started_at: "", finished_at: "", mode: "full", files_scanned: 12, files_unchanged: 0, bytes: 1, findings: 7, duration_ms: 900, cancelled: false, rules_version: "x", summary: {} as Snapshot["summary"] },
  issues: [],
  statuses: [],
  seen: {},
  runs: [],
  demo: false,
};

function next() {
  fireEvent.keyDown(window, { key: "ArrowRight" });
}

describe("Onboarding wizard", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.discover.mockResolvedValue(FOUND);
    mocks.getSetting.mockResolvedValue(null);
    mocks.setSetting.mockResolvedValue(undefined);
    mocks.startScan.mockResolvedValue(undefined);
    mocks.cancelScan.mockResolvedValue(undefined);
    useAppStore.setState({ lang: "en", theme: "dark", onboarded: false, route: "about", info: null, snapshot: null, scan: { running: false, progress: null, last: null, error: null, mode: null }, toasts: [] });
  });

  it("opens on the welcome step with name, tagline and a marked demo path", async () => {
    render(<Onboarding />);
    expect(screen.getByRole("heading", { level: 1, name: "SecurityPassDetector" })).toBeInTheDocument();
    expect(screen.getByText("Your AI writes code. We watch the secrets.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Explore with demo data/ })).toHaveTextContent("DEMO");
    expect(screen.getByText("Step 1 of 7")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    await waitFor(() => expect(mocks.discover).toHaveBeenCalled());
  });

  it("walks all seven steps with the keyboard, scans the selection and finishes on the dashboard", async () => {
    render(<Onboarding />);
    await waitFor(() => expect(mocks.discover).toHaveBeenCalled());

    next();
    expect(screen.getByRole("heading", { level: 1, name: "What happens on this computer stays on this computer" })).toHaveFocus();
    expect(screen.getByText(/cannot guarantee that every secret is found/)).toBeInTheDocument();

    next();
    expect(await screen.findByText(/Found history from 1 agent/)).toBeInTheDocument();
    expect(screen.getByText(/no file contents/)).toBeInTheDocument();

    next();
    expect(screen.getByRole("checkbox", { name: "Scan Claude Code" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Include Session transcripts" })).toBeChecked();

    next();
    expect(screen.getByRole("radio", { name: /^Full/ })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Financial" }));
    fireEvent.change(screen.getByLabelText("Resource limit"), { target: { value: "2" } });
    expect(mocks.setSetting).toHaveBeenCalledWith("scanThreads", "2");

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Step 6 of 7")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start scan" }));
    await waitFor(() => expect(mocks.startScan).toHaveBeenCalledTimes(1));
    const options = mocks.startScan.mock.calls[0]?.[0] as { mode: string; areas: string[]; threads: number; categories: string[] };
    expect(options.mode).toBe("full");
    expect(options.areas).toEqual(["claude.projects"]);
    expect(options.threads).toBe(2);
    expect(options.categories).toHaveLength(9);
    expect(options.categories).not.toContain("financial");

    // While the scan runs the wizard cannot be left and shows live progress.
    expect(screen.getByRole("button", { name: "Cancel scan" })).toBeInTheDocument();
    next();
    expect(screen.getByText("Step 6 of 7")).toBeInTheDocument();
    act(() => {
      const s = useAppStore.getState().scan;
      useAppStore.setState({ scan: { ...s, progress: { files_done: 6, files_total: 12, bytes_done: 1, bytes_total: 4, findings: 3, elapsed_ms: 500 } } });
    });
    expect(screen.getByRole("progressbar", { name: "Scan progress" })).toHaveAttribute("aria-valuenow", "25");
    expect(screen.getByText("25%")).toBeInTheDocument();

    act(() => {
      const s = useAppStore.getState().scan;
      useAppStore.setState({
        snapshot: SNAPSHOT,
        scan: { ...s, running: false, last: { cancelled: false, filesScanned: 12, filesUnchanged: 0, bytesScanned: 4, durationMs: 900, findings: 7, newHighRisk: 3, issues: 0 } },
      });
    });
    expect(screen.getByText("Scan complete")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "View results" })[0] as HTMLElement);
    expect(screen.getByRole("heading", { level: 1, name: "Your security overview" })).toBeInTheDocument();
    expect(screen.getByText("41")).toBeInTheDocument();
    expect(screen.getByText("Weak")).toBeInTheDocument();
    expect(screen.getByText(/3 critical or high finding/)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Open the dashboard" })[0] as HTMLElement);
    expect(useAppStore.getState().onboarded).toBe(true);
    expect(useAppStore.getState().route).toBe("overview");
  });

  it("switches language during onboarding", () => {
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("radio", { name: "NL" }));
    expect(screen.getByText("Stap 1 van 7")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Verkennen met demodata/ })).toBeInTheDocument();
  });

  it("can be skipped without scanning anything", () => {
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(useAppStore.getState().onboarded).toBe(true);
    expect(mocks.startScan).not.toHaveBeenCalled();
  });
});
