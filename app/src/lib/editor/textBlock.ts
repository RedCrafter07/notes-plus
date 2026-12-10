import type { TextAlign, TextRun } from "#lib/tauri/bindings.ts";
import { newId, type TextBlock } from "./blocks";

/** A text box as the text editor commits it. */
export interface TextBoxEdit {
  x: number;
  y: number;
  width: number;
  text: string;
  fontSize: number;
  color: string;
  rotation?: number;
  fontFamily?: string;
  align?: TextAlign;
  runs?: TextRun[];
}

/**
 * The block an edit stores, with a new id (blocks never change in place).
 * Editing a linked box keeps its link: the link is what the box is for, and
 * the text is only what it says.
 */
export function textBlockFromEdit(edit: TextBoxEdit, original?: TextBlock): TextBlock {
  return {
    type: "Text",
    id: newId(),
    x: edit.x,
    y: edit.y,
    width: edit.width,
    text: edit.text,
    font_size: edit.fontSize,
    color: edit.color,
    ...(edit.rotation ? { rotation: edit.rotation } : {}),
    ...(edit.fontFamily ? { font_family: edit.fontFamily } : {}),
    ...(edit.align ? { align: edit.align } : {}),
    ...(edit.runs ? { runs: edit.runs } : {}),
    ...(original?.link ? { link: original.link } : {}),
  };
}
