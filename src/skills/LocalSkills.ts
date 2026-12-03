import { parseYaml, stringifyYaml } from "obsidian";

export const SKILLS_ROOT = "Deepdian/skills";
export interface Skill {
  id: string;
  name: string;
  description: string;
  when_to_use: string;
  requires_tools: string[];
  requires_plugins: string[];
  platforms: string[];
  body: string;
}
export interface SkillEntry extends Skill {
  path: string;
  revision: string;
  status: string;
  builtin: boolean;
}
export interface SkillPreview {
  skill: Skill;
  content: string;
  path: string;
  expected: string | null;
  previous: string;
}
export interface SkillPort {
  list(): Promise<string[]>;
  read(path: string): Promise<string>;
  write(path: string, content: string, expected: string | null): Promise<void>;
  trash(path: string): Promise<void>;
  load(key: string): unknown;
  save(key: string, value: unknown): void;
}
export interface SkillEnvironment {
  platform: "mobile" | "desktop";
  tools: string[];
  plugins: string[];
}
interface Approval {
  revision: string;
  enabled: boolean;
}
const STATE_KEY = "deepdian.local-skills.v1";
const MAX_BYTES = 65536;
const MAX_SKILLS = 200;
const validId = /^(local|builtin)\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validPath = /^Deepdian\/skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/;

export function parseSkill(source: string): Skill {
  if (new TextEncoder().encode(source).length > MAX_BYTES)
    throw new Error("技能文件不能超过 64 KiB");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source);
  if (!match) throw new Error("需要 YAML frontmatter 和技能正文");
  const data: unknown = parseYaml(match[1]);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("技能元数据格式错误");
  const m = data as Record<string, unknown>;
  if (m.schema_version !== 1)
    throw new Error("不支持的 schema_version，应为 1");
  const text = (key: string, max: number): string => {
    const value = m[key];
    if (typeof value !== "string" || !value.trim() || value.length > max)
      throw new Error(`${key} 不能为空且不能超过 ${max} 字符`);
    return value.trim();
  };
  const list = (key: string): string[] => {
    const value = m[key];
    if (
      !Array.isArray(value) ||
      value.length > 40 ||
      !value.every(
        (v): v is string =>
          typeof v === "string" && v.length > 0 && v.length < 128,
      )
    )
      throw new Error(`${key} 必须是字符串列表`);
    return [...new Set(value)];
  };
  const id = text("id", 70);
  if (!validId.test(id))
    throw new Error("id 应为 local.小写英文名称，使用连字符分词");
  const platforms = list("platforms");
  if (
    !platforms.length ||
    platforms.some((p) => !["desktop", "mobile"].includes(p))
  )
    throw new Error("platforms 仅支持 desktop、mobile");
  if (!match[2].trim()) throw new Error("技能正文不能为空");
  return {
    id,
    name: text("name", 100),
    description: text("description", 1024),
    when_to_use: text("when_to_use", 1024),
    requires_tools: list("requires_tools"),
    requires_plugins: list("requires_plugins"),
    platforms,
    body: match[2].trim(),
  };
}
export function serializeSkill(skill: Skill): string {
  const {
    id,
    name,
    description,
    when_to_use,
    requires_tools,
    requires_plugins,
    platforms,
    body,
  } = skill;
  const meta = {
    id,
    name,
    description,
    when_to_use,
    requires_tools,
    requires_plugins,
    platforms,
  };
  return `---\n${stringifyYaml({ schema_version: 1, ...meta }).trim()}\n---\n\n${body.trim()}\n`;
}
export async function skillRevision(source: string): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(source),
  );
  return [...new Uint8Array(hash)]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}
