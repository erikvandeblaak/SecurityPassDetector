import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useAppStore } from "../../store/app";
import { makeFinding, makeSnapshot } from "../findings/testFixtures";
import Remediation from "../Remediation";
import { resetChecklistCache, writeChecklist } from "./checklist";

vi.mock("../../lib/api", async (original) => {
  const actual = await original<typeof import("../../lib/api")>();
  return { ...actual, api: { ...actual.api, setStatus: vi.fn(), snapshot: vi.fn() } };
});

const findings = [
  makeFinding({ id: "a1", fingerprint: "fp-a", rule_name: "Cloud access key", masked: "key_…••••", severity: "critical", risk: { score: 92, level: "critical", factors: [] } }),
  makeFinding({ id: "a2", fingerprint: "fp-a", rule_name: "Cloud access key", masked: "key_…••••", severity: "critical", risk: { score: 80, level: "high", factors: [] } }),
  makeFinding({ id: "b1", fingerprint: "fp-b", rule_name: "Database password", masked: "pg:…••••", severity: "high", risk: { score: 60, level: "high", factors: [] } }),
];
const snapshot = makeSnapshot(findings, { statuses: [{ fingerprint: "fp-b", status: "rotated", note: "ticket 7", updated_at: "2026-01-11T00:00:00Z" }] });

describe("Remediation Center", () => {
  beforeEach(() => {
    localStorage.clear();
    resetChecklistCache();
    vi.clearAllMocks();
    vi.mocked(api.setStatus).mockResolvedValue(1);
    vi.mocked(api.snapshot).mockResolvedValue(snapshot);
    useAppStore.setState({ lang: "en", snapshot, selectedFinding: null, toasts: [] });
  });
  afterEach(cleanup);

  it("makes clear that nothing is rotated or deleted automatically", () => {
    render(<Remediation />);
    expect(screen.getByText(/never rotates, revokes or deletes anything itself/)).toBeInTheDocument();
  });

  it("shows progress over unique secrets and puts each secret in its status lane", () => {
    render(<Remediation />);
    const progress = screen.getByRole("region", { name: "Remediation progress" });
    expect(within(progress).getByText("of 2 unique secrets")).toBeInTheDocument();
    expect(within(progress).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");

    const fresh = screen.getByRole("region", { name: "New" });
    expect(within(fresh).getByText("Cloud access key")).toBeInTheDocument();
    expect(within(fresh).getByText("key_…••••")).toBeInTheDocument();
    const done = screen.getByRole("region", { name: "Rotated / revoked / resolved" });
    expect(within(done).getByText("Database password")).toBeInTheDocument();
    expect(within(done).getByText("Rotated", { selector: "span" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Investigating" })).getByText("No secrets here")).toBeInTheDocument();
  });

  it("shows checklist progress stored by the drawer", () => {
    writeChecklist("fp-a", { key: "rotate", done: ["a0"], total: 4 });
    render(<Remediation />);
    expect(screen.getByText("1/4 steps")).toBeInTheDocument();
    expect(screen.getByText("Checklist not started")).toBeInTheDocument();
  });

  it("moves a secret only on a user action, keeping its existing note", async () => {
    render(<Remediation />);
    expect(api.setStatus).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Move Database password to another status" }), { target: { value: "resolved" } });
    await waitFor(() => expect(api.setStatus).toHaveBeenCalledWith(["fp-b"], "resolved", "ticket 7"));
    await waitFor(() => expect(api.snapshot).toHaveBeenCalled());
  });

  it("opens the drawer for the highest-risk occurrence", () => {
    render(<Remediation />);
    fireEvent.click(screen.getByRole("button", { name: "Cloud access key" }));
    expect(useAppStore.getState().selectedFinding).toBe("a1");
  });

  it("filters the board by severity", () => {
    render(<Remediation />);
    fireEvent.click(screen.getByRole("button", { name: /High/ }));
    expect(screen.queryByText("Cloud access key")).toBeNull();
    expect(screen.getByText("Database password")).toBeInTheDocument();
  });
});
