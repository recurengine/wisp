import { it, expect, vi, afterEach } from "vitest";
import { PluginCapabilities } from "../src/skills/PluginCapabilities";
import { createWorkspaceTools } from "../src/skills/WorkspaceTools";
afterEach(() => {
  vi.unstubAllGlobals();
});
function fixture() {
  const local = new Map(),
    files = new Map();
  const ea = {
    addText: vi.fn((_x, _y, text) => text),
    connectObjects: vi.fn(),
    create: vi.fn(async ({ filename }) => {
      files.set(filename, { path: filename, stat: { size: 100 } });
      return filename;
    }),
    destroy: vi.fn(),
  };
  vi.stubGlobal("ExcalidrawAutomate", { getAPI: () => ea });
  const app = {
    plugins: {
      manifests: { "obsidian-excalidraw-plugin": { version: "2.26.4" } },
      plugins: {
        "obsidian-excalidraw-plugin": { manifest: { version: "2.26.4" } },
      },
    },
    loadLocalStorage: (k: string) => local.get(k),
    saveLocalStorage: (k: string, v: unknown) => local.set(k, v),
    vault: {
      getAbstractFileByPath: (p: string) => files.get(p),
      getFileByPath: (p: string) => files.get(p),
      create: vi.fn(async (p: string, content: string) => {
        if (files.has(p)) throw Error("exists");
        const f = { path: p, stat: { size: content.length } };
        files.set(p, f);
        return f;
      }),
    },
  };
  return {
    app,
    ea,
    files,
    capabilities: new PluginCapabilities(app as never, true),
  };
}
it("detects compatible plugin but needs explicit device authorization", async () => {
  const { capabilities, ea } = fixture();
  expect(capabilities.status().status).toBe("未授权");
  const result = await capabilities
    .tools()[0]
    .execute({ path: "x.excalidraw.md", nodes: [{ id: "a", text: "A" }] });
  expect(result.ok).toBe(false);
  expect(ea.create).not.toHaveBeenCalled();
  capabilities.setEnabled(true);
  expect(capabilities.compatiblePlugins()).toEqual([
    "obsidian-excalidraw-plugin",
  ]);
});
it("creates a real saved result, binds edges and disposes the isolated workbench", async () => {
  const { capabilities, ea } = fixture();
  capabilities.setEnabled(true);
  const result = await capabilities.tools()[0].execute({
    path: "x.excalidraw.md",
    nodes: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
    ],
    edges: [{ from: "a", to: "b" }],
  });
  expect(result).toMatchObject({
    ok: true,
    value: { saved: true, path: "x.excalidraw.md" },
  });
  expect(ea.connectObjects).toHaveBeenCalledWith("A", null, "B", null, {
    endArrowHead: "arrow",
  });
  expect(ea.destroy).toHaveBeenCalledOnce();
});
it("rejects disabled plugins, incompatible versions and malformed nodes without writes", async () => {
  const { app, capabilities, ea } = fixture();
  capabilities.setEnabled(true);
  app.plugins.plugins = {};
  expect(capabilities.status().status).toContain("未启用");
  app.plugins.plugins = {
    "obsidian-excalidraw-plugin": { manifest: { version: "3.0.0" } },
  };
  expect(capabilities.status().status).toContain("需要");
  app.plugins.plugins = {
    "obsidian-excalidraw-plugin": { manifest: { version: "2.26.4" } },
  };
  expect(
    (
      await capabilities
        .tools()[0]
        .execute({ path: "../x.excalidraw.md", nodes: [] })
    ).ok,
  ).toBe(false);
  expect(ea.create).not.toHaveBeenCalled();
});
it("does not report success if a plugin opens a view but saves no file", async () => {
  const { capabilities, ea } = fixture();
  capabilities.setEnabled(true);
  ea.create.mockImplementation(async () => "missing.excalidraw.md");
  const result = await capabilities
    .tools()[0]
    .execute({ path: "x.excalidraw.md", nodes: [{ id: "a", text: "A" }] });
  expect(result.ok).toBe(false);
  expect(ea.destroy).toHaveBeenCalledOnce();
});
it("separates desktop split support and creates portable Canvas files without overwrite", async () => {
  const { app, files } = fixture();
  expect(
    createWorkspaceTools(app as never, true).some(
      (t) => t.name === "open_note_in_split",
    ),
  ).toBe(false);
  expect(
    createWorkspaceTools(app as never, false).some(
      (t) => t.name === "open_note_in_split",
    ),
  ).toBe(true);
  const canvas = createWorkspaceTools(app as never, true).find(
    (t) => t.name === "create_canvas",
  )!;
  const args = { path: "test.canvas", nodes: [{ id: "a", text: "Hello" }] };
  expect((await canvas.execute(args)).ok).toBe(true);
  expect(files.has("test.canvas")).toBe(true);
  expect((await canvas.execute(args)).ok).toBe(false);
  expect((await canvas.execute({ ...args, path: "../x.canvas" })).ok).toBe(
    false,
  );
});
it("passes an explicit root folder instead of the plugin default when root is requested", async () => {
  const { capabilities, ea } = fixture();
  capabilities.setEnabled(true);
  await capabilities
    .tools()[0]
    .execute({ path: "Root.excalidraw.md", nodes: [{ id: "a", text: "A" }] });
  expect(ea.create).toHaveBeenCalledWith(
    expect.objectContaining({ foldername: "/" }),
  );
});
it("creates labeled edges through the public Excalidraw API", async () => {
  const { capabilities, ea } = fixture();
  capabilities.setEnabled(true);
  ea.connectObjects.mockReturnValue("arrow");
  ea.addLabelToLine = vi.fn();
  const result = await capabilities.tools()[0].execute({
    path: "Labels.excalidraw.md",
    nodes: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
    ],
    edges: [{ from: "a", to: "b", label: "依赖" }],
  });
  expect(result.ok).toBe(true);
  expect(ea.addLabelToLine).toHaveBeenCalledWith("arrow", "依赖");
});
