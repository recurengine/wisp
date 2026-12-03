import { type App } from "obsidian";
import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { record, safeNewPath } from "./PluginCapabilities";
export function createWorkspaceTools(
  app: App,
  mobile: boolean,
): LiteAgentToolDefinition[] {
  const tools: LiteAgentToolDefinition[] = [
    {
      name: "create_canvas",
      description:
        "Create a NEW JSON Canvas with text nodes and directed edges. Does not overwrite existing files. Parent directory must exist.",
      mutates: true,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          nodes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                text: { type: "string" },
                x: { type: "number" },
                y: { type: "number" },
              },
              required: ["id", "text"],
            },
          },
          edges: {
            type: "array",
            items: {
              type: "object",
              properties: { from: { type: "string" }, to: { type: "string" } },
              required: ["from", "to"],
            },
          },
        },
        required: ["path", "nodes"],
      },
      execute: async (args, signal) => {
        const a = record(args),
          path = a.path,
          nodes = a.nodes,
          edges = a.edges ?? [];
        if (
          typeof path !== "string" ||
          !safeNewPath(path) ||
          !path.endsWith(".canvas")
        )
          return { ok: false, error: "需要合法的新 .canvas 路径" };
        if (
          !Array.isArray(nodes) ||
          !nodes.length ||
          nodes.length > 50 ||
          !Array.isArray(edges) ||
          edges.length > 100
        )
          return { ok: false, error: "需要 1–50 个节点，最多 100 条连线" };
        const ids = new Set<string>();
        const items = [];
        for (const [i, v] of nodes.entries()) {
          const n = record(v);
          if (
            typeof n.id !== "string" ||
            !n.id ||
            ids.has(n.id) ||
            typeof n.text !== "string" ||
            n.text.length > 10000 ||
            ![n.x ?? 0, n.y ?? 0].every(
              (x) =>
                typeof x === "number" &&
                Number.isFinite(x) &&
                Math.abs(x) < 100000,
            )
          )
            return { ok: false, error: "节点 id、文本或坐标不合法" };
          ids.add(n.id);
          items.push({
            id: n.id,
            type: "text",
            text: n.text,
            x: n.x ?? (i % 3) * 400,
            y: n.y ?? Math.floor(i / 3) * 260,
            width: 320,
            height: 180,
          });
        }
        const links = [];
        for (const [i, v] of edges.entries()) {
          const e = record(v);
          if (
            typeof e.from !== "string" ||
            typeof e.to !== "string" ||
            !ids.has(e.from) ||
            !ids.has(e.to)
          )
            return { ok: false, error: "连线必须引用已有节点" };
          links.push({
            id: `edge-${i}`,
            fromNode: e.from,
            fromSide: "right",
            toNode: e.to,
            toSide: "left",
          });
        }
        signal?.throwIfAborted();
        if (app.vault.getAbstractFileByPath(path))
          return { ok: false, error: "目标文件已存在" };
        const file = await app.vault.create(
          path,
          JSON.stringify({ nodes: items, edges: links }, null, 2),
        );
        return {
          ok: true,
          value: {
            path: file.path,
            saved: true,
            nodes: items.length,
            edges: links.length,
          },
        };
      },
    },
    {
      name: "open_workspace_view",
      description:
        "Open a built-in Obsidian view: graph, localgraph, outline, or backlink. This only opens a view; it does not create or change notes. Requires the corresponding core plugin.",
      mutates: false,
      parameters: {
        type: "object",
        properties: {
          view: {
            type: "string",
            description: "graph, localgraph, outline, backlink",
          },
          path: {
            type: "string",
            description: "Existing note path, required for localgraph",
          },
        },
        required: ["view"],
      },
      execute: async (args, signal) => {
        const a = record(args),
          type = a.view;
        if (
          typeof type !== "string" ||
          !["graph", "localgraph", "outline", "backlink"].includes(type)
        )
          return { ok: false, error: "不支持的视图" };
        const path = typeof a.path === "string" ? a.path : "";
        if (type === "localgraph" && !app.vault.getFileByPath(path))
          return { ok: false, error: "局部关系图需要已有笔记路径" };
        signal?.throwIfAborted();
        const leaf =
          app.workspace.getLeavesOfType(type)[0] ??
          app.workspace.getLeaf("tab");
        await leaf.setViewState({
          type,
          active: true,
          ...(path ? { state: { file: path } } : {}),
        });
        if (leaf.view.getViewType() !== type)
          return {
            ok: false,
            error: "对应核心插件未启用或当前设备不支持此视图",
          };
        await app.workspace.revealLeaf(leaf);
        return {
          ok: true,
          value: { opened: true, view: type, ...(path ? { path } : {}) },
        };
      },
    },
  ];
  if (!mobile)
    tools.push({
      name: "open_note_in_split",
      description: "Desktop only: open an existing note in a new split pane.",
      mutates: false,
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
      execute: async (args, signal) => {
        const p = record(args).path;
        const file = typeof p === "string" ? app.vault.getFileByPath(p) : null;
        if (!file) return { ok: false, error: "笔记不存在" };
        signal?.throwIfAborted();
        const leaf = app.workspace.getLeaf("split");
        await leaf.openFile(file);
        await app.workspace.revealLeaf(leaf);
        return {
          ok: true,
          value: { path: file.path, opened: true, split: true },
        };
      },
    });
  return tools;
}
