import { stringifyYaml, parseYaml, type App } from "obsidian";
import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { record, safeNewPath } from "./PluginCapabilities";
import { fail } from "./ExtensionAdapters";
export function createBasesTools(app: App): LiteAgentToolDefinition[] {
  return [
    {
      name: "create_base",
      description:
        "Create a NEW native Obsidian .base table definition using structured folder/tag filters and property columns. Does not execute arbitrary formulas, overwrite existing files, or return computed Bases results. Open the .base file to view results.",
      mutates: true,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          name: { type: "string" },
          folder: { type: "string" },
          tag: { type: "string" },
          columns: { type: "array", items: { type: "string" } },
        },
        required: ["path", "columns"],
        additionalProperties: false,
      },
      execute: async (args, signal) => {
        const a = record(args);
        if (
          typeof a.path !== "string" ||
          !safeNewPath(a.path) ||
          !a.path.endsWith(".base") ||
          !Array.isArray(a.columns) ||
          !a.columns.length ||
          a.columns.length > 12 ||
          a.columns.some(
            (c) =>
              typeof c !== "string" ||
              !/^(file|note)\.[\p{L}\p{N}_-]{1,80}$/u.test(c),
          )
        )
          return fail("需要新的 .base 路径和最多 12 个 file./note. 属性列");
        const filters: string[] = [];
        if (a.folder !== undefined) {
          if (typeof a.folder !== "string" || !safeNewPath(a.folder))
            return fail("目录不合法");
          filters.push(`file.inFolder(${JSON.stringify(a.folder)})`);
        }
        if (a.tag !== undefined) {
          if (typeof a.tag !== "string" || !/^#?[\p{L}\p{N}_/-]+$/u.test(a.tag))
            return fail("标签不合法");
          filters.push(
            `file.hasTag(${JSON.stringify(a.tag.replace(/^#/, ""))})`,
          );
        }
        if (
          a.name !== undefined &&
          (typeof a.name !== "string" || a.name.length > 100)
        )
          return fail("视图名称过长");
        signal?.throwIfAborted();
        if (app.vault.getAbstractFileByPath(a.path))
          return fail("文件已存在，请使用新名称");
        const source = stringifyYaml({
          ...(filters.length ? { filters: { and: filters } } : {}),
          views: [
            { type: "table", name: a.name ?? "笔记表格", order: a.columns },
          ],
        });
        const file = await app.vault.create(a.path, source);
        return {
          ok: true,
          value: { path: file.path, saved: true, definition_only: true },
        };
      },
    },
    {
      name: "read_base",
      description:
        "Read a native .base YAML definition as reference material. This returns configuration, not evaluated table results.",
      mutates: false,
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
      execute: async (args) => {
        const p = record(args).path;
        if (typeof p !== "string" || !safeNewPath(p) || !p.endsWith(".base"))
          return fail("需要 .base 路径");
        const f = app.vault.getFileByPath(p);
        if (!f || f.stat.size > 65536) return fail("文件不存在或超过 64 KiB");
        const content = await app.vault.read(f);
        parseYaml(content);
        return {
          ok: true,
          value: {
            path: p,
            content,
            definition_only: true,
            reference_only: true,
          },
        };
      },
    },
    {
      name: "update_base",
      description:
        "Update the first table view in an existing Bases definition with exact expectedContent from read_base. Changes only its name/order; preserves filters, formulas and other views. Requires approval.",
      mutates: true,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          expectedContent: { type: "string" },
          name: { type: "string" },
          columns: { type: "array", items: { type: "string" } },
        },
        required: ["path", "expectedContent", "columns"],
        additionalProperties: false,
      },
      execute: async (args, signal) => {
        const a = record(args);
        if (
          typeof a.path !== "string" ||
          !safeNewPath(a.path) ||
          !a.path.endsWith(".base") ||
          typeof a.expectedContent !== "string" ||
          a.expectedContent.length > 65536 ||
          !Array.isArray(a.columns) ||
          !a.columns.length ||
          a.columns.length > 12 ||
          a.columns.some(
            (c) =>
              typeof c !== "string" ||
              !/^(file|note)\.[\p{L}\p{N}_-]{1,80}$/u.test(c),
          ) ||
          (a.name !== undefined &&
            (typeof a.name !== "string" || a.name.length > 100))
        )
          return fail("需要合法路径、原内容和属性列");
        const file = app.vault.getFileByPath(a.path);
        if (!file || file.stat.size > 65536) return fail("文件不存在或过大");
        const config: unknown = parseYaml(a.expectedContent),
          base = record(config);
        if (!Array.isArray(base.views)) return fail("缺少表格视图");
        const views = base.views.map((v) => ({ ...record(v) })),
          index = views.findIndex((v) => v.type === "table");
        if (index < 0) return fail("未找到可修改的 table 视图");
        views[index] = {
          ...views[index],
          order: a.columns,
          ...(a.name !== undefined ? { name: a.name } : {}),
        };
        const next = stringifyYaml({ ...base, views });
        let changed = false;
        signal?.throwIfAborted();
        await app.vault.process(file, (current) => {
          signal?.throwIfAborted();
          if (current !== a.expectedContent) return current;
          changed = true;
          return next;
        });
        return changed
          ? {
              ok: true,
              value: { path: file.path, saved: true, definition_only: true },
            }
          : fail("文件已变化，请重新读取，不覆盖外部编辑");
      },
    },
  ];
}
