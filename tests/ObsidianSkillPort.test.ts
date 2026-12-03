import { it, expect, vi } from "vitest";
import { TFile } from "obsidian";
import { createSkillPort } from "../src/skills/ObsidianSkillPort";
it("compares content inside vault.process and delegates recoverable deletion to fileManager", async () => {
  const file = new TFile();
  file.path = "Deepdian/skills/test/SKILL.md";
  let source = "changed";
  const trashFile = vi.fn();
  const app = {
    vault: {
      getAbstractFileByPath: () => file,
      getFileByPath: () => file,
      process: async (_f, update) => {
        source = update(source);
      },
    },
    fileManager: { trashFile },
  };
  const port = createSkillPort(app as never);
  await expect(port.write(file.path, "new", "old")).rejects.toThrow("变化");
  expect(source).toBe("changed");
  await port.write(file.path, "new", "changed");
  expect(source).toBe("new");
  await port.trash(file.path);
  expect(trashFile).toHaveBeenCalledWith(file);
});
