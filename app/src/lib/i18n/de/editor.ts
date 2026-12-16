import type { Message } from "../messages.ts";
import type { editor as enEditor } from "../en/editor.ts";

/** German strings of one area; a missing key is a type error. */
export const editor: Record<keyof typeof enEditor, Message> = {

};