export const BUILTIN_SKILLS: Skill[] = [
  {
    id: "builtin.note-summary",
    name: "整理笔记",
    description: "阅读笔记并按原有风格整理结构、摘要和待办。",
    when_to_use: "整理、总结或梳理笔记",
    requires_tools: ["read_note", "update_note"],
    requires_plugins: [],
    platforms: ["desktop", "mobile"],
    body: "先确定目标路径并用 read_note 读取全文。保留用户原意、链接和未完成事项，展示拟议修改；使用 update_note 时传入精确 expectedContent 并遵循写入审批。冲突后重新读取，不覆盖未知变更。只在工具成功后报告保存完成。",
  },
  {
    id: "builtin.related-notes",
    name: "关联笔记",
    description: "查找相关笔记，基于真实内容整理关联与引用。",
    when_to_use: "查找相关知识、补充关联笔记",
    requires_tools: ["search_vault", "read_note"],
    requires_plugins: [],
    platforms: ["desktop", "mobile"],
    body: "从用户主题提取关键词，使用 search_vault 搜索，再用 read_note 核实候选。只引用真实存在且内容相关的路径，输出 wikilinks 及关联理由。需要修改时遵循正常写入审批；没有结果时明确告知，不虚构笔记。",
  },
];
export class LocalSkills {
  private readonly approvals: Record<string, Approval>;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly port: SkillPort,
    private readonly environment: () => SkillEnvironment,
  ) {
    const stored = port.load(STATE_KEY);
    this.approvals = {};
    if (stored && typeof stored === "object")
      for (const [id, value] of Object.entries(stored)) {
        if (!value || typeof value !== "object") continue;
        const a = value as Partial<Approval>;
        if (
          validId.test(id) &&
          typeof a.revision === "string" &&
          typeof a.enabled === "boolean"
        )
          this.approvals[id] = { revision: a.revision, enabled: a.enabled };
      }
  }
  private save(): void {
    this.port.save(STATE_KEY, structuredClone(this.approvals));
  }
  reason(skill: Skill): string | null {
    const env = this.environment();
    if (!skill.platforms.includes(env.platform))
      return `仅支持${skill.platforms.includes("desktop") ? "桌面端" : "手机端"}`;
    const tools = skill.requires_tools.filter((t) => !env.tools.includes(t));
    if (tools.length) return `能力不可用或未授权：${tools.join("、")}`;
    const plugins = skill.requires_plugins.filter(
      (p) => !env.plugins.includes(p),
    );
    return plugins.length
      ? `缺少已启用且兼容的插件：${plugins.join("、")}`
      : null;
  }
  async list(): Promise<SkillEntry[]> {
    const entries: SkillEntry[] = [];
    const paths = (await this.port.list()).filter(
      (p) => p.startsWith(`${SKILLS_ROOT}/`) && p.endsWith("/SKILL.md"),
    );
    for (const path of paths.slice(0, MAX_SKILLS)) {
      try {
        if (!validPath.test(path)) throw new Error("技能路径不合法");
        const source = await this.port.read(path),
          skill = parseSkill(source);
        if (skill.id !== `local.${path.split("/")[2]}`)
          throw new Error("技能 id 必须与目录名一致");
        entries.push(await this.entry(skill, path, source, false));
      } catch (error) {
        entries.push({
          id: path,
          name: path.split("/").at(-2) ?? path,
          description: "",
          when_to_use: "",
          requires_tools: [],
          requires_plugins: [],
          platforms: [],
          body: "",
          path,
          revision: "",
          builtin: false,
          status: `格式错误：${message(error)}`,
        });
      }
    }
    if (paths.length > MAX_SKILLS)
      entries.push({
        id: "limit",
        name: "技能数量超限",
        description: "仅处理前 200 个技能，请整理目录。",
        when_to_use: "",
        requires_tools: [],
        requires_plugins: [],
        platforms: [],
        body: "",
        path: "",
        revision: "",
        builtin: false,
        status: "格式错误：最多 200 个技能",
      });
    for (const skill of BUILTIN_SKILLS)
      entries.push(await this.entry(skill, "", serializeSkill(skill), true));
    return entries;
  }
  private async entry(
    skill: Skill,
    path: string,
    source: string,
    builtin: boolean,
  ): Promise<SkillEntry> {
    const revision = await skillRevision(source),
      approval = this.approvals[skill.id];
    const status =
      this.reason(skill) ??
      (approval?.enabled
        ? approval.revision === revision
          ? "可用"
          : "内容已变化，待复核"
        : "未启用");
    return { ...skill, path, revision, status, builtin };
  }
  async available(): Promise<SkillEntry[]> {
    return (await this.list()).filter((s) => s.status === "可用");
  }
  async enable(id: string, revision: string): Promise<void> {
    const entry = (await this.list()).find((s) => s.id === id);
    if (!entry || entry.revision !== revision || !revision)
      throw new Error("技能内容已变化，请重新预览");
    const reason = this.reason(entry);
    if (reason) throw new Error(reason);
    this.approvals[id] = { revision, enabled: true };
    this.save();
  }
  disable(id: string): void {
    delete this.approvals[id];
    this.save();
  }
  async check(id: string, revision: string): Promise<string | null> {
    const entry = (await this.list()).find((s) => s.id === id);
    if (!entry || entry.revision !== revision || entry.status !== "可用")
      return "技能已变化、停用或依赖不可用，请重新确认后开始新任务";
    return null;
  }
  async resources(id: string): Promise<string[]> {
    const entry = (await this.available()).find((s) => s.id === id);
    if (!entry || entry.builtin) return [];
    const folder = entry.path.slice(0, -"SKILL.md".length);
    return (await this.port.list())
      .filter(
        (p) =>
          p.startsWith(folder) &&
          p !== entry.path &&
          /\.(md|txt|json)$/.test(p) &&
          p
            .slice(folder.length)
            .split("/")
            .every((s) => !!s && !s.startsWith(".")),
      )
      .slice(0, 40)
      .map((p) => p.slice(folder.length));
  }
  async readResource(id: string, relative: string): Promise<string> {
    if (!(await this.resources(id)).includes(relative))
      throw new Error("资源不存在或不在该技能目录内");
    const entry = (await this.available()).find((s) => s.id === id);
    if (!entry) throw new Error("技能不可用");
    const content = await this.port.read(
      entry.path.slice(0, -"SKILL.md".length) + relative,
    );
    if (new TextEncoder().encode(content).length > MAX_BYTES)
      throw new Error("资源不能超过 64 KiB");
    return content;
  }
  async propose(content: string): Promise<SkillPreview> {
    const skill = parseSkill(content);
    if (!skill.id.startsWith("local."))
      throw new Error("内置技能只读，请复制为 local. 名称");
    const path = `${SKILLS_ROOT}/${skill.id.slice(6)}/SKILL.md`;
    if (!validPath.test(path)) throw new Error("技能路径不合法");
    const paths = await this.port.list();
    if (
      !paths.includes(path) &&
      paths.filter((p) => validPath.test(p)).length >= MAX_SKILLS
    )
      throw new Error("最多 200 个技能");
    const expected = paths.includes(path) ? await this.port.read(path) : null;
    return {
      skill,
      content: serializeSkill(skill),
      path,
      expected,
      previous: expected ?? "",
    };
  }
  commit(
    preview: SkillPreview,
    mode: "enable" | "draft",
    signal?: AbortSignal,
  ): Promise<void> {
    const action = this.queue.then(async () => {
      signal?.throwIfAborted();
      const skill = parseSkill(preview.content);
      if (
        `${SKILLS_ROOT}/${skill.id.slice(6)}/SKILL.md` !== preview.path ||
        !validPath.test(preview.path)
      )
        throw new Error("预览路径不合法");
      if (mode === "enable") {
        const reason = this.reason(skill);
        if (reason) throw new Error(reason);
      }
      await this.port.write(preview.path, preview.content, preview.expected);
      this.disable(skill.id);
      if (mode === "enable" && !signal?.aborted)
        await this.enable(skill.id, await skillRevision(preview.content));
    });
    this.queue = action.catch(() => {});
    return action;
  }
  async remove(id: string, revision: string): Promise<void> {
    const entry = (await this.list()).find((s) => s.id === id);
    if (
      !entry ||
      entry.builtin ||
      !validPath.test(entry.path) ||
      entry.revision !== revision
    )
      throw new Error("技能已变化或不可删除");
    if ((await skillRevision(await this.port.read(entry.path))) !== revision)
      throw new Error("内容已变化");
    await this.port.trash(entry.path);
    this.disable(id);
  }
}
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
