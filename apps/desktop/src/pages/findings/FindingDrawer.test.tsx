import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FindingDrawer } from "../../components/FindingDrawer";
import { api } from "../../lib/api";
import { useAppStore } from "../../store/app";
import { CHECKLIST_PREFIX, resetChecklistCache } from "../remediation/checklist";
import { makeDetail, makeFinding, makeSnapshot } from "./testFixtures";

vi.mock("../../lib/api", async (original) => {
  const actual = await original<typeof import("../../lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      findingDetail: vi.fn(),
      setStatus: vi.fn(),
      addException: vi.fn(),
      snapshot: vi.fn(),
      openInEditor: vi.fn(),
      revealInFolder: vi.fn(),
    },
  };
});

const plain = makeFinding({ id: "occ-1", fingerprint: "fp-drawer", masked: "tok_…••••9f", notes: ["looks like an example or test value"] });
const packed = makeFinding({
  id: "occ-2",
  fingerprint: "fp-drawer",
  masked: "tok_…••••9f",
  location: { path: "/synthetic/demo/archive.jsonl.zst", line: 8, column: 2, byte_offset: 900, compressed: true, json_path: "$.message.content" },
});

function openDrawer(detail = makeDetail([plain, packed])) {
  vi.mocked(api.findingDetail).mockResolvedValue(detail);
  vi.mocked(api.snapshot).mockResolvedValue(makeSnapshot([plain, packed]));
  vi.mocked(api.setStatus).mockResolvedValue(1);
  vi.mocked(api.addException).mockResolvedValue(1);
  vi.mocked(api.openInEditor).mockResolvedValue(undefined);
  vi.mocked(api.revealInFolder).mockResolvedValue(undefined);
  useAppStore.setState({ lang: "en", selectedFinding: "occ-1", toasts: [] });
  return render(<FindingDrawer />);
}

describe("FindingDrawer", () => {
  beforeEach(() => {
    localStorage.clear();
    resetChecklistCache();
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    useAppStore.setState({ selectedFinding: null, toasts: [] });
  });

  it("renders nothing while no finding is selected", () => {
    useAppStore.setState({ selectedFinding: null });
    render(<FindingDrawer />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.findingDetail).not.toHaveBeenCalled();
  });

  it("explains the finding with masked data only and offers no way to reveal or copy the secret", async () => {
    openDrawer();
    expect(await screen.findByText("What was detected")).toBeInTheDocument();
    expect(api.findingDetail).toHaveBeenCalledWith("occ-1");
    expect(screen.getByRole("heading", { name: "Test token" })).toBeInTheDocument();
    expect(screen.getByText("tok_…••••9f")).toBeInTheDocument();
    expect(screen.getByText("24 characters")).toBeInTheDocument();
    expect(screen.getByText("Synthetic rule used in tests.")).toBeInTheDocument();
    expect(screen.getByText("looks like an example or test value")).toBeInTheDocument();
    expect(screen.getByText("Typed by the user")).toBeInTheDocument();
    expect(screen.getByText("+10")).toBeInTheDocument();
    expect(screen.getByText(/does not revoke a credential/)).toBeInTheDocument();

    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "");
    expect(names.some((n) => /reveal|unmask|show secret|copy (secret|value)/i.test(n))).toBe(false);
    // The only copy action is for the file location.
    expect(names.filter((n) => /copy/i.test(n))).toEqual(["Copy location (path:line:column)", "Copy location (path:line:column)"]);
  });

  it("lists every occurrence and explains why a compressed file cannot be opened in the editor", async () => {
    openDrawer();
    await screen.findByText("Where it was found");
    const open = screen.getAllByRole("button", { name: "Open in VS Code" });
    expect(open).toHaveLength(2);
    expect(open[0]).toBeEnabled();
    expect(open[1]).toBeDisabled();
    expect(screen.getByText(/Compressed file: the editor cannot jump to a line/)).toBeInTheDocument();
    expect(screen.getByText("$.message.content")).toBeInTheDocument();

    fireEvent.click(open[0] as HTMLElement);
    expect(api.openInEditor).toHaveBeenCalledWith("occ-1");
    fireEvent.click(screen.getAllByRole("button", { name: "Show in folder" })[1] as HTMLElement);
    expect(api.revealInFolder).toHaveBeenCalledWith("occ-2");
  });

  it("persists checklist ticks per fingerprint (step ids only)", async () => {
    openDrawer();
    const step = await screen.findByRole("checkbox", { name: "Revoke it at the provider" });
    expect(screen.getByText("0 of 3 steps")).toBeInTheDocument();
    fireEvent.click(step);
    // The store subscription is set up in an effect; a click before that is stored at once and shown
    // as soon as React subscribes, so wait for the view instead of asserting synchronously.
    expect(await screen.findByText("1 of 3 steps")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Revoke it at the provider" })).toBeChecked();
    expect(localStorage.getItem(`${CHECKLIST_PREFIX}fp-drawer`)).toBe('{"key":"rotate","done":["a0"],"total":3}');
    fireEvent.click(screen.getByRole("checkbox", { name: "Check the access logs" }));
    expect(JSON.parse(localStorage.getItem(`${CHECKLIST_PREFIX}fp-drawer`) ?? "{}")).toMatchObject({ done: ["a0", "w0"] });
  });

  it("shows the advice in Dutch when the language is Dutch", async () => {
    openDrawer();
    await screen.findByText("Rotate the token");
    useAppStore.setState({ lang: "nl" });
    expect(await screen.findByText("Roteer het token")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Trek het in" })).toBeInTheDocument();
  });

  it("saves a status with the note for this fingerprint and refreshes", async () => {
    openDrawer();
    await screen.findByText("Remediation status");
    fireEvent.change(screen.getByRole("combobox", { name: "Set status" }), { target: { value: "rotation_required" } });
    fireEvent.change(screen.getByLabelText("Note (optional)"), { target: { value: "ticket 42" } });
    fireEvent.click(screen.getByRole("button", { name: "Save status" }));
    await waitFor(() => expect(api.setStatus).toHaveBeenCalledWith(["fp-drawer"], "rotation_required", "ticket 42"));
    await waitFor(() => expect(api.snapshot).toHaveBeenCalled());
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.text).toContain("Rotation required"));
  });

  it("has a false-positive shortcut", async () => {
    openDrawer();
    fireEvent.click(await screen.findByRole("button", { name: "Mark as false positive" }));
    await waitFor(() => expect(api.setStatus).toHaveBeenCalledWith(["fp-drawer"], "false_positive", ""));
  });

  it("adds a fingerprint exception only with a reason, then closes", async () => {
    openDrawer();
    fireEvent.click(await screen.findByRole("button", { name: "Add exception for this secret" }));
    const confirm = screen.getByRole("button", { name: "Add exception" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "documentation sample" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(api.addException).toHaveBeenCalledWith("fingerprint", "fp-drawer", "documentation sample"));
    await waitFor(() => expect(useAppStore.getState().selectedFinding).toBeNull());
  });

  it("shows an error with a retry when the details cannot be loaded", async () => {
    vi.mocked(api.findingDetail).mockRejectedValueOnce("finding not found");
    useAppStore.setState({ lang: "en", selectedFinding: "gone" });
    render(<FindingDrawer />);
    expect(await screen.findByText(/finding not found/)).toBeInTheDocument();
    vi.mocked(api.findingDetail).mockResolvedValue(makeDetail([plain]));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.findingDetail).toHaveBeenCalledTimes(2));
  });

  it("is a labelled modal dialog that closes with Escape", async () => {
    openDrawer();
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
