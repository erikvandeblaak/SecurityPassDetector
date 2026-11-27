import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "../../store/app";
import { makeFinding, makeSnapshot } from "../findings/testFixtures";
import Projects from "../Projects";

const findings = [
  makeFinding({ fingerprint: "A", project: "/work/alpha-shop", session_id: "sess-0001-aaaa-bbbb-cccc", agent: "claude_code", severity: "critical", masked: "zz…••••MASK" }),
  makeFinding({ fingerprint: "A", project: "/work/alpha-shop", session_id: "sess-0001-aaaa-bbbb-cccc", agent: "claude_code", severity: "low" }),
  makeFinding({ fingerprint: "B", project: "/work/beta-api", session_id: "sess-0002", agent: "codex", severity: "medium" }),
];

describe("Projects & Sessions", () => {
  beforeEach(() => {
    useAppStore.setState({ lang: "en", route: "projects", filter: {}, snapshot: makeSnapshot(findings) });
  });
  afterEach(cleanup);

  it("lists projects with safe metadata and warns that paths can be confidential", () => {
    render(<Projects />);
    expect(screen.getByText(/can themselves be confidential/)).toBeInTheDocument();
    const row = screen.getByRole("row", { name: "Show findings for project alpha-shop" });
    expect(within(row).getByText("/work/alpha-shop")).toBeInTheDocument();
    expect(within(row).getByText("Critical")).toBeInTheDocument();
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(expect.arrayContaining(["Claude Code", "2", "1"]));
    expect(screen.queryByText("zz…••••MASK")).toBeNull();
  });

  it("opens the Findings Explorer filtered on the project", () => {
    render(<Projects />);
    fireEvent.click(screen.getByRole("row", { name: "Show findings for project beta-api" }));
    expect(useAppStore.getState()).toMatchObject({ route: "findings", filter: { project: "/work/beta-api" } });
  });

  it("filters rows by text and sorts by column", () => {
    render(<Projects />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "beta" } });
    expect(screen.queryByRole("row", { name: /alpha-shop/ })).toBeNull();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    const header = screen.getByRole("columnheader", { name: /Project/ });
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "descending");
    expect(screen.getAllByRole("row")[1]).toHaveAccessibleName("Show findings for project beta-api");
  });

  it("shows the sessions tab for the sessions route and filters on session + agent", () => {
    useAppStore.setState({ route: "sessions" });
    render(<Projects />);
    expect(screen.getByRole("radio", { name: /Sessions/ })).toHaveAttribute("aria-checked", "true");
    const row = screen.getByRole("row", { name: "Show findings for session sess-000…cccc" });
    fireEvent.keyDown(row, { key: "Enter" });
    expect(useAppStore.getState()).toMatchObject({ route: "findings", filter: { session: "sess-0001-aaaa-bbbb-cccc", agent: ["claude_code"] } });
  });

  it("switches tabs through the route", () => {
    render(<Projects />);
    fireEvent.click(screen.getByRole("radio", { name: /Sessions/ }));
    expect(useAppStore.getState().route).toBe("sessions");
  });
});
