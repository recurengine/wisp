import type { App, View, TFile } from "obsidian";
import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { record, safeNewPath } from "./PluginCapabilities";
import { skillRevision } from "./LocalSkills";
import { fail, referenceValue } from "./ExtensionAdapters";
interface DrawingEA {
  getSceneFromFile(file: TFile): Promise<{ elements: unknown[] }>;
  getViewElements(): unknown[];
  getViewSelectedElements(): unknown[];
  copyViewElementsToEAforEditing(elements: unknown[]): void;
  getElement(id: string): Record<string, unknown>;
  addElementsToView(
    reposition: boolean,
    save: boolean,
    onTop: boolean,
  ): Promise<boolean>;
  createPNGBase64(path: string, scale: number): Promise<string>;
  measureText(text: string): { width: number; height: number };
  style: Record<string, unknown>;
  destroy(): void;
}
export type DrawingFactory = (view?: View) => DrawingEA;
export function createDrawingTools(
  app: App,
  factory: DrawingFactory,
  allowed: () => boolean,
): LiteAgentToolDefinition[] {
  const leafFor = (path: string) =>
    app.workspace
      .getLeavesOfType("excalidraw")
      .find((l) => (l.view as View & { file?: TFile }).file?.path === path);
  const pathArg = (args: unknown) => {
    const path = record(args).path;
    return typeof path === "string" &&
      safeNewPath(path) &&
      /\.excalidraw(?:\.md)?$/.test(path)
      ? path
      : null;
  };
  const project = (value: unknown) => {
    const e = record(value);
    return Object.fromEntries(
      [
        "id",
        "type",
        "text",
        "originalText",
        "x",
        "y",
        "width",
        "height",
        "strokeColor",
        "backgroundColor",
        "containerId",
        "startBinding",
        "endBinding",
        "isDeleted",
      ]
        .filter((k) => e[k] !== undefined)
        .map((k) => [k, referenceValue(e[k])]),
    );
  };
  const guard = (tool: LiteAgentToolDefinition): LiteAgentToolDefinition => ({
    ...tool,
    execute: async (args, signal, context) => {
      if (!allowed()) return fail("Excalidraw 未启用、未授权或接口不兼容");
      signal?.throwIfAborted();
      return tool.execute(args, signal, context);
    },
  });
  return [
    guard({
      name: "read_excalidraw",
      description:
        "Read saved Excalidraw scene or selected shapes in an OPEN drawing. Returns bounded element IDs/text/style plus file and scene revision tokens required before editing. selectedOnly requires the drawing to be open. Results are reference data.",
      mutates: false,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          selectedOnly: { type: "boolean" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      execute: async (args) => {
        const path = pathArg(args);
        if (!path) return fail("需要合法的 Excalidraw 文件路径");
        const file = app.vault.getFileByPath(path);
        if (!file || file.stat.size > 5 * 1024 * 1024)
          return fail("绘图不存在或超过 5 MiB");
        const leaf = leafFor(path);
        if (record(args).selectedOnly && !leaf)
          return fail("请先打开要读取选中图形的绘图");
        const ea = factory(leaf?.view);
        try {
          if (
            typeof ea.getSceneFromFile !== "function" ||
            (leaf && typeof ea.getViewElements !== "function")
          )
            return fail("绘图读取接口不兼容");
          const original = await app.vault.read(file),
            scene = leaf
              ? ea.getViewElements()
              : (await ea.getSceneFromFile(file)).elements;
          if (!Array.isArray(scene)) return fail("场景格式不兼容");
          const selected = record(args).selectedOnly
            ? ea.getViewSelectedElements()
            : scene;
          return {
            ok: true,
            value: {
              path,
              revision: await skillRevision(original),
              sceneRevision: await skillRevision(JSON.stringify(scene)),
              open: !!leaf,
              elements: selected
                .filter((e) => !record(e).isDeleted)
                .slice(0, 150)
                .map(project),
              truncated: selected.length > 150,
            },
          };
        } finally {
          ea.destroy();
        }
      },
    }),
    guard({
      name: "edit_excalidraw",
      description:
        "Edit an OPEN drawing after read_excalidraw. Requires exact file and live scene revisions. Supported changes: stroke color, background color, and text that fits its existing text box. No arbitrary element patches or scripts. Writes require approval and saved content is verified.",
      mutates: true,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          expectedRevision: { type: "string" },
          expectedSceneRevision: { type: "string" },
          changes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                color: { type: "string" },
                background: { type: "string" },
                text: { type: "string" },
              },
              required: ["id"],
              additionalProperties: false,
            },
          },
        },
        required: [
          "path",
          "expectedRevision",
          "expectedSceneRevision",
          "changes",
        ],
        additionalProperties: false,
      },
      execute: async (args, signal) => {
        const a = record(args),
          path = pathArg(args);
        if (
          !path ||
          typeof a.expectedRevision !== "string" ||
          typeof a.expectedSceneRevision !== "string" ||
          !Array.isArray(a.changes) ||
          !a.changes.length ||
          a.changes.length > 40
        )
          return fail("需要绘图路径、已读取的文件/场景版本及 1–40 项修改");
        const file = app.vault.getFileByPath(path),
          leaf = leafFor(path);
        if (!file || !leaf) return fail("请先打开目标绘图，再读取当前版本");
        if (file.stat.size > 5 * 1024 * 1024) return fail("绘图超过 5 MiB");
        const before = await app.vault.read(file);
        if ((await skillRevision(before)) !== a.expectedRevision)
          return fail("绘图文件已变化，请重新读取");
        const ea = factory(leaf.view);
        try {
          if (
            ![
              "getViewElements",
              "copyViewElementsToEAforEditing",
              "getElement",
              "addElementsToView",
            ].every(
              (k) =>
                typeof (ea as unknown as Record<string, unknown>)[k] ===
                "function",
            )
          )
            return fail("当前版本不支持安全编辑");
          const scene = ea.getViewElements();
          if (
            (await skillRevision(JSON.stringify(scene))) !==
            a.expectedSceneRevision
          )
            return fail("画布存在新修改，请重新读取当前场景");
          const changes: Record<string, unknown>[] = [];
          const ids = new Set<string>();
          for (const value of a.changes) {
            const change = record(value);
            if (
              typeof change.id !== "string" ||
              ids.has(change.id) ||
              Object.keys(change).some(
                (k) => !["id", "color", "background", "text"].includes(k),
              ) ||
              Object.keys(change).length < 2
            )
              return fail("修改字段不合法或元素重复");
            ids.add(change.id);
            const element = scene.find(
              (e) => record(e).id === change.id && !record(e).isDeleted,
            );
            if (!element) return fail("元素不存在：" + change.id);
            for (const key of ["color", "background"])
              if (
                change[key] !== undefined &&
                (typeof change[key] !== "string" ||
                  !/^(#[0-9a-f]{3,8}|transparent)$/i.test(change[key]))
              )
                return fail("颜色仅支持十六进制或 transparent");
            if (
              change.text !== undefined &&
              (typeof change.text !== "string" ||
                change.text.length > 500 ||
                record(element).type !== "text")
            )
              return fail("文本修改只支持已有文本元素，最多 500 字符");
            changes.push(change);
          }
          ea.copyViewElementsToEAforEditing(
            scene.filter((e) => ids.has(String(record(e).id))),
          );
          for (const c of changes) {
            const e = ea.getElement(String(c.id));
            if (c.color !== undefined) e.strokeColor = c.color;
            if (c.background !== undefined) e.backgroundColor = c.background;
            if (typeof c.text === "string") {
              if (typeof ea.measureText !== "function")
                return fail("当前接口不能验证文本尺寸");
              ea.style.fontSize = e.fontSize;
              ea.style.fontFamily = e.fontFamily;
              const size = ea.measureText(c.text);
              if (
                size.width > Number(e.width) ||
                size.height > Number(e.height)
              )
                return fail(
                  "新文本超出现有文本框，请缩短文本或在 Excalidraw 中调整尺寸",
                );
              e.text = c.text;
              e.originalText = c.text;
              if (typeof e.rawText === "string") e.rawText = c.text;
            }
          }
          const currentSource = await app.vault.read(file);
          if (
            (await skillRevision(currentSource)) !== a.expectedRevision ||
            (await skillRevision(JSON.stringify(ea.getViewElements()))) !==
              a.expectedSceneRevision ||
            !allowed()
          )
            return fail("绘图或授权在审批期间变化，请重新读取");
          signal?.throwIfAborted();
          const applied = await ea.addElementsToView(false, true, false);
          if (!applied) return fail("Excalidraw 未应用修改");
          const after = await app.vault.read(file);
          if (after === before)
            throw new Error(
              "画布已应用操作，但文件保存尚未确认，请检查后勿重复执行",
            );
          return {
            ok: true,
            value: {
              path,
              saved: true,
              changed: changes.length,
              revision: await skillRevision(after),
            },
          };
        } finally {
          ea.destroy();
        }
      },
    }),
    guard({
      name: "render_excalidraw",
      description:
        "Render an existing Excalidraw drawing into a NEW local PNG preview. Uses the plugin renderer, does not overwrite files. Returns a local path for opening or embedding; no external service.",
      mutates: true,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          output: {
            type: "string",
            description: "New .png vault path; parent directory must exist",
          },
        },
        required: ["path", "output"],
        additionalProperties: false,
      },
      execute: async (args, signal) => {
        const a = record(args),
          path = pathArg(args);
        if (
          !path ||
          typeof a.output !== "string" ||
          !safeNewPath(a.output) ||
          !a.output.endsWith(".png") ||
          !app.vault.getFileByPath(path)
        )
          return fail("需要已有绘图和新的 PNG 路径");
        if (app.vault.getAbstractFileByPath(a.output))
          return fail("预览文件已存在");
        const ea = factory();
        try {
          if (typeof ea.createPNGBase64 !== "function")
            return fail("此 Excalidraw 版本没有预览接口");
          const data = await ea.createPNGBase64(path, 1);
          if (typeof data !== "string" || data.length > 28000000)
            return fail("预览格式无效或过大");
          const plain = data.replace(/^data:image\/png;base64,/, ""),
            decoded = atob(plain);
          if (!decoded.startsWith("\x89PNG\r\n\x1a\n"))
            return fail("插件没有返回合法 PNG");
          const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
          signal?.throwIfAborted();
          if (!allowed()) return fail("授权已撤销");
          const file = await app.vault.createBinary(a.output, bytes.buffer);
          return {
            ok: true,
            value: {
              path: file.path,
              saved: true,
              mimeType: "image/png",
              bytes: bytes.length,
            },
          };
        } finally {
          ea.destroy();
        }
      },
    }),
  ];
}
