import { it, expect, vi } from "vitest";
vi.mock("obsidian", () => ({
  parseYaml: JSON.parse,
  stringifyYaml: JSON.stringify,
}));
import {
  LocalSkills,
  serializeSkill,
  type SkillPort,
} from "../src/skills/LocalSkills";
import { NEW_SKILL } from "../src/skills/SkillModal";
import {
  createLocalSkillTools,
  prepareSkillSelection,
  validateLoadedSkills,
} from "../src/skills/LocalSkillTools";
import { LiteAgentToolRegistry } from "../src/core/LiteAgentToolRegistry";
import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
import type {
  LiteAgentProviderEvent,
  LiteAgentProviderRequest,
} from "../src/core/LiteAgentTypes";
// SkillModal is not used in these runtime tests; only its template is imported.
vi.mock("../src/skills/SkillModal", () => ({
  NEW_SKILL: {
    id: "local.test",
    name: "测试技能",
    description: "整理笔记",
    when_to_use: "需要整理",
    requires_tools: ["read_note", "update_note"],
    requires_plugins: [],
    platforms: ["mobile", "desktop"],
    body: "读取后修改，遵循审批。",
  },
}));
function setup() {
  const files = new Map<string, string>(),
    local = new Map();
  const port: SkillPort = {
    list: async () => [...files.keys()],
    read: async (p) => files.get(p)!,
    write: async (p, s, e) => {
      if ((files.get(p) ?? null) !== e) throw Error("conflict");
      files.set(p, s);
    },
    trash: async (p) => {
      files.delete(p);
    },
    load: (k) => local.get(k),
    save: (k, v) => local.set(k, v),
  };
  const service = new LocalSkills(port, () => ({
    platform: "mobile",
    tools: ["read_note", "update_note"],
    plugins: [],
  }));
  return { service, files };
}
it("chat creation requires UI decision, manual selection loads once and real writes still require approval", async () => {
  const { service, files } = setup();
  let previewed = false,
    writes = 0,
    turn = 0;
  const requests: LiteAgentProviderRequest[] = [];
  const tools = new LiteAgentToolRegistry();
  tools.registerAll(
    createLocalSkillTools(service, {
      save: async (content) => {
        previewed = true;
        expect(files.size).toBe(0);
        await service.commit(await service.propose(content), "enable");
        return "enable";
      },
      action: async () => false,
    }),
  );
  tools.register({
    name: "update_note",
    description: "",
    parameters: { type: "object", properties: {} },
    mutates: true,
    execute: async () => {
      writes++;
      return { ok: true, value: "saved" };
    },
  });
  const proposal = await tools
    .get("propose_local_skill_change")!
    .execute({ action: "save", content: serializeSkill(NEW_SKILL) });
  expect(proposal.ok).toBe(true);
  expect(previewed).toBe(true);
  expect(files.size).toBe(1);
  const runtime = new LiteAgentRuntime(
    {
      stream: async function* (request) {
        requests.push(request);
        if (turn++ === 0)
          yield {
            type: "tool_call",
            id: "w",
            name: "update_note",
            arguments: {},
          } as LiteAgentProviderEvent;
        else yield { type: "text", text: "done" } as LiteAgentProviderEvent;
      },
    },
    tools,
    "",
    {
      prepareInput: (input) => prepareSkillSelection(service, input),
      validateTool: (_n, _a, m) => validateLoadedSkills(service, m),
    },
  );
  for await (const _ of runtime.run("/local.test 整理", {
    approveTool: async () => false,
  })) {
  }
  expect(writes).toBe(0);
  expect(
    requests[0].messages.some(
      (m) =>
        m.role === "tool" &&
        m.name === "read_local_skill" &&
        m.content.includes("instructions"),
    ),
  ).toBe(true);
  expect(tools.get("execute_skill")).toBeUndefined();
  expect(tools.get("list_skills")).toBeUndefined();
});
it("uses summaries only until requested and does not replace hosted tools", async () => {
  const { service } = setup();
  await service.commit(
    await service.propose(serializeSkill(NEW_SKILL)),
    "enable",
  );
  const tools = new LiteAgentToolRegistry();
  const hosted = {
    name: "execute_skill",
    description: "hosted",
    parameters: { type: "object" as const, properties: {} },
    mutates: false,
    execute: async () => ({ ok: false as const, error: "membership required" }),
  };
  tools.register(hosted);
  tools.registerAll(
    createLocalSkillTools(service, {
      save: async () => "cancel",
      action: async () => false,
    }),
  );
  const list = await tools.get("list_local_skills")!.execute({});
  expect(JSON.stringify(list)).not.toContain("instructions");
  expect(tools.get("execute_skill")).toBe(hosted);
  expect(await tools.get("execute_skill")!.execute({})).toEqual({
    ok: false,
    error: "membership required",
  });
});
it("confines supporting files to approved skill directory and treats them as reference only", async () => {
  const { service, files } = setup();
  await service.commit(
    await service.propose(serializeSkill(NEW_SKILL)),
    "enable",
  );
  files.set("Deepdian/skills/test/references/template.md", "example");
  files.set("private.md", "secret");
  expect(await service.resources("local.test")).toEqual([
    "references/template.md",
  ]);
  expect(
    await service.readResource("local.test", "references/template.md"),
  ).toBe("example");
  await expect(
    service.readResource("local.test", "../../../private.md"),
  ).rejects.toThrow();
  service.disable("local.test");
  await expect(
    service.readResource("local.test", "references/template.md"),
  ).rejects.toThrow();
});
