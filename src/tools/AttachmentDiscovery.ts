import { TFile, type App } from "obsidian";
import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { ordinaryVaultPath } from "./FileOperations";
const images = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "heic", "heif", "tif", "tiff"]);
const integer = (value: unknown, fallback: number, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.trunc(value))) : fallback;
export function createAttachmentDiscoveryTools(app: App): LiteAgentToolDefinition[] {
  return [{
    name: "list_files",
    description: "List ordinary Vault files including images and attachments, not just Markdown. folder='/' lists root files; recursive defaults false. Continue with next_offset until null before claiming a complete inventory. Read-only.",
    parameters: { type: "object", properties: { folder: { type: "string" }, recursive: { type: "boolean" }, images_only: { type: "boolean" }, offset: { type: "integer" }, limit: { type: "integer" } }, additionalProperties: false },
    mutates: false,
    async execute(args, signal) {
      signal?.throwIfAborted();
      const input = args as { folder?: unknown; recursive?: boolean; images_only?: boolean; offset?: number; limit?: number };
      const root = input.folder === undefined || input.folder === "" || input.folder === "/" || input.folder === ".";
      const folder = root ? "" : ordinaryVaultPath(input.folder);
      if (folder === null) return { ok: false, error: "Folder must stay inside the ordinary Vault" };
      const candidates = app.vault.getFiles().filter(file => {
        if (!ordinaryVaultPath(file.path)) return false;
        const parent = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
        return (input.recursive ? !folder || file.path.startsWith(`${folder}/`) : parent === folder) && (!input.images_only || images.has(file.extension.toLowerCase()));
      }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      const offset = integer(input.offset, 0, Number.MAX_SAFE_INTEGER), limit = Math.max(1, integer(input.limit, 100, 500));
      return { ok: true, value: { files: candidates.slice(offset, offset + limit).map(f => ({ path: f.path, size: f.stat.size, extension: f.extension })), total: candidates.length, next_offset: offset + limit < candidates.length ? offset + limit : null } };
    }
  }, {
    name: "get_file_references",
    description: "Find Markdown notes referencing an exact Vault file using Obsidian resolved links (including image embeds). Returns cache_complete; when false, do not conclude the file is unreferenced or move it automatically. References are paginated. Read-only.",
    parameters: { type: "object", properties: { path: { type: "string" }, offset: { type: "integer" }, limit: { type: "integer" } }, required: ["path"], additionalProperties: false },
    mutates: false,
    async execute(args, signal) {
      signal?.throwIfAborted();
      const input = args as { path?: unknown; offset?: number; limit?: number }, path = ordinaryVaultPath(input.path);
      if (!path || !(app.vault.getAbstractFileByPath(path) instanceof TFile)) return { ok: false, error: "File must exist inside the ordinary Vault" };
      let complete = true;
      const references: { path: string; count: number }[] = [];
      for (const note of app.vault.getMarkdownFiles()) {
        signal?.throwIfAborted();
        if (!ordinaryVaultPath(note.path)) continue;
        const cache = app.metadataCache.getFileCache(note);
        if (!cache || ((cache.links?.length || cache.embeds?.length) && !app.metadataCache.resolvedLinks[note.path])) complete = false;
        const count = app.metadataCache.resolvedLinks[note.path]?.[path];
        if (count > 0) references.push({ path: note.path, count });
      }
      references.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      const offset = integer(input.offset, 0, Number.MAX_SAFE_INTEGER), limit = Math.max(1, integer(input.limit, 100, 500));
      return { ok: true, value: { path, references: references.slice(offset, offset + limit), total: references.length, cache_complete: complete, next_offset: offset + limit < references.length ? offset + limit : null } };
    }
  }];
}
