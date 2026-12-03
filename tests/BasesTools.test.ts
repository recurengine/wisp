import { it, expect, vi } from "vitest";
vi.mock("obsidian", () => ({
  stringifyYaml: JSON.stringify,
  parseYaml: JSON.parse,
}));
import { createBasesTools } from "../src/skills/BasesTools";
it("creates a bounded native Bases definition and refuses overwrite or formula injection", async () => {
  const files = new Map();
  const app = {
    vault: {
      getAbstractFileByPath: (p) => files.get(p),
      create: async (p, s) => {
        files.set(p, s);
        return { path: p };
      },
    },
  };
  const tool = createBasesTools(app as never).find(
    (t) => t.name === "create_base",
  )!;
  const args = {
    path: "Reading.base",
    folder: "Books",
    tag: "book",
    columns: ["file.name", "note.status"],
  };
  expect((await tool.execute(args)).ok).toBe(true);
  expect(files.get("Reading.base")).toContain("file.inFolder");
  expect((await tool.execute(args)).ok).toBe(false);
  expect(
    (
      await tool.execute({
        ...args,
        path: "Other.base",
        columns: ["eval(code)"],
      })
    ).ok,
  ).toBe(false);
});
it("updates a Bases table with exact-content conflict detection while preserving unrelated configuration", async () => {
  let source = JSON.stringify({
    filters: { and: ['file.hasTag("book")'] },
    formulas: { test: "price * 2" },
    views: [{ type: "table", name: "Old", order: ["file.name"] }],
  });
  const file = { path: "Reading.base", stat: { size: source.length } };
  const app = {
    vault: {
      getFileByPath: () => file,
      read: async () => source,
      process: async (_f, fn) => {
        source = fn(source);
      },
    },
  };
  const tools = createBasesTools(app as never);
  const tool = tools.find((t) => t.name === "update_base")!;
  const original = source;
  expect(
    (
      await tool.execute({
        path: "Reading.base",
        expectedContent: original,
        name: "New",
        columns: ["file.name", "note.status"],
      })
    ).ok,
  ).toBe(true);
  expect(JSON.parse(source).formulas.test).toBe("price * 2");
  expect(
    (
      await tool.execute({
        path: "Reading.base",
        expectedContent: original,
        name: "Conflict",
        columns: ["file.name"],
      })
    ).ok,
  ).toBe(false);
});
