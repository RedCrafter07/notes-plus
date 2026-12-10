import { describe, expect, it } from "vitest";
import type { JotNote } from "#lib/tauri/bindings.ts";
import { insertJotAt, takeJot } from "./jotList";

const jot = (id: string): JotNote => ({ id, text: id, done: false, due_at: null, page_ref: null });
const list = [jot("a"), jot("b"), jot("c")];

describe("insertJotAt", () => {
  it("inserts at the index and keeps the others in order", () => {
    expect(insertJotAt(list, 1, jot("x")).map((j) => j.id)).toEqual(["a", "x", "b", "c"]);
    expect(insertJotAt(list, 0, jot("x")).map((j) => j.id)).toEqual(["x", "a", "b", "c"]);
  });

  it("appends past the end and clamps a negative index to the start", () => {
    expect(insertJotAt(list, 9, jot("x")).map((j) => j.id)).toEqual(["a", "b", "c", "x"]);
    expect(insertJotAt(list, -2, jot("x")).map((j) => j.id)).toEqual(["x", "a", "b", "c"]);
  });

  it("does not change the list it was given", () => {
    insertJotAt(list, 1, jot("x"));
    expect(list.map((j) => j.id)).toEqual(["a", "b", "c"]);
  });
});

describe("takeJot", () => {
  it("removes the jot and reports where it was", () => {
    const taken = takeJot(list, "b");
    expect(taken?.list.map((j) => j.id)).toEqual(["a", "c"]);
    expect(taken?.jot.id).toBe("b");
    expect(taken?.index).toBe(1);
  });

  it("is undone by putting the jot back at its index", () => {
    const taken = takeJot(list, "a");
    expect(taken).toBeDefined();
    if (!taken) return;
    expect(insertJotAt(taken.list, taken.index, taken.jot)).toEqual(list);
  });

  it("returns undefined for an id not in the list", () => {
    expect(takeJot(list, "zz")).toBeUndefined();
    expect(takeJot([], "a")).toBeUndefined();
  });
});
