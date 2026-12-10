import { describe, expect, test } from "vitest";
import type { Settings } from "#lib/tauri/bindings.ts";
import { migrateLegacySettings } from "./webSettings";

/** An object as it was saved in the browser, which may hold values from older versions. */
function saved(fields: Record<string, unknown>): Partial<Settings> {
  return fields as Partial<Settings>;
}

describe("migrateLegacySettings", () => {
  test("the removed pen_highlighter becomes two tools over pen and highlighter", () => {
    expect(
      migrateLegacySettings(
        saved({ barrel_double_press: "pen_highlighter", barrel_tool_a: "lasso", barrel_tool_b: "text" }),
      ),
    ).toEqual({
      barrel_double_press: "two_tools",
      barrel_tool_a: "pen",
      barrel_tool_b: "highlighter",
    });
  });

  test("the other settings in the object are kept", () => {
    expect(migrateLegacySettings(saved({ barrel_double_press: "pen_highlighter", page_rail: "left_hand" }))).toEqual({
      barrel_double_press: "two_tools",
      barrel_tool_a: "pen",
      barrel_tool_b: "highlighter",
      page_rail: "left_hand",
    });
  });

  test("current values and a missing value pass through unchanged", () => {
    const twoTools = saved({ barrel_double_press: "two_tools", barrel_tool_a: "text", barrel_tool_b: "lasso" });
    expect(migrateLegacySettings(twoTools)).toBe(twoTools);
    const empty = saved({});
    expect(migrateLegacySettings(empty)).toBe(empty);
  });
});
