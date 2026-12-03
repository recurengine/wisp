import { it, expect } from "vitest";
import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
import { LiteAgentToolRegistry } from "../src/core/LiteAgentToolRegistry";
import type { LiteAgentProviderEvent } from "../src/core/LiteAgentTypes";
it("rechecks skill validity after approval and prevents stale writes", async () => {
  let valid = true,
    writes = 0,
    turn = 0;
  const tools = new LiteAgentToolRegistry();
  tools.register({
    name: "write",
    description: "",
    parameters: { type: "object", properties: {} },
    mutates: true,
    execute: async () => {
      writes++;
      return { ok: true, value: "saved" };
    },
  });
  const provider = {
    stream: async function* () {
      if (turn++ === 0)
        yield {
          type: "tool_call",
          id: "w",
          name: "write",
          arguments: {},
        } as LiteAgentProviderEvent;
      else yield { type: "text", text: "done" } as LiteAgentProviderEvent;
    },
  };
  const runtime = new LiteAgentRuntime(provider, tools, "", {
    validateTool: async () => (valid ? null : "技能已停用"),
  });
  const events = [];
  for await (const event of runtime.run("write", {
    approveTool: async () => {
      valid = false;
      return true;
    },
  }))
    events.push(event);
  expect(writes).toBe(0);
  expect(
    events.some(
      (e) =>
        e.type === "tool_result" &&
        !e.result.ok &&
        e.result.error === "技能已停用",
    ),
  ).toBe(true);
});
it("persists explicit skill selection as hidden tool context once and preserves resume checkpoints", async () => {
  const tools = new LiteAgentToolRegistry();
  let prepared = 0;
  let checkpoint;
  const runtime = new LiteAgentRuntime(
    {
      stream: async function* () {
        yield { type: "text", text: "ok" };
      },
    },
    tools,
    "",
    {
      prepareInput: async () => {
        prepared++;
        return [
          {
            role: "assistant",
            content: "",
            toolCalls: [
              {
                id: "s",
                name: "read_local_skill",
                arguments: { id: "local.notes" },
              },
            ],
          },
          {
            role: "tool",
            name: "read_local_skill",
            toolCallId: "s",
            content: "{}",
          },
        ];
      },
    },
  );
  for await (const _ of runtime.run("/local.notes", {
    onCheckpoint: async (run) => {
      checkpoint = run;
    },
  })) {
  }
  expect(prepared).toBe(1);
  expect(checkpoint.messages.filter((m) => m.role === "user")).toHaveLength(1);
  for await (const _ of runtime.run("", { resume: checkpoint })) {
  }
  expect(prepared).toBe(1);
});
