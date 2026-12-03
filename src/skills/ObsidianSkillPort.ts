import { TFile, type App } from "obsidian";
import type { SkillPort } from "./LocalSkills";
export function createSkillPort(app: App): SkillPort {
  return {
    list: () => Promise.resolve(app.vault.getFiles().map((f) => f.path)),
    read: async (path) => {
      const file = app.vault.getFileByPath(path);
      if (!file) throw new Error("技能文件不存在");
      if (file.stat.size > 65536) throw new Error("文件不能超过 64 KiB");
      return app.vault.read(file);
    },
    write: async (path, content, expected) => {
      const file = app.vault.getAbstractFileByPath(path);
      if (expected !== null) {
        if (!(file instanceof TFile)) throw new Error("内容已变化，请重新预览");
        await app.vault.process(file, (current) => {
          if (current !== expected) throw new Error("内容已变化，请重新预览");
          return content;
        });
      } else {
        if (file) throw new Error("内容已变化，请重新预览");
        const parts = path.split("/");
        parts.pop();
        let folder = "";
        for (const part of parts) {
          folder = folder ? `${folder}/${part}` : part;
          if (!app.vault.getAbstractFileByPath(folder)) {
            try {
              await app.vault.createFolder(folder);
            } catch (error) {
              if (!app.vault.getAbstractFileByPath(folder)) throw error;
            }
          }
        }
        await app.vault.create(path, content);
      }
    },
    trash: async (path) => {
      const file = app.vault.getFileByPath(path);
      if (!file) throw new Error("技能已被删除");
      await app.fileManager.trashFile(file);
    },
    load: (key) => app.loadLocalStorage(key) as unknown,
    save: (key, value) => app.saveLocalStorage(key, value),
  };
}
