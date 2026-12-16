import type { Message } from "../messages.ts";
import type { shell as enShell } from "../en/shell.ts";

/** German strings of one area; a missing key is a type error. */
export const shell: Record<keyof typeof enShell, Message> = {

};
