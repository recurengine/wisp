import { describe, it, expect, vi } from "vitest";
vi.mock("obsidian", () => ({
  parseYaml: JSON.parse,
  stringifyYaml: JSON.stringify,
}));
import {
  LocalSkills,
  serializeSkill,
  parseSkill,
  type SkillPort,
  type Skill,
} from "../src/skills/LocalSkills";
const sample: Skill = {
  id: "local.notes",
  name: "整理笔记",
  description: "整理当前笔记",
  when_to_use: "用户要求整理时",
  requires_tools: ["read_note"],
  requires_plugins: [],
  platforms: ["desktop", "mobile"],
  body: "先读取再整理。",
};
function fixture() {
  const files = new Map<string, string>();
  const local = new Map<string, unknown>();
  const port: SkillPort = {
    list: async () => [...files.keys()],
    read: async (p) => {
      if (!files.has(p)) throw Error("missing");
      return files.get(p)!;
    },
    write: async (p, s, expected) => {
      if ((files.get(p) ?? null) !== expected) throw Error("内容已变化");
      files.set(p, s);
    },
    trash: async (p) => {
      files.delete(p);
    },
    load: (k) => local.get(k),
    save: (k, v) => {
      local.set(k, v);
    },
  };
  const skills = new LocalSkills(port, () => ({
    platform: "mobile",
    tools: ["read_note"],
    plugins: [],
  }));
  return { skills, files, local };
}
describe("local skills", () => {
  it("requires local approval of synced files and pauses on external changes", async () => {
    const { skills, files } = fixture();
    files.set("Deepdian/skills/notes/SKILL.md", serializeSkill(sample));
    let [s] = await skills.list();
    expect(s.status).toContain("未启用");
    await skills.enable(s.id, s.revision);
    expect((await skills.available()).length).toBe(1);
    files.set(s.path, serializeSkill({ ...sample, body: "外部改变" }));
    [s] = await skills.list();
    expect(s.status).toContain("待复核");
    expect(await skills.available()).toEqual([]);
  });
  it("does not write until preview is confirmed; rejects stale previews", async () => {
    const { skills, files } = fixture();
    const draft = await skills.propose(serializeSkill(sample));
    expect(files.size).toBe(0);
    files.set(draft.path, "external");
    await expect(skills.commit(draft, "enable")).rejects.toThrow("变化");
    expect(files.get(draft.path)).toBe("external");
  });
  it("draft save, enable, disable and recoverable deletion share one service", async () => {
    const { skills, files } = fixture();
    await skills.commit(await skills.propose(serializeSkill(sample)), "draft");
    expect((await skills.available()).length).toBe(0);
    const [s] = await skills.list();
    await skills.enable(s.id, s.revision);
    expect(await skills.available()).toHaveLength(1);
    skills.disable(s.id);
    expect(await skills.available()).toHaveLength(0);
    await skills.remove(s.id, s.revision);
    expect(files.size).toBe(0);
  });
  it("rejects invalid schema, oversized content and traversal paths", async () => {
    expect(() => parseSkill("bad")).toThrow();
    expect(() =>
      parseSkill(serializeSkill({ ...sample, id: "../x" })),
    ).toThrow();
    expect(() => parseSkill("x".repeat(66000))).toThrow();
    const { skills, files } = fixture();
    files.set("Deepdian/skills/../notes/SKILL.md", serializeSkill(sample));
    expect(await skills.available()).toHaveLength(0);
  });
  it("identifies platform and missing tool dependencies", async () => {
    const { skills } = fixture();
    const p = await skills.propose(
      serializeSkill({ ...sample, platforms: ["desktop"] }),
    );
    await skills.commit(p, "draft");
    const [s] = await skills.list();
    expect(s.status).toContain("仅支持");
    await expect(skills.enable(s.id, s.revision)).rejects.toThrow("仅支持");
  });
  it("invalidates an active revision without replaying operations", async () => {
    const { skills, files } = fixture();
    await skills.commit(await skills.propose(serializeSkill(sample)), "enable");
    const [s] = await skills.available();
    expect(await skills.check(s.id, s.revision)).toBeNull();
    files.set(s.path, serializeSkill({ ...sample, body: "changed" }));
    expect(await skills.check(s.id, s.revision)).toContain("变化");
  });
});
