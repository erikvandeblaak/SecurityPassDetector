import { describe, expect, it } from "vitest";
import { DEBOUNCE_DEFAULT, DEBOUNCE_MAX, DEBOUNCE_MIN, parseBool, parseDebounce, parseThreads, threadChoices, THREADS_MAX } from "./parse";

describe("settings parsing", () => {
  it("parses booleans strictly", () => {
    expect(parseBool("true")).toBe(true);
    expect(parseBool("false", true)).toBe(false);
    expect(parseBool(null)).toBe(false);
    expect(parseBool("1", true)).toBe(true);
    expect(parseBool("TRUE")).toBe(false);
  });

  it("clamps the monitor debounce to the backend range", () => {
    expect(parseDebounce("2000")).toBe(2000);
    expect(parseDebounce("1")).toBe(DEBOUNCE_MIN);
    expect(parseDebounce("999999")).toBe(DEBOUNCE_MAX);
    for (const raw of [null, undefined, "", "abc", "-5", "1.5", "1e3"]) expect(parseDebounce(raw)).toBe(DEBOUNCE_DEFAULT);
  });

  it("parses scan threads with 0 as automatic", () => {
    expect(parseThreads(null)).toBe(0);
    expect(parseThreads("junk")).toBe(0);
    expect(parseThreads("0")).toBe(0);
    expect(parseThreads(" 8 ")).toBe(8);
    expect(parseThreads("500")).toBe(THREADS_MAX);
  });

  it("offers thread choices up to the machine", () => {
    expect(threadChoices(8)).toEqual([0, 1, 2, 4, 8]);
    expect(threadChoices(12)).toEqual([0, 1, 2, 4, 8, 12]);
    expect(threadChoices(1)).toEqual([0, 1]);
    expect(threadChoices(0)).toEqual([0, 1]);
    expect(threadChoices(128)).toEqual([0, 1, 2, 4, 8, 16, 32]);
    expect(threadChoices(8, 6)).toEqual([0, 1, 2, 4, 6, 8]);
  });
});
