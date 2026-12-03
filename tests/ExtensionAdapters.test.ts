import { describe, it, expect, vi } from "vitest";
import { ExtensionAdapters } from "../src/skills/ExtensionAdapters";
function setup() {
  const local = new Map();
  let note = "- [ ] Repeat 🔁 every day\nOther";
  const file = { path: "Tasks.md", stat: { size: note.length } };
  const nav = {
    getVersion: () => "2.0.0",
    isStorageReady: () => true,
    navigation: {
      reveal: vi.fn(async () => true),
      navigateToFolder: vi.fn(async () => true),
      navigateToTag: vi.fn(async () => true),
    },
    selection: {
      getCurrent: () => ({ files: [file], focused: file }),
      getNavItem: () => ({ type: "tag", tag: "work" }),
    },
    metadata: {
      pin: vi.fn(async () => {}),
      unpin: vi.fn(async () => {}),
      isPinned: vi.fn(() => true),
    },
  };
  const tasks = {
    queryTasks: vi.fn(() => [
      {
        path: "Tasks.md",
        lineNumber: 0,
        originalMarkdown: "- [ ] Repeat 🔁 every day",
        description: "Repeat",
        status: { symbol: " " },
      },
    ]),
    executeToggleTaskDoneCommand: vi.fn(
      () => "- [x] Repeat\n- [ ] Repeat tomorrow",
    ),
  };
  const plugins = {
    dataview: {
      manifest: { version: "0.5.70" },
      api: {
        pages: vi.fn(() => [
          {
            file: { path: "Books/A.md", name: "A", tags: ["#book"] },
            status: "reading",
          },
          { file: { path: "Books/B.md" }, status: "done" },
        ]),
      },
    },
    "obsidian-tasks-plugin": { manifest: { version: "8.7.0" }, apiV1: tasks },
    "notebook-navigator": { manifest: { version: "3.5.3" }, api: nav },
  };
  const app = {
    plugins: { plugins, manifests: {} },
    loadLocalStorage: (k: string) => local.get(k),
    saveLocalStorage: (k: string, v: unknown) => local.set(k, v),
    vault: {
      getFileByPath: (p: string) => (p === "Tasks.md" ? file : null),
      getAbstractFileByPath: (p: string) => (p === "Tasks.md" ? file : null),
      read: async () => note,
      process: async (_f, fn) => {
        note = fn(note);
      },
    },
  };
  const adapters = new ExtensionAdapters(app as never, true);
  return {
    adapters,
    app,
    tasks,
    nav,
    getNote: () => note,
    setNote: (s: string) => {
      note = s;
    },
  };
}
describe("third-party adapter boundary", () => {
  it("requires independent authorization and rechecks a plugin disabled during a run", async () => {
    const { adapters, app } = setup();
    const tool = adapters.tools().find((t) => t.name === "query_dataview")!;
    expect((await tool.execute({})).ok).toBe(false);
    adapters.setEnabled("dataview", true);
    expect((await tool.execute({})).ok).toBe(true);
    delete app.plugins.plugins.dataview;
    expect((await tool.execute({})).ok).toBe(false);
  });
  it("queries metadata with bounded structured filters, never executes supplied JS", async () => {
    const { adapters, app } = setup();
    adapters.setEnabled("dataview", true);
    const tool = adapters.tools().find((t) => t.name === "query_dataview")!;
    const r = await tool.execute({
      folder: "Books",
      property: "status",
      equals: "reading",
      fields: ["status"],
      limit: 1,
    });
    expect(r).toMatchObject({
      ok: true,
      value: {
        rows: [{ path: "Books/A.md", properties: { status: "reading" } }],
      },
    });
    expect(app.plugins.plugins.dataview.api.pages).toHaveBeenCalledWith(
      '"Books"',
    );
    expect((await tool.execute({ query: 'dv.io.load("secret")' })).ok).toBe(
      false,
    );
  });
  it("preserves generated recurring task lines and refuses changed source lines", async () => {
    const { adapters, getNote, setNote } = setup();
    adapters.setEnabled("tasks", true);
    const tool = adapters.tools().find((t) => t.name === "toggle_tasks_task")!;
    const args = {
      path: "Tasks.md",
      line: 0,
      expectedLine: "- [ ] Repeat 🔁 every day",
    };
    expect((await tool.execute(args)).ok).toBe(true);
    expect(getNote()).toBe("- [x] Repeat\n- [ ] Repeat tomorrow\nOther");
    setNote("changed\nOther");
    expect((await tool.execute(args)).ok).toBe(false);
    expect(getNote()).toBe("changed\nOther");
  });
  it("builds Tasks queries from known fields and rejects raw scripting", async () => {
    const { adapters, tasks } = setup();
    adapters.setEnabled("tasks", true);
    const tool = adapters.tools().find((t) => t.name === "query_tasks")!;
    expect(
      (await tool.execute({ status: "not_done", due: "today", limit: 5 })).ok,
    ).toBe(true);
    expect(tasks.queryTasks.mock.calls[0][0]).toContain("due on today");
    expect(
      (await tool.execute({ filter: "filter by function task.file" })).ok,
    ).toBe(false);
  });
  it("reports real navigator selection and does not claim unsuccessful navigation", async () => {
    const { adapters, nav } = setup();
    adapters.setEnabled("navigator", true);
    expect(
      await adapters
        .tools()
        .find((t) => t.name === "get_navigator_selection")!
        .execute({}),
    ).toMatchObject({ ok: true, value: { files: ["Tasks.md"] } });
    nav.navigation.reveal.mockResolvedValue(false);
    expect(
      (
        await adapters
          .tools()
          .find((t) => t.name === "navigate_notebook")!
          .execute({ kind: "file", target: "Tasks.md" })
      ).ok,
    ).toBe(false);
  });
});
it("reads DQL blocks from notes while skipping DataviewJS entirely", async () => {
  const { adapters, app, setNote } = setup();
  adapters.setEnabled("dataview", true);
  setNote(
    '```dataview\nLIST FROM "Books"\n```\n```dataviewjs\nthrow Error("never")\n```',
  );
  const query = vi.fn(async () => ({
    successful: true,
    value: { type: "list", values: ["Books/A.md"] },
  }));
  app.plugins.plugins.dataview.api.query = query;
  const result = await adapters
    .tools()
    .find((t) => t.name === "read_dataview_results")!
    .execute({ path: "Tasks.md" });
  expect(result).toMatchObject({
    ok: true,
    value: { skippedJavascript: 1, blocks: [{ type: "list" }] },
  });
  expect(query).toHaveBeenCalledOnce();
  expect(query.mock.calls[0][0]).toContain("LIMIT 50");
});
it("rechecks Tasks authorization inside the real runtime after approval", async () => {
  const { adapters, getNote } = setup();
  adapters.setEnabled("tasks", true);
  const { LiteAgentRuntime } = await import("../src/core/LiteAgentRuntime");
  const { LiteAgentToolRegistry } = await import(
    "../src/core/LiteAgentToolRegistry"
  );
  const registry = new LiteAgentToolRegistry();
  registry.registerAll(adapters.tools());
  let turn = 0;
  const provider = {
    async *stream() {
      if (turn++ === 0)
        yield {
          type: "tool_call" as const,
          id: "t",
          name: "toggle_tasks_task",
          arguments: {
            path: "Tasks.md",
            line: 0,
            expectedLine: "- [ ] Repeat 🔁 every day",
          },
        };
      else yield { type: "text" as const, text: "权限已撤销" };
    },
  };
  for await (const _ of new LiteAgentRuntime(provider, registry).run(
    "完成任务",
    {
      approveTool: async () => {
        adapters.setEnabled("tasks", false);
        return true;
      },
    },
  )) {
  }
  expect(getNote()).toBe("- [ ] Repeat 🔁 every day\nOther");
});
