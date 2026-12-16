import {
  IconBandage,
  IconEraser,
  IconHighlight,
  IconLasso,
  IconMathFunction,
  IconPencil,
  IconPointer,
  IconSchool,
  IconTriangleSquareCircle,
  IconTypography,
} from "@tabler/icons-svelte";
import { eraser } from "./eraser";
import { lasso } from "./lassoHandlers";
import { highlighter, pen } from "./pen";
import { shape } from "./shapeHandlers";
import { study } from "./studyHandlers";
import { tape } from "./tapeHandlers";
import { TAPE_COLORS } from "../tape";
import { text } from "./textHandlers";
import { math } from "./mathHandlers";
import { laser } from "./laserHandlers";
import type { ToolHandlers } from "./types";
import type { Settings } from "#lib/tauri/bindings.ts";
import { t } from "#lib/i18n/index.svelte.ts";

/** Which list of swatches a tool uses; each is a key of `Settings`. */
export type Palette = keyof Pick<Settings, "colors" | "highlighter_colors">;

/** Which list of customizable width presets a tool uses; each is a key of `Settings`. */
export type SizePresetsKey = keyof Pick<
  Settings,
  "pen_size_presets" | "highlighter_size_presets" | "shape_size_presets"
>;

/*
 * The one list of tools. Adding a tool means adding an entry here; the `Tool`
 * type, the toolbar, history labels and pointer dispatch all derive from it.
 */

export interface SizeSpec {
  /** Label for the size control. */
  label: string;
  min: number;
  max: number;
  default: number;
  /** Default one-tap sizes shown in the toolbar. */
  presets: number[];
  /** Settings key holding user-customized presets for this tool, if customizable. */
  presetsKey?: SizePresetsKey;
  /** Slider step; default 1. The pen allows half steps for fine lines. */
  step?: number;
}

export interface ToolDef {
  label: string;
  /** Undo/redo label for a gesture with this tool. */
  action: string;
  icon: typeof IconPencil;
  handlers: ToolHandlers;
  /**
   * The swatches this tool offers from Settings. A tool with a colour and no
   * palette (the tape) has its own fixed swatches in the options bar.
   */
  palette?: Palette;
  /** Colour the tool starts with. */
  defaultColor?: string;
  size?: SizeSpec;
  /** Opacity of strokes drawn with this tool. */
  opacity?: number;
  /**
   * A pointer that never draws or saves (the laser, study mode). Not offered
   * as a tool to switch to, e.g. by the barrel button's two-tools double press.
   */
  transient?: boolean;
  /** Not one of the toolbar's tool buttons; reached another way (study mode's slot button). */
  hidden?: boolean;
}

// The labels are getters, not strings: they are read when shown, so they follow the language.
export const TOOLS = {
  pen: {
    get label() { return t("editor.tool.pen"); },
    get action() { return t("editor.tool.pen.action"); },
    icon: IconPencil,
    handlers: pen,
    palette: "colors",
    defaultColor: "#000000",
    opacity: 1,
    size: { get label() { return t("editor.size.thickness"); }, min: 0.5, max: 100, default: 4, presets: [2, 4, 8], presetsKey: "pen_size_presets", step: 0.5 },
  },
  highlighter: {
    get label() { return t("editor.tool.highlighter"); },
    get action() { return t("editor.tool.highlighter.action"); },
    icon: IconHighlight,
    handlers: highlighter,
    palette: "highlighter_colors",
    defaultColor: "#ffe600",
    opacity: 0.35,
    size: { get label() { return t("editor.size.thickness"); }, min: 6, max: 200, default: 20, presets: [12, 20, 32], presetsKey: "highlighter_size_presets" },
  },
  shape: {
    get label() { return t("editor.tool.shape"); },
    get action() { return t("editor.tool.shape.action"); },
    icon: IconTriangleSquareCircle,
    handlers: shape,
    palette: "colors",
    defaultColor: "#000000",
    opacity: 1,
    size: { get label() { return t("editor.size.thickness"); }, min: 0.5, max: 100, default: 3, presets: [2, 3, 6], presetsKey: "shape_size_presets", step: 0.5 },
  },
  eraser: {
    get label() { return t("editor.tool.eraser"); },
    get action() { return t("editor.tool.eraser.action"); },
    icon: IconEraser,
    handlers: eraser,
    size: { get label() { return t("editor.size.eraser"); }, min: 4, max: 200, default: 24, presets: [10, 24, 60] },
  },
  lasso: {
    get label() { return t("editor.tool.lasso"); },
    get action() { return t("editor.tool.lasso.action"); },
    icon: IconLasso,
    handlers: lasso,
  },
  text: {
    get label() { return t("editor.tool.text"); },
    get action() { return t("editor.tool.text.action"); },
    icon: IconTypography,
    handlers: text,
    palette: "colors",
    defaultColor: "#000000",
    size: { get label() { return t("editor.size.font"); }, min: 16, max: 192, default: 36, presets: [28, 36, 56] },
  },
  math: {
    get label() { return t("editor.tool.math"); },
    get action() { return t("editor.tool.math.action"); },
    icon: IconMathFunction,
    handlers: math,
    palette: "colors",
    defaultColor: "#000000",
    size: { get label() { return t("editor.size.font"); }, min: 16, max: 192, default: 40, presets: [28, 40, 56] },
  },
  tape: {
    get label() { return t("editor.tool.tape"); },
    get action() { return t("editor.tool.tape.action"); },
    icon: IconBandage,
    handlers: tape,
    defaultColor: TAPE_COLORS[0],
    size: { get label() { return t("editor.size.width"); }, min: 8, max: 200, default: 40, presets: [24, 40, 72] },
  },
  laser: {
    get label() { return t("editor.tool.laser"); },
    get action() { return t("editor.tool.laser.action"); },
    icon: IconPointer,
    handlers: laser,
    transient: true,
  },
  study: {
    get label() { return t("editor.tool.study"); },
    get action() { return t("editor.tool.study.action"); },
    icon: IconSchool,
    handlers: study,
    transient: true,
    hidden: true,
  },
} as const satisfies Record<string, ToolDef>;

export type Tool = keyof typeof TOOLS;

export const TOOL_IDS = Object.keys(TOOLS) as Tool[];

/** The tools a user may switch to (not transient ones such as the laser). */
export const SWITCHABLE_TOOLS = TOOL_IDS.filter((id) => !toolDef(id).transient);

/** The tools the toolbar lists as buttons (not the hidden ones). */
export const TOOL_BUTTONS = TOOL_IDS.filter((id) => !toolDef(id).hidden);

export function toolDef(t: Tool): ToolDef {
  return TOOLS[t];
}

export function defaultColors(): Partial<Record<Tool, string>> {
  const out: Partial<Record<Tool, string>> = {};
  for (const id of TOOL_IDS) {
    const c = toolDef(id).defaultColor;
    if (c) out[id] = c;
  }
  return out;
}

export function defaultSizes(): Record<Tool, number> {
  const out = {} as Record<Tool, number>;
  for (const id of TOOL_IDS) out[id] = toolDef(id).size?.default ?? 0;
  return out;
}
