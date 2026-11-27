import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AreaSummary, SourceSummary } from "../../lib/types";

const mocks = vi.hoisted(() => ({
  discover: vi.fn(),
  getSetting: vi.fn(),
  setSetting: vi.fn(),
  startScan: vi.fn(),
}));

vi.mock("../../lib/api", async (original) => {
  const actual = await original<typeof import("../../lib/api")>();
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { useAppStore } from "../../store/app";
import Sources from "../Sources";

function area(id: string, label: string, over: Partial<AreaSummary> = {}): AreaSummary {
  return { id, agent: "claude_code", label, path: `/demo/${id}`, exists: true, readable: true, files: 4, bytes: 2048, sessions: 2, compressed_files: 0, last_modified: null, default_enabled: true, deep_only: false, description: "d", skipped_links: 0, ...over };
}

const FOUND: SourceSummary[] = [
  {
    agent: "claude_code",
    root: "/demo/claude",
    root_origin: "CLAUDE_CONFIG_DIR",
    exists: true,
    status: "supported",
    areas: [area("claude.projects", "Session transcripts"), area("claude.settings", "Settings", { default_enabled: false, files: 1 })],
    files: 5,
    bytes: 4096,
    sessions: 2,
    last_modified: null,
    format_hint: "jsonl",
  },
  { agent: "codex", root: "/demo/codex", root_origin: "default", exists: false, status: "not_found", areas: [], files: 0, bytes: 0, sessions: 0, last_modified: null, format_hint: "jsonl" },
];

describe("AI Sources page", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.discover.mockResolvedValue(FOUND);
    mocks.getSetting.mockResolvedValue(null);
    mocks.setSetting.mockResolvedValue(undefined);
    mocks.startScan.mockResolvedValue(undefined);
    useAppStore.setState({ lang: "en", scan: { running: false, progress: null, last: null, error: null, mode: null }, toasts: [] });
  });

  it("shows discovery results, the metadata and credential-store statements", async () => {
    render(<Sources />);
    expect(await screen.findByRole("heading", { name: /Claude Code/ })).toBeInTheDocument();
    expect(screen.getByText(/Discovery reads file metadata only/)).toBeInTheDocument();
    expect(screen.getByText(/\.credentials\.json, auth\.json\) are never read/)).toBeInTheDocument();
    expect(screen.getByText("/demo/claude")).toBeInTheDocument();
    expect(screen.getAllByText("Set by the CLAUDE_CONFIG_DIR environment variable").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: /OpenAI Codex/ })).toHaveTextContent("Not found");
  });

  it("lists future adapters as planned, not as working", async () => {
    render(<Sources />);
    await screen.findByRole("heading", { name: /Claude Code/ });
    for (const name of ["Cursor", "Gemini CLI", "GitHub Copilot", "Windsurf", "Cline", "Roo Code", "Aider", "OpenCode"]) {
      const item = screen.getByText(name).closest("li");
      expect(item).not.toBeNull();
      expect(within(item as HTMLElement).getByText("Planned")).toBeInTheDocument();
    }
  });

  it("persists an explicit area choice and scans exactly the selection", async () => {
    render(<Sources />);
    const optIn = await screen.findByRole("checkbox", { name: "Include Settings" });
    expect(optIn).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Include Session transcripts" })).toBeChecked();

    fireEvent.click(optIn);
    expect(mocks.setSetting).toHaveBeenCalledWith("scanSelection", JSON.stringify({ v: 1, agents: {}, areas: { "claude.settings": true } }));

    fireEvent.click(screen.getByRole("radio", { name: /^Quick/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Quick scan" }));
    await waitFor(() => expect(mocks.startScan).toHaveBeenCalledTimes(1));
    expect(mocks.startScan).toHaveBeenCalledWith({ mode: "quick", agents: ["claude_code"], areas: ["claude.projects", "claude.settings"] });
  });

  it("restores a saved selection and disables scanning when nothing is selected", async () => {
    mocks.getSetting.mockImplementation((key: string) => Promise.resolve(key === "scanSelection" ? JSON.stringify({ v: 1, agents: { claude_code: false }, areas: {} }) : null));
    render(<Sources />);
    const agent = await screen.findByRole("checkbox", { name: "Include Claude Code in scans" });
    await waitFor(() => expect(agent).not.toBeChecked());
    expect(screen.getByRole("button", { name: "Start Full scan" })).toBeDisabled();
    expect(screen.getByText("Tick at least one existing area to scan.")).toBeInTheDocument();
  });
});
