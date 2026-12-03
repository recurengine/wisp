import { App, Modal } from "obsidian";
import {
  type LocalSkills,
  type SkillPreview,
  message,
  parseSkill,
  serializeSkill,
  type Skill,
} from "./LocalSkills";
export type SkillDecision = "enable" | "draft" | "cancel";
export const NEW_SKILL: Skill = {
  id: "local.my-skill",
  name: "我的技能",
  description: "说明这个技能能帮助完成什么",
  when_to_use: "用户在什么情况下使用",
  requires_tools: ["read_note"],
  requires_plugins: [],
  platforms: ["desktop", "mobile"],
  body: "1. 确定用户需要处理的笔记。\n2. 读取并核实内容，按用户要求完成任务。\n3. 修改遵循写入审批，根据工具返回结果确认完成。",
};
export class SkillEditorModal extends Modal {
  constructor(
    app: App,
    private readonly skills: LocalSkills,
    private readonly content = serializeSkill(NEW_SKILL),
    private readonly changed: () => void = () => {},
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle("编辑技能");
    const root = this.contentEl;
    root.addClass("wisp-skill-modal");
    root.createEl("p", {
      text: "技能保存在 Vault 本地。先编辑，再预览确认；依赖声明不会授予额外权限。",
      cls: "wisp-skills-muted",
    });
    let draft: Skill | undefined;
    try {
      draft = parseSkill(this.content);
    } catch {
      /* Invalid imports remain editable in the source editor. */
    }
    const form = root.createDiv({ cls: "wisp-skill-form" });
    const advanced = root.createEl("details");
    advanced.createEl("summary", { text: "高级：编辑 Markdown 源文件" });
    const editor = advanced.createEl("textarea", {
      cls: "wisp-skill-editor",
      attr: { "aria-label": "技能 Markdown 内容", spellcheck: "false" },
    });
    editor.value = this.content;
    const sync = () => {
      if (draft) editor.value = serializeSkill(draft);
    };
    const field = (
      parent: HTMLElement,
      label: string,
      value: string,
      multiline: boolean,
      change: (v: string) => void,
    ) => {
      const row = parent.createEl("label", { cls: "wisp-skill-field" });
      row.createSpan({ text: label });
      const input = multiline
        ? row.createEl("textarea")
        : row.createEl("input", { attr: { type: "text" } });
      input.value = value;
      input.addEventListener("input", () => {
        change(input.value);
        sync();
      });
      return input;
    };
    if (draft) {
      const data = draft;
      field(form, "技能名称", data.name, false, (v) => {
        data.name = v;
      });
      field(
        form,
        "技能标识（修改后另存为新技能）",
        data.id.slice(6),
        false,
        (v) => {
          data.id = `local.${v}`;
        },
      );
      field(form, "用途说明", data.description, false, (v) => {
        data.description = v;
      });
      field(form, "什么时候使用", data.when_to_use, false, (v) => {
        data.when_to_use = v;
      });
      field(form, "执行步骤", data.body, true, (v) => {
        data.body = v;
      });
      const dependencies = form.createEl("details");
      dependencies.createEl("summary", { text: "平台与能力依赖" });
      const platforms = dependencies.createDiv({ cls: "wisp-skills-actions" });
      for (const [platform, label] of [
        ["desktop", "桌面端"],
        ["mobile", "手机端"],
      ] as const) {
        const row = platforms.createEl("label");
        const input = row.createEl("input", { attr: { type: "checkbox" } });
        input.checked = data.platforms.includes(platform);
        row.createSpan({ text: label });
        input.addEventListener("change", () => {
          data.platforms = input.checked
            ? [...new Set([...data.platforms, platform])]
            : data.platforms.filter((p) => p !== platform);
          sync();
        });
      }
      field(
        dependencies,
        "所需工具（名称用逗号分隔）",
        data.requires_tools.join(", "),
        false,
        (v) => {
          data.requires_tools = v
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean);
        },
      );
      field(
        dependencies,
        "所需插件（插件 ID 用逗号分隔）",
        data.requires_plugins.join(", "),
        false,
        (v) => {
          data.requires_plugins = v
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean);
        },
      );
      editor.addEventListener("input", () => {
        form.hidden = true;
        draft = undefined;
      });
    } else {
      advanced.open = true;
      form.hidden = true;
    }
    const error = root.createEl("p", {
      cls: "wisp-skills-error",
      attr: { role: "alert" },
    });
    const actions = root.createDiv({ cls: "wisp-approval-buttons" });
    actions
      .createEl("button", { text: "取消" })
      .addEventListener("click", () => this.close());
    const button = actions.createEl("button", {
      text: "预览变更",
      cls: "mod-cta",
    });
    button.addEventListener("click", () => {
      button.disabled = true;
      void this.skills
        .propose(editor.value)
        .then(async (preview) => {
          const result = await new SkillPreviewModal(
            this.app,
            this.skills,
            preview,
          ).wait();
          if (result !== "cancel") {
            this.changed();
            this.close();
          }
        })
        .catch((e) => {
          error.textContent = message(e);
        })
        .finally(() => {
          button.disabled = false;
        });
    });
  }
}
export class SkillPreviewModal extends Modal {
  private resolve?: (decision: SkillDecision) => void;
  private removeAbort?: () => void;
  private settled = false;
  private saving = false;
  constructor(
    app: App,
    private readonly skills: LocalSkills,
    private readonly preview: SkillPreview,
    private readonly signal?: AbortSignal,
  ) {
    super(app);
  }
  wait(): Promise<SkillDecision> {
    if (this.signal?.aborted) return Promise.resolve("cancel");
    return new Promise((resolve) => {
      this.resolve = resolve;
      const abort = () => this.close();
      this.signal?.addEventListener("abort", abort, { once: true });
      this.removeAbort = () => this.signal?.removeEventListener("abort", abort);
      this.open();
    });
  }
  onOpen(): void {
    const p = this.preview,
      s = p.skill;
    this.setTitle(p.expected === null ? "新增技能" : "修改技能");
    const root = this.contentEl;
    root.addClass("wisp-skill-modal");
    const card = root.createDiv({ cls: "wisp-skill-card" });
    card.createEl("strong", { text: s.name });
    card.createEl("p", { text: s.description });
    card.createEl("p", { text: `使用时机：${s.when_to_use}` });
    card.createEl("p", {
      text: `平台：${s.platforms.map((p) => (p === "desktop" ? "桌面端" : "手机端")).join(" / ")}`,
    });
    card.createEl("p", {
      text: `所需能力：${s.requires_tools.join("、") || "无"}；插件：${s.requires_plugins.join("、") || "无"}`,
    });
    card.createEl("p", {
      text: "保存只修改此技能文件；启用后，具体任务仍遵循工具权限和写入审批。技能本身不会执行代码或发送网络请求。",
      cls: "wisp-skills-muted",
    });
    card.createEl("pre", { text: s.body, cls: "wisp-skill-body" });
    const reason = this.skills.reason(s);
    if (reason) card.createEl("p", { text: reason, cls: "wisp-skills-error" });
    if (p.expected !== null) {
      const old = root.createEl("details");
      old.createEl("summary", { text: "查看修改前的内容" });
      old.createEl("pre", { text: p.previous, cls: "wisp-skill-body" });
    }
    root.createEl("p", {
      text: `保存位置：${p.path}`,
      cls: "wisp-skills-muted",
    });
    const error = root.createEl("p", {
        attr: { role: "alert" },
        cls: "wisp-skills-error",
      }),
      actions = root.createDiv({ cls: "wisp-approval-buttons" });
    actions
      .createEl("button", { text: "取消" })
      .addEventListener("click", () => this.close());
    for (const [mode, label] of [
      ["draft", "仅保存草稿"],
      ["enable", "保存并启用"],
    ] as const) {
      const button = actions.createEl("button", {
        text: label,
        cls: mode === "enable" ? "mod-cta" : "",
      });
      button.disabled = mode === "enable" && !!reason;
      button.addEventListener("click", () => {
        if (this.saving) return;
        this.saving = true;
        for (const b of actions.querySelectorAll("button")) b.disabled = true;
        void this.skills
          .commit(p, mode, this.signal)
          .then(() => {
            this.finish(mode);
            this.close();
          })
          .catch((e) => {
            error.textContent = message(e);
            this.saving = false;
            for (const b of actions.querySelectorAll("button"))
              b.disabled = false;
          });
      });
    }
  }
  private finish(value: SkillDecision): void {
    if (this.settled) return;
    this.settled = true;
    this.removeAbort?.();
    this.resolve?.(value);
  }
  onClose(): void {
    this.finish("cancel");
  }
}
export class SkillActionModal extends Modal {
  private resolve?: (confirmed: boolean) => void;
  private finished = false;
  private removeAbort?: () => void;
  constructor(
    app: App,
    private readonly title: string,
    private readonly description: string,
    private readonly action: () => Promise<void>,
    private readonly signal?: AbortSignal,
  ) {
    super(app);
  }
  wait(): Promise<boolean> {
    if (this.signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      this.resolve = resolve;
      const abort = () => this.close();
      this.signal?.addEventListener("abort", abort, { once: true });
      this.removeAbort = () => this.signal?.removeEventListener("abort", abort);
      this.open();
    });
  }
  onOpen(): void {
    this.contentEl.addClass("wisp-skill-modal");
    this.setTitle(this.title);
    this.contentEl.createEl("p", { text: this.description });
    const error = this.contentEl.createEl("p", {
      attr: { role: "alert" },
      cls: "wisp-skills-error",
    });
    const actions = this.contentEl.createDiv({ cls: "wisp-approval-buttons" });
    actions
      .createEl("button", { text: "取消" })
      .addEventListener("click", () => this.close());
    const button = actions.createEl("button", { text: "确认", cls: "mod-cta" });
    button.addEventListener("click", () => {
      button.disabled = true;
      void Promise.resolve()
        .then(() => {
          this.signal?.throwIfAborted();
          return this.action();
        })
        .then(() => {
          this.finish(true);
          this.close();
        })
        .catch((e) => {
          error.textContent = message(e);
          button.disabled = false;
        });
    });
  }
  private finish(value: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.removeAbort?.();
    this.resolve?.(value);
  }
  onClose(): void {
    this.finish(false);
  }
}
