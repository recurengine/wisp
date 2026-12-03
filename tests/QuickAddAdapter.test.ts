import { it, expect, vi } from "vitest";
import { QuickAddAdapter } from "../src/skills/QuickAddAdapter";
import { ExtensionAdapters } from "../src/skills/ExtensionAdapters";
function setup() {
  const local = new Map();
  let note = "old";
  const file = { path: "Inbox.md", stat: { size: 3, mtime: 1 } };
  const choice = {
    id: "capture",
    name: "记录灵感",
    type: "Capture",
    captureTo: "Inbox.md",
    captureToActiveFile: false,
    format: { enabled: true, format: "- {{VALUE}}" },
    createFileIfItDoesntExist: { enabled: false, createWithTemplate: false },
    templater: { afterCapture: "none" },
  };
  const api = {
    getChoice: () => ({ id: choice.id, name: choice.name, type: choice.type }),
    executeChoice: vi.fn(async () => {
      note = "old\n- idea";
      file.stat.mtime++;
    }),
  };
  const plugin = {
    manifest: { version: "2.34.0" },
    settings: { choices: [choice] },
    api,
  };
  const app = {
    plugins: { plugins: { quickadd: plugin } },
    loadLocalStorage: (k: string) => local.get(k),
    saveLocalStorage: (k: string, v: unknown) => local.set(k, v),
    vault: {
      getFileByPath: (p: string) => (p === "Inbox.md" ? file : null),
      getFiles: () => [file],
      read: async () => note,
    },
  };
  const host = new ExtensionAdapters(app as never, true);
  host.setEnabled("quickadd", true);
  return { adapter: new QuickAddAdapter(host), api, choice, plugin };
}
it("requires specific workflow review and invalidates it on config change", async () => {
  const { adapter, api, choice } = setup();
  const [item] = await adapter.choices();
  const tool = adapter
    .tools()
    .find((t) => t.name === "execute_quickadd_choice")!;
  expect(
    (
      await tool.execute({
        id: item.id,
        variables: { VALUE: "idea" },
        expectedPath: "Inbox.md",
      })
    ).ok,
  ).toBe(false);
  await adapter.approve(item.id, item.revision);
  expect(
    (
      await tool.execute({
        id: item.id,
        variables: { VALUE: "idea" },
        expectedPath: "Inbox.md",
      })
    ).ok,
  ).toBe(true);
  choice.captureTo = "Other.md";
  expect(
    (
      await tool.execute({
        id: item.id,
        variables: { VALUE: "idea" },
        expectedPath: "Inbox.md",
      })
    ).ok,
  ).toBe(false);
  expect(api.executeChoice).toHaveBeenCalledOnce();
});
it("refuses scripts, macros and template replacement flows", async () => {
  const { adapter, choice } = setup();
  choice.type = "Macro";
  expect((await adapter.choices())[0].reason).toContain("普通");
  choice.type = "Capture";
  choice.format.format = "{{SCRIPT:evil}}";
  expect((await adapter.choices())[0].reason).toContain("脚本");
});
it("never reports saved when QuickAdd resolves without changing the target", async () => {
  const { adapter, api } = setup();
  const [item] = await adapter.choices();
  await adapter.approve(item.id, item.revision);
  api.executeChoice.mockImplementation(async () => {});
  await expect(
    adapter
      .tools()
      .find((t) => t.name === "execute_quickadd_choice")!
      .execute({
        id: item.id,
        variables: { VALUE: "idea" },
        expectedPath: "Inbox.md",
      }),
  ).rejects.toThrow("目标没有变化");
});
