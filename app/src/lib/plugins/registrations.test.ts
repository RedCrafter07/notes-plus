import { describe, expect, it } from "vitest";
import { ownedBy, pluginIdPrefix, registrationName } from "./registrations";

const items = [
  { id: "app.new-page", label: "New page" },
  { id: "plugin:demo:stamp", label: "Stamp" },
  { id: "plugin:demo:unlabelled" },
  { id: "plugin:demo-two:stamp", label: "Other stamp" },
  { id: "plugin:demo:x", label: "" },
];

describe("ownedBy", () => {
  it("keeps only the items under the plugin's own prefix", () => {
    expect(ownedBy(items, "demo").map((i) => i.id)).toEqual([
      "plugin:demo:stamp",
      "plugin:demo:unlabelled",
      "plugin:demo:x",
    ]);
  });

  it("does not match a plugin whose id only starts the same way", () => {
    // "demo-two" must not be taken for "demo" (the colon ends the id).
    expect(ownedBy(items, "demo-two").map((i) => i.id)).toEqual(["plugin:demo-two:stamp"]);
  });

  it("finds nothing for a plugin that registered nothing", () => {
    expect(ownedBy(items, "absent")).toEqual([]);
  });
});

describe("registrationName", () => {
  it("shows the label", () => {
    expect(registrationName({ id: "plugin:demo:stamp", label: "Stamp" }, "demo")).toBe("Stamp");
  });

  it("reads a label given as a getter", () => {
    expect(registrationName({ id: "plugin:demo:stamp", label: () => "Stamp now" }, "demo")).toBe("Stamp now");
  });

  it("falls back to the id without the prefix when there is no label", () => {
    expect(registrationName({ id: "plugin:demo:unlabelled" }, "demo")).toBe("unlabelled");
    expect(registrationName({ id: "plugin:demo:stamp", label: "" }, "demo")).toBe("stamp");
  });
});

describe("pluginIdPrefix", () => {
  it("ends with a colon so ids cannot run into each other", () => {
    expect(pluginIdPrefix("demo")).toBe("plugin:demo:");
  });
});
