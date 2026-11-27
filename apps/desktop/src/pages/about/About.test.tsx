import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "../../store/app";
import About from "../About";

describe("About page", () => {
  afterEach(cleanup);

  beforeEach(() => {
    useAppStore.setState({
      lang: "en",
      info: { version: "0.1.0", rules_version: "2026.11.1", rules: 120, data_dir: "/data", demo: false, platform: "windows", developer: "", website: "", user_rule_files: [] },
    });
  });

  it("shows the brand statement exactly", () => {
    render(<About />);
    expect(screen.getByRole("heading", { name: "SecurityPassDetector" })).toBeInTheDocument();
    expect(screen.getByText("AI Session Security & Privacy Intelligence")).toBeInTheDocument();
    expect(screen.getByText("Designed and developed by Erik van de Blaak")).toBeInTheDocument();
    expect(screen.getByText("https://www.vandeblaak.com")).toBeInTheDocument();
    expect(screen.getByText("Powered by Rust.")).toBeInTheDocument();
    expect(screen.getByText("Built with privacy in mind.")).toBeInTheDocument();
  });

  it("renders the website as plain text, never as a link", () => {
    const { container } = render(<About />);
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("https://www.vandeblaak.com").tagName).toBe("SPAN");
  });

  it("shows version, rules version, license and components", () => {
    render(<About />);
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
    expect(screen.getByText("2026.11.1")).toBeInTheDocument();
    expect(screen.getAllByText("Apache-2.0").length).toBeGreaterThan(0);
    for (const name of ["Tauri", "regex", "aho-corasick", "rusqlite / SQLite", "React", "Apache ECharts", "Inter", "JetBrains Mono"]) {
      expect(screen.getByRole("rowheader", { name })).toBeInTheDocument();
    }
    expect(screen.getAllByText("OFL-1.1")).toHaveLength(2);
  });

  it("keeps the brand statement in Dutch while translating the rest", () => {
    useAppStore.setState({ lang: "nl" });
    render(<About />);
    expect(screen.getByText("Designed and developed by Erik van de Blaak")).toBeInTheDocument();
    expect(screen.getByText("Bekende beperkingen")).toBeInTheDocument();
  });
});
