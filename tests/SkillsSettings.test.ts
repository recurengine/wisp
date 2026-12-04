// @vitest-environment happy-dom
import { beforeEach, it, expect, vi } from "vitest";
vi.mock("obsidian", async (original) => ({
  ...(await original<object>()),
  parseYaml: JSON.parse,
  stringifyYaml: JSON.stringify,
}));
import { installObsidianDom } from "./helpers/obsidian-dom";
import {
  LocalSkills,
  serializeSkill,
  type SkillPort,
} from "../src/skills/LocalSkills";
import {
  NEW_SKILL,
  SkillEditorModal,
  SkillPreviewModal,
} from "../src/skills/SkillModal";
import { renderSkillsSettings } from "../src/skills/SkillsSettings";
import { PluginCapabilities } from "../src/skills/PluginCapabilities";
beforeEach(() => {
  installObsidianDom();
  document.body.innerHTML = "";
});
function fixture() {
  const files = new Map<string, string>(),
    local = new Map();
  const port: SkillPort = {
    list: async () => [...files.keys()],
    read: async (p) => files.get(p)!,
    write: async (p, s, e) => {
      if ((files.get(p) ?? null) !== e) throw Error("内容已变化");
      files.set(p, s);
    },
    trash: async (p) => {
      files.delete(p);
    },
    load: (k) => local.get(k),
    save: (k, v) => local.set(k, v),
  };
  const skills = new LocalSkills(port, () => ({
    platform: "mobile",
    tools: ["read_note", "update_note", "search_vault"],
    plugins: [],
  }));
  return { skills, files, local };
}
const tick = async () => {
  await new Promise((r) => setTimeout(r, 15));
};
const click = (text: string) => {
  const b = [...document.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  );
  expect(b).toBeTruthy();
  b!.click();
};
it("previews from editor, saves a draft and enables only after separate review", async () => {
  const { skills, files } = fixture();
  new SkillEditorModal({} as never, skills, serializeSkill(NEW_SKILL)).open();
  click("预览变更");
  await tick();
  expect(files.size).toBe(0);
  expect(document.body.textContent).toContain("所需能力");
  click("仅保存草稿");
  await tick();
  expect(files.size).toBe(1);
  expect(await skills.available()).toHaveLength(0);
  const [entry] = await skills.list();
  await skills.enable(entry.id, entry.revision);
  expect(await skills.available()).toHaveLength(1);
});
it("cancel never writes and preview conflicts stay visible", async () => {
  const { skills, files } = fixture();
  const p = await skills.propose(serializeSkill(NEW_SKILL));
  const modal = new SkillPreviewModal({} as never, skills, p);
  const result = modal.wait();
  click("取消");
  expect(await result).toBe("cancel");
  expect(files.size).toBe(0);
  const next = new SkillPreviewModal({} as never, skills, p);
  void next.wait();
  files.set(p.path, "external");
  click("保存并启用");
  await tick();
  expect(document.body.textContent).toContain("内容已变化");
  expect(files.get(p.path)).toBe("external");
  next.close();
});
it("shows independent skill sections, read-only builtin copies, and dependency reasons", async () => {
  const { skills, local } = fixture();
  const root = document.body.createDiv();
  const app = {
    loadLocalStorage: (k: string) => local.get(k),
    saveLocalStorage: (k: string, v: unknown) => local.set(k, v),
    plugins: { manifests: {}, plugins: {} },
  };
  renderSkillsSettings(
    root,
    app as never,
    skills,
    new PluginCapabilities(app as never, true),
  );
  await tick();
  expect(root.textContent).toContain("还没有自定义技能");
  click("内置技能");
  await tick();
  expect(root.querySelectorAll(".wisp-skill-card")).toHaveLength(8);
  expect(root.textContent).toContain("复制并编辑");
  click("扩展能力");
  await tick();
  expect(root.textContent).toContain("未安装 Excalidraw");
  expect(root.textContent).toContain("本次不支持进程、CLI 或 MCP");
});
it("aborting a pending preview prevents later button actions", async () => {
  const { skills, files } = fixture();
  const controller = new AbortController();
  const modal = new SkillPreviewModal(
    {} as never,
    skills,
    await skills.propose(serializeSkill(NEW_SKILL)),
    controller.signal,
  );
  const result = modal.wait();
  controller.abort();
  expect(await result).toBe("cancel");
  expect(files.size).toBe(0);
});
it('explains triggering skills and offers a ready-to-edit chat example for enabled skills',async()=>{
 const {skills,local}=fixture();const entry=(await skills.list()).find(s=>s.id==='builtin.note-summary')!;await skills.enable(entry.id,entry.revision);const use=vi.fn(async()=>{});const root=document.body.createDiv();const app={loadLocalStorage:(k:string)=>local.get(k),saveLocalStorage:(k:string,v:unknown)=>local.set(k,v),plugins:{manifests:{},plugins:{}}};
 renderSkillsSettings(root,app as never,skills,new PluginCapabilities(app as never,true),use);await tick();click('内置技能');await tick();expect(root.textContent).toContain('如何使用');expect(root.textContent).toContain('输入 /');expect(root.textContent).toContain('不会自动发送');
 const card=[...root.querySelectorAll<HTMLElement>('.wisp-skill-card')].find(c=>c.textContent?.includes('builtin.note-summary'))!;expect(card.textContent).toContain('试着这样说');[...card.querySelectorAll('button')].find(b=>b.textContent==='去对话中使用')!.click();await tick();expect(use).toHaveBeenCalledWith('builtin.note-summary',expect.stringContaining('笔记'));
});
