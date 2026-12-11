import { describe, expect, test } from "vitest";
import { matchesShortcut, parseShortcut, type KeyLike } from "./shortcuts.ts";

function ev(key: string, mods: Partial<Omit<KeyLike, "key">> = {}): KeyLike {
  return {
    key,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...mods,
  };
}

describe("command shortcuts", () => {
  test("parses modifiers and keys case-insensitively", () => {
    const s = parseShortcut("Ctrl+Shift+T");
    expect(matchesShortcut(ev("T", { ctrlKey: true, shiftKey: true }), s)).toBe(true);
    expect(matchesShortcut(ev("t", { ctrlKey: true, shiftKey: true }), s)).toBe(true);
    expect(matchesShortcut(ev("t", { ctrlKey: true }), s)).toBe(false);
  });

  test("handles punctuation, function keys, and bare keys", () => {
    expect(matchesShortcut(ev(",", { ctrlKey: true }), parseShortcut("Ctrl+,"))).toBe(true);
    expect(matchesShortcut(ev("F5"), parseShortcut("F5"))).toBe(true);
    expect(matchesShortcut(ev("p"), parseShortcut("p"))).toBe(true);
    expect(matchesShortcut(ev("P", { shiftKey: true }), parseShortcut("p"))).toBe(false);
    expect(matchesShortcut(ev("PageDown"), parseShortcut("PageDown"))).toBe(true);
  });

  test("Insert formula matches Alt+= on US layouts and Alt+Shift+= on German ones", () => {
    // On a German layout "=" is Shift+0, so the event carries key "=" with Shift held.
    const specs = ["Alt+=", "Alt+Shift+="].map(parseShortcut);
    const hit = (e: KeyLike) => specs.some((s) => matchesShortcut(e, s));
    expect(hit(ev("=", { altKey: true }))).toBe(true);
    expect(hit(ev("=", { altKey: true, shiftKey: true }))).toBe(true);
    expect(hit(ev("=", { altKey: true, ctrlKey: true }))).toBe(false);
    expect(hit(ev("=", { shiftKey: true }))).toBe(false);
  });
});
