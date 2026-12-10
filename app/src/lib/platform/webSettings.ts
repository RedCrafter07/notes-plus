import type { Settings } from "#lib/tauri/bindings.ts";

/**
 * Settings saved before the `pen_highlighter` double-press was removed. It
 * always swapped pen and highlighter, so it becomes `two_tools` over those
 * two, as the desktop does (`Settings::from_stored`). Other values pass
 * through unchanged.
 */
export function migrateLegacySettings(saved: Partial<Settings>): Partial<Settings> {
  // Typed as a plain string: the removed value is not in `BarrelDoublePress` any more.
  const doublePress: string | undefined = saved.barrel_double_press;
  if (doublePress !== "pen_highlighter") return saved;
  return {
    ...saved,
    barrel_double_press: "two_tools",
    barrel_tool_a: "pen",
    barrel_tool_b: "highlighter",
  };
}
