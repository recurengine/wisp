import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { record, safeNewPath } from "./PluginCapabilities";
import { ExtensionAdapters, call, fail } from "./ExtensionAdapters";
import { skillRevision } from "./LocalSkills";
export interface QuickAddChoice {
  id: string;
  name: string;
  type: string;
  revision: string;
  reason: string | null;
  approved: boolean;
  target: string;
}
export class QuickAddAdapter {
  constructor(private readonly host: ExtensionAdapters) {}
  private configured(): Record<string, unknown>[] {
    const result: Record<string, unknown>[] = [];
    const visit = (items: unknown, depth: number) => {
      if (!Array.isArray(items) || depth > 5) return;
      for (const value of items.slice(0, 200)) {
        const c = record(value);
        if (typeof c.id === "string") result.push(c);
        if (c.type === "Multi") visit(c.choices, depth + 1);
      }
    };
    visit(record(this.host.plugin("quickadd")?.settings).choices, 0);
    return result.slice(0, 200);
  }
  private async inspect(
    choice: Record<string, unknown>,
  ): Promise<{ reason: string | null; revision: string; target: string }> {
    let reason: string | null = null,
      template = "";
    const target = typeof choice.captureTo === "string" ? choice.captureTo : "";
    if (!["Capture", "Template"].includes(String(choice.type)))
      reason = "仅支持普通 Capture/Template，不支持宏或多步骤脚本";
    else if (
      choice.type === "Capture" &&
      (choice.captureToActiveFile ||
        (record(choice.templater).afterCapture &&
          record(choice.templater).afterCapture !== "none") ||
        choice.propertyCapture ||
        choice.captureToCanvasNodeId)
    )
      reason = "仅支持写入指定文件的普通记录，不支持活动编辑器或自动脚本处理";
    const templatePath =
      choice.type === "Template"
        ? choice.templatePath
        : record(choice.createFileIfItDoesntExist).createWithTemplate
          ? record(choice.createFileIfItDoesntExist).template
          : null;
    if (templatePath) {
      const file =
        typeof templatePath === "string" && safeNewPath(templatePath)
          ? this.host.app.vault.getFileByPath(templatePath)
          : null;
      if (!file || file.stat.size > 65536) reason = "模板缺失或超过 64 KiB";
      else template = await this.host.app.vault.read(file);
    }
    if (choice.type === "Template" && !templatePath) reason = "模板路径缺失";
    const strings: string[] = [];
    const collect = (value: unknown, depth: number) => {
      if (depth > 8) return;
      if (typeof value === "string") strings.push(value);
      else if (Array.isArray(value))
        value.slice(0, 200).forEach((v) => collect(v, depth + 1));
      else if (value && typeof value === "object")
        Object.values(value)
          .slice(0, 100)
          .forEach((v) => collect(v, depth + 1));
    };
    collect(choice, 0);
    strings.push(template);
    if (strings.some(unsafeFormat))
      reason = "流程包含脚本或未支持的动态格式，不能由 Agent 执行";
    if (choice.type === "Capture" && !target) reason = "记录目标路径缺失";
    if (
      choice.type === "Template" &&
      choice.fileExistsBehavior !== undefined &&
      !(
        record(choice.fileExistsBehavior).kind === "apply" &&
        record(choice.fileExistsBehavior).mode === "increment"
      ) &&
      !["Increment the file name", "increment", "Increment"].includes(
        String(choice.fileExistsBehavior),
      )
    )
      reason = "模板流程必须配置为新建文件并递增名称，不能覆盖或合并";
    return {
      reason,
      revision: await skillRevision(JSON.stringify({ choice, template })),
      target:
        choice.type === "Capture" ? target : String(choice.templatePath ?? ""),
    };
  }
  async choices(): Promise<QuickAddChoice[]> {
    const result: QuickAddChoice[] = [];
    for (const choice of this.configured()) {
      const state = await this.inspect(choice),
        id = String(choice.id),
        approved =
          this.host.app.loadLocalStorage(`deepdian.quickadd.choice.${id}`) ===
          state.revision;
      result.push({
        id,
        name: String(choice.name ?? id),
        type: String(choice.type ?? ""),
        ...state,
        approved,
      });
    }
    return result;
  }
  async approve(id: string, revision: string): Promise<void> {
    const entry = (await this.choices()).find((c) => c.id === id);
    if (!entry || entry.revision !== revision)
      throw new Error("流程配置已变化，请重新预览");
    if (entry.reason) throw new Error(entry.reason);
    this.host.app.saveLocalStorage(`deepdian.quickadd.choice.${id}`, revision);
  }
  revoke(id: string): void {
    this.host.app.saveLocalStorage(`deepdian.quickadd.choice.${id}`, null);
  }
  tools(): LiteAgentToolDefinition[] {
    return [
      this.host.guard("quickadd", {
        name: "list_quickadd_choices",
        description:
          "List user-configured ordinary QuickAdd Capture/Template workflows and whether separately reviewed. Macros/scripts are unsupported. Workflow approval is managed in Settings → Skills → Extensions.",
        mutates: false,
        parameters: { type: "object", properties: {} },
        execute: async () => ({
          ok: true,
          value: { choices: await this.choices() },
        }),
      }),
      this.host.guard("quickadd", {
        name: "execute_quickadd_choice",
        description:
          "Execute an explicitly reviewed existing QuickAdd Capture/Template choice with plain-text variables. Requires expectedPath to verify actual target changes. Does not execute scripts/macros or claim saved merely because QuickAdd returns.",
        mutates: true,
        parameters: {
          type: "object",
          properties: {
            id: { type: "string" },
            variables: { type: "object", additionalProperties: true },
            expectedPath: {
              type: "string",
              description:
                "Vault path expected to be created/changed; confirm from workflow configuration.",
            },
          },
          required: ["id", "expectedPath"],
          additionalProperties: false,
        },
        execute: async (args, signal) => {
          const a = record(args);
          if (
            typeof a.id !== "string" ||
            typeof a.expectedPath !== "string" ||
            !safeNewPath(a.expectedPath) ||
            !a.expectedPath.endsWith(".md")
          )
            return fail("需要已审核流程 ID 和合法的目标 Markdown 路径");
          const choice = this.configured().find((c) => c.id === a.id);
          const reviewed = (await this.choices()).find((c) => c.id === a.id);
          if (!choice || !reviewed || reviewed.reason || !reviewed.approved)
            return fail(
              reviewed?.reason ?? "流程未审核或配置已变化，请在扩展能力中复核",
            );
          const api = this.host.api("quickadd"),
            meta = record(call(api, "getChoice", { id: a.id }));
          if (meta.id !== a.id || meta.type !== choice.type)
            return fail("QuickAdd 流程已变化");
          const variables = record(a.variables);
          if (
            Object.keys(variables).length > 20 ||
            Object.entries(variables).some(
              ([k, v]) =>
                !/^\w{1,60}$/.test(k) ||
                typeof v !== "string" ||
                v.length > 10000 ||
                /<%|\{\{|```\s*(js|javascript)/i.test(v),
            )
          )
            return fail("变量仅支持普通文本，不支持脚本或嵌套格式");
          if (choice.type === "Capture") {
            let target = String(choice.captureTo ?? "");
            target = target.replace(
              /\{\{DATE:([^}]+)\}\}/g,
              (_m, format: string) => {
                if (!/^[YMDHms _./-]{1,60}$/.test(format)) return "\0";
                const date = record(api.date);
                return typeof date.now === "function"
                  ? String(call(date, "now", format))
                  : "\0";
              },
            );
            if (target !== a.expectedPath)
              return fail("预期目标与流程配置不一致，请确认目标路径");
          }
          const beforeFile = this.host.app.vault.getFileByPath(a.expectedPath);
          if (beforeFile && beforeFile.stat.size > 262144)
            return fail("目标文件过大，不能验证本次流程");
          if (choice.type === "Template" && beforeFile)
            return fail("模板流程只允许新建文件，请使用不存在的目标路径");
          const before = beforeFile
            ? await this.host.app.vault.read(beforeFile)
            : null;
          signal?.throwIfAborted();
          const check = (await this.choices()).find((c) => c.id === a.id);
          if (
            !check?.approved ||
            check.revision !== reviewed.revision ||
            this.host.status("quickadd").status !== "可用"
          )
            return fail("流程或授权已变化");
          await call(api, "executeChoice", { id: a.id }, variables);
          const afterFile = this.host.app.vault.getFileByPath(a.expectedPath);
          if (!afterFile || afterFile.stat.size > 262144)
            throw new Error(
              "流程已返回，但未能确认目标文件，请检查后勿重复执行",
            );
          const after = await this.host.app.vault.read(afterFile);
          if (after === before)
            throw new Error(
              "流程已返回，但目标没有变化；可能取消了输入，请检查后勿重复执行",
            );
          return {
            ok: true,
            value: {
              path: afterFile.path,
              saved: true,
              created: before === null,
              choice: reviewed.name,
            },
          };
        },
      }),
    ];
  }
}
function unsafeFormat(text: string): boolean {
  if (
    /<%|```\s*(js|javascript)|\{\{(?:SCRIPT|MACRO|GLOBAL_VAR|TEMPLATE|LINKCURRENT|SELECTED|CLIPBOARD)/i.test(
      text,
    )
  )
    return true;
  return [...text.matchAll(/\{\{([^}]+)\}\}/g)].some(
    (m) =>
      !/^(VALUE(?::[\p{L}\p{N}_ -]+)?|DATE:[YMDHms _./-]+|NAME)$/u.test(m[1]),
  );
}
