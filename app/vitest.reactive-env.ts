// The reactive project's environment: Node, with modules compiled as for the
// browser (Svelte's client output, where $derived and $effect run). See
// vitest.config.ts and docs/agents/tooling.md.
export default {
  name: "reactive-node",
  viteEnvironment: "client",
  setup() {
    return { teardown() {} };
  },
};
