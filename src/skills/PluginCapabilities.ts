import { ExtensionAdapters, type ExtensionId } from "./ExtensionAdapters";
import { QuickAddAdapter } from "./QuickAddAdapter";
import { createDrawingTools, type DrawingFactory } from "./DrawingTools";
import { type App, Platform } from "obsidian";
import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { message } from "./LocalSkills";
interface PluginInfo {
  manifest?: { version?: string; isDesktopOnly?: boolean };
}
interface PluginManager {
  plugins?: Record<string, PluginInfo | undefined>;
  manifests?: Record<string, { version?: string }>;
}
interface EA {
  addLabelToLine?(id: string, label: string): string;
  addText(
    x: number,
    y: number,
    text: string,
    options: { box: boolean; width: number; wrapAt: number },
  ): string;
  connectObjects(
    a: string,
    sideA: null,
    b: string,
    sideB: null,
    format: { endArrowHead: "arrow" },
  ): string;
  create(params: {
    filename: string;
    foldername: string;
    silent: boolean;
  }): Promise<string>;
  destroy(): void;
}
export interface CapabilityStatus {
  id: string;
  name: string;
  description: string;
  status: string;
  enabled: boolean;
  version: string;
  platforms: string;
}
export class PluginCapabilities {
  readonly extensions: ExtensionAdapters;
  readonly quickadd: QuickAddAdapter;
  constructor(
    private readonly app: App,
    private readonly mobile = Platform.isMobile,
  ) {
    this.extensions = new ExtensionAdapters(app, mobile);
    this.quickadd = new QuickAddAdapter(this.extensions);
  }
  // Obsidian does not publish the plugin-manager type. Keep host compatibility access here only.
  private manager(): PluginManager | undefined {
    return (this.app as unknown as { plugins?: PluginManager }).plugins;
  }
  private eaFactory():
    | { getAPI: (view?: import("obsidian").View) => EA }
    | undefined {
    return (
      globalThis as unknown as {
        ExcalidrawAutomate?: { getAPI: (view?: import("obsidian").View) => EA };
      }
    ).ExcalidrawAutomate;
  }
  private enabled(): boolean {
    return (
      this.app.loadLocalStorage("deepdian.capability.excalidraw.v1") === true
    );
  }
  setEnabled(enabled: boolean, id = "excalidraw"): void {
    if (id !== "excalidraw") {
      this.extensions.setEnabled(id as ExtensionId, enabled);
      return;
    }
    this.app.saveLocalStorage("deepdian.capability.excalidraw.v1", enabled);
  }
  status(): CapabilityStatus {
    const manager = this.manager(),
      plugin = manager?.plugins?.["obsidian-excalidraw-plugin"];
    const manifest =
      plugin?.manifest ?? manager?.manifests?.["obsidian-excalidraw-plugin"];
    const version = manifest?.version ?? "",
      enabled = this.enabled();
    let status = "可用";
    if (!manifest) status = "未安装 Excalidraw";
    else if (!plugin) status = "Excalidraw 未启用";
    else if (this.mobile && plugin.manifest?.isDesktopOnly)
      status = "当前插件版本仅支持桌面端";
    else if (!/^2\./.test(version) || Number(version.split(".")[1]) < 26)
      status = "需要 Excalidraw 2.26.x–2.x";
    else if (typeof this.eaFactory()?.getAPI !== "function")
      status = "插件接口不兼容";
    else if (!enabled) status = "未授权";
    return {
      id: "excalidraw",
      name: "Excalidraw 绘图",
      description:
        "创建和读取绘图、读取选中图形、导出 PNG，按版本校验修改颜色和文本；不向外部发送内容。",
      status,
      enabled,
      version,
      platforms: "桌面端 / 手机端（需兼容的 Excalidraw）",
    };
  }
  compatiblePlugins(): string[] {
    return [
      ...(this.status().status === "可用"
        ? ["obsidian-excalidraw-plugin"]
        : []),
      ...this.extensions.compatiblePlugins(),
    ];
  }
  statuses(): CapabilityStatus[] {
    return [this.status(), ...this.extensions.statuses()];
  }
  availableToolNames(): string[] {
    return [
      ...(this.status().status === "可用"
        ? [
            "create_excalidraw",
            "read_excalidraw",
            "edit_excalidraw",
            "render_excalidraw",
          ]
        : []),
      ...this.extensions.availableToolNames(),
    ];
  }
  tools(): LiteAgentToolDefinition[] {
    const extended = [
      ...this.extensions.tools(),
      ...this.quickadd.tools(),
      ...createDrawingTools(
        this.app,
        ((view?: import("obsidian").View) =>
          this.eaFactory()!.getAPI(view)) as unknown as DrawingFactory,
        () => this.status().status === "可用",
      ),
    ];
    return [
      {
        name: "create_excalidraw",
        description:
          "Create and verify a NEW Excalidraw drawing using the installed plugin. Requires on-device authorization. Up to 30 labeled nodes and 60 edges. Coordinates optional. Does not edit existing drawings.",
        mutates: true,
        parameters: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description:
                "New vault-relative path ending .excalidraw.md; parent folder must exist.",
            },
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
                properties: {
                  from: { type: "string" },
                  to: { type: "string" },
                  label: {
                    type: "string",
                    description: "Optional short relationship label",
                  },
                },
                required: ["from", "to"],
              },
            },
          },
          required: ["path", "nodes"],
          additionalProperties: false,
        },
        execute: async (args, signal) => {
          const status = this.status();
          if (status.status !== "可用")
            return { ok: false, error: status.status };
          const data = record(args),
            path = data.path;
          if (
            typeof path !== "string" ||
            !safeNewPath(path) ||
            !path.endsWith(".excalidraw.md")
          )
            return {
              ok: false,
              error: "需要合法的 .excalidraw.md 仓库相对路径",
            };
          if (this.app.vault.getAbstractFileByPath(path))
            return { ok: false, error: "目标文件已存在，请使用新文件名" };
          const slash = path.lastIndexOf("/"),
            folder = slash < 0 ? "" : path.slice(0, slash),
            filename = path.slice(slash + 1);
          if (folder && !this.app.vault.getAbstractFileByPath(folder))
            return { ok: false, error: "目标目录不存在，请先创建目录" };
          const nodes = data.nodes,
            edges = data.edges ?? [];
          if (
            !Array.isArray(nodes) ||
            nodes.length < 1 ||
            nodes.length > 30 ||
            !Array.isArray(edges) ||
            edges.length > 60
          )
            return { ok: false, error: "需要 1–30 个节点，最多 60 条连线" };
          const seen = new Set<string>();
          for (const value of nodes) {
            const node = record(value);
            if (
              typeof node.id !== "string" ||
              !node.id ||
              seen.has(node.id) ||
              typeof node.text !== "string" ||
              !node.text.trim() ||
              node.text.length > 500 ||
              ![node.x ?? 0, node.y ?? 0].every(
                (v) =>
                  typeof v === "number" &&
                  Number.isFinite(v) &&
                  Math.abs(v) < 100000,
              )
            )
              return { ok: false, error: "节点 id、文本或坐标不合法" };
            seen.add(node.id);
          }
          for (const value of edges) {
            const edge = record(value);
            if (
              typeof edge.from !== "string" ||
              typeof edge.to !== "string" ||
              !seen.has(edge.from) ||
              !seen.has(edge.to) ||
              (edge.label !== undefined &&
                (typeof edge.label !== "string" || edge.label.length > 200))
            )
              return { ok: false, error: "连线必须引用已有节点" };
          }
          signal?.throwIfAborted();
          let ea: EA | undefined;
          try {
            ea = this.eaFactory()!.getAPI();
            if (
              !ea ||
              !["addText", "connectObjects", "create", "destroy"].every(
                (k) =>
                  typeof (ea as unknown as Record<string, unknown>)[k] ===
                  "function",
              )
            )
              return { ok: false, error: "ExcalidrawAutomate 接口不兼容" };
            const ids = new Map<string, string>();
            nodes.forEach((v, i) => {
              const n = record(v);
              ids.set(
                n.id as string,
                ea!.addText(
                  (n.x as number | undefined) ?? (i % 3) * 340,
                  (n.y as number | undefined) ?? Math.floor(i / 3) * 200,
                  n.text as string,
                  { box: true, width: 260, wrapAt: 28 },
                ),
              );
            });
            for (const v of edges) {
              const e = record(v);
              if (e.label && typeof ea.addLabelToLine !== "function")
                return { ok: false, error: "此版本不支持连线标签" };
              const arrow = ea.connectObjects(
                ids.get(e.from as string)!,
                null,
                ids.get(e.to as string)!,
                null,
                { endArrowHead: "arrow" },
              );
              if (typeof e.label === "string" && e.label)
                ea.addLabelToLine!(arrow, e.label);
            }
            signal?.throwIfAborted();
            if (this.status().status !== "可用")
              return { ok: false, error: "插件已停用或授权已撤销" };
            const created = await ea.create({
              filename,
              foldername: folder || "/",
              silent: true,
            });
            const file =
              typeof created === "string" && safeNewPath(created)
                ? this.app.vault.getFileByPath(created)
                : null;
            if (!file || file.stat.size === 0)
              return {
                ok: false,
                error: "插件未返回已保存的绘图文件，请检查仓库后重试",
              };
            return {
              ok: true,
              value: {
                path: file.path,
                nodes: nodes.length,
                edges: edges.length,
                saved: true,
              },
            };
          } catch (error) {
            throw new Error(`绘图结果需检查：${message(error)}`);
          } finally {
            ea?.destroy?.();
          }
        },
      },
      ...extended,
    ];
  }
}
export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
export function safeNewPath(path: string): boolean {
  return (
    !!path &&
    path.length < 500 &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !path.includes(":") &&
    !/[\x00-\x1f]/.test(path) &&
    path.split("/").every((p) => !!p && !p.startsWith(".") && p !== "..")
  );
}
