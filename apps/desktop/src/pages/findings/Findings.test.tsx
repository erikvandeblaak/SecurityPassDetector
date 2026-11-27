import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "../../store/app";
import Findings from "../Findings";
import { MultiSelect } from "./FilterPopover";
import { VIEWS_KEY } from "./savedViews";
import { makeFinding, makeSnapshot } from "./testFixtures";

// jsdom has no layout, so the virtualized body renders no rows; these tests cover the toolbar,
// filter state and the grid shell. Row logic is covered by model.test.ts.

const findings = [
  makeFinding({ id: "a1", fingerprint: "A", severity: "critical", project: "/w/alpha" }),
  makeFinding({ id: "a2", fingerprint: "A", severity: "critical", project: "/w/alpha" }),
  makeFinding({ id: "b1", fingerprint: "B", severity: "low", project: "/w/beta", rule_id: "other", rule_name: "Other rule" }),
];

describe("Findings Explorer", () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({ lang: "en", route: "findings", filter: {}, snapshot: makeSnapshot(findings), toasts: [] });
  });
  afterEach(cleanup);

  it("counts unique secrets or occurrences depending on the row mode", () => {
    render(<Findings />);
    expect(screen.getByText("of 2 unique secrets")).toHaveTextContent("2 of 2 unique secrets");
    fireEvent.click(screen.getByRole("radio", { name: "Every occurrence" }));
    expect(screen.getByText("of 3 occurrences")).toHaveTextContent("3 of 3 occurrences");
  });

  it("renders an accessible, sortable grid", () => {
    render(<Findings />);
    const grid = screen.getByRole("grid", { name: "Findings" });
    expect(grid).toHaveAttribute("aria-rowcount", "3");
    const risk = within(grid).getByRole("columnheader", { name: /Risk/ });
    expect(risk).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(within(risk).getByRole("button"));
    expect(risk).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(within(within(grid).getByRole("columnheader", { name: /Secret type/ })).getByRole("button"));
    expect(risk).toHaveAttribute("aria-sort", "none");
    expect(within(grid).getAllByRole("columnheader")).toHaveLength(14);
  });

  it("explains that search is metadata-only", () => {
    render(<Findings />);
    expect(screen.getByRole("tooltip")).toHaveTextContent(/Raw secrets are never stored, so they cannot be searched/);
  });

  it("writes filter changes to the global store and shows removable chips", () => {
    render(<Findings />);
    fireEvent.click(screen.getByRole("button", { name: "Severity" }));
    expect(screen.getByRole("button", { name: "Sort by Severity" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Critical/ }));
    expect(useAppStore.getState().filter).toEqual({ severity: ["critical"] });
    expect(screen.getByText("of 2 unique secrets")).toHaveTextContent("1 of 2 unique secrets");
    fireEvent.click(screen.getByRole("button", { name: "Remove filter Severity: Critical" }));
    expect(useAppStore.getState().filter).toEqual({});
  });

  it("follows a filter preset from elsewhere and can clear everything", () => {
    useAppStore.getState().goFindings({ project: "/w/beta", status: ["new"] });
    render(<Findings />);
    expect(screen.getByRole("button", { name: "Remove filter Project: beta" })).toBeInTheDocument();
    expect(screen.getByText("of 2 unique secrets")).toHaveTextContent("1 of 2 unique secrets");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(useAppStore.getState().filter).toEqual({});
  });

  it("debounces the search box into the store filter", async () => {
    render(<Findings />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "other" } });
    expect(useAppStore.getState().filter.search).toBeUndefined();
    await waitFor(() => expect(useAppStore.getState().filter.search).toBe("other"));
    expect(screen.getByText("of 2 unique secrets")).toHaveTextContent("1 of 2 unique secrets");
  });

  it("shows an empty state with a reset when nothing matches", () => {
    useAppStore.setState({ filter: { search: "no-such-thing" } });
    render(<Findings />);
    expect(screen.getByText("No findings match these filters")).toBeInTheDocument();
    expect(screen.queryByRole("grid")).toBeNull();
  });

  it("saves a view as a definition only and re-applies it", () => {
    useAppStore.setState({ filter: { severity: ["low"], search: "other" } });
    render(<Findings />);
    fireEvent.click(screen.getByRole("button", { name: /Saved views/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Name for the current view" }), { target: { value: "Low only" } });
    fireEvent.click(screen.getByRole("button", { name: "Save view" }));
    const stored = localStorage.getItem(VIEWS_KEY) ?? "";
    expect(JSON.parse(stored)).toMatchObject([{ name: "Low only", mode: "unique", filter: { severity: ["low"] }, extra: {} }]);
    expect(stored).not.toContain("other");
    expect(stored).not.toContain("masked");

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    fireEvent.click(screen.getByRole("button", { name: /^Low only/ }));
    expect(useAppStore.getState().filter).toEqual({ severity: ["low"] });
  });
});

describe("MultiSelect", () => {
  afterEach(cleanup);

  it("toggles values, shows the active count and closes with Escape", () => {
    const changes: string[][] = [];
    const options = [
      { value: "a", label: "Alpha", count: 3 },
      { value: "b", label: "Beta", count: 1 },
    ];
    render(<MultiSelect label="Letters" options={options} selected={["a"]} onChange={(v) => changes.push(v)} />);
    const button = screen.getByRole("button", { name: /Letters/ });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveTextContent("1");
    fireEvent.click(button);
    expect(screen.getByRole("checkbox", { name: /Alpha/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("checkbox", { name: /Beta/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Alpha/ }));
    expect(changes).toEqual([["a", "b"], []]);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button).toHaveFocus();
  });
});
