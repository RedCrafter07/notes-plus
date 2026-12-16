import type { Message } from "../messages.ts";
import type { library as enLibrary } from "../en/library.ts";

/** German strings of one area; a missing key is a type error. */
export const library: Record<keyof typeof enLibrary, Message> = {

};
