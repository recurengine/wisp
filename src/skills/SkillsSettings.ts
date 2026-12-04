import { type App } from "obsidian";
import {
  type LocalSkills,
  type SkillEntry,
  message,
  serializeSkill,
} from "./LocalSkills";
import { PluginCapabilities } from "./PluginCapabilities";
import { SkillActionModal, SkillEditorModal } from "./SkillModal";
export function renderSkillsSettings(
  root: HTMLElement,
  app: App,
  skills: LocalSkills,
  capabilities: PluginCapabilities,
  useSkill?: (id: string, example: string) => Promise<void>,
): void {
  root.empty();
  root.addClass("wisp-skills-setting");
  root.setAttribute("role", "tabpanel");
  root.setAttribute("aria-labelledby", "wisp-settings-skills-tab");
  const heading = root.createDiv({ cls: "wisp-skills-intro" });
  heading.createEl("strong", { text: "让 Deepdian 学会你的工作方法" });
  heading.createEl("p", {
    text: "技能保存在 Deepdian/skills/，可随 Vault 同步。各设备分别启用；第三方能力取决于当前设备已安装的插件。执行时相关说明会发送给当前选择的模型服务。",
    cls: "wisp-skills-muted",
  });
  const tabs = root.createDiv({
    cls: "wisp-skills-sections",
    attr: { role: "tablist", "aria-label": "技能分类" },
  });
  const controls = root.createDiv({ cls: "wisp-skills-controls" }),
    content = root.createDiv({ cls: "wisp-skills-content" });
  const error = root.createEl("p", {
    cls: "wisp-skills-error",
    attr: { role: "alert" },
  });
  let section: "mine" | "builtin" | "capabilities" = "mine",
    query = "",
    generation = 0;
  const fail = (e: unknown) => {
    error.textContent = message(e);
  };
  const action = (operation: () => Promise<unknown>) => {
    void operation().then(refresh).catch(fail);
  };
  const search = controls.createEl("input", {
    attr: { type: "search", placeholder: "搜索技能", "aria-label": "搜索技能" },
  });
  search.addEventListener("input", () => {
    query = search.value;
    void refresh();
  });
  controls
    .createEl("button", { text: "新增技能", cls: "mod-cta" })
    .addEventListener("click", () =>
      new SkillEditorModal(app, skills, undefined, () => void refresh()).open(),
    );
  const importButton = controls.createEl("button", { text: "导入" }),
    picker = controls.createEl("input", {
      cls: "wisp-skills-file-input",
      attr: {
        type: "file",
        accept: ".md,text/markdown",
        "aria-label": "导入 SKILL.md",
      },
    });
  importButton.addEventListener("click", () => picker.click());
  picker.addEventListener("change", () => {
    const file = picker.files?.[0];
    if (!file) return;
    if (file.size > 65536) {
      fail(new Error("文件不能超过 64 KiB"));
      return;
    }
    void file
      .text()
      .then((source) => {
        new SkillEditorModal(app, skills, source, () => void refresh()).open();
      })
      .catch(fail);
    picker.value = "";
  });
  controls
    .createEl("button", { text: "刷新" })
    .addEventListener("click", () => void refresh());
  for (const [key, label] of [
    ["mine", "我的技能"],
    ["builtin", "内置技能"],
    ["capabilities", "扩展能力"],
  ] as const) {
    const button = tabs.createEl("button", {
      text: label,
      attr: {
        type: "button",
        role: "tab",
        "aria-selected": String(section === key),
      },
    });
    button.dataset.section = key;
    button.addEventListener("click", () => {
      section = key;
      void refresh();
    });
    button.addEventListener("keydown", (event) => {
      const keys = ["mine", "builtin", "capabilities"] as const;
      let index = keys.indexOf(key);
      if (event.key === "ArrowRight") index = (index + 1) % 3;
      else if (event.key === "ArrowLeft") index = (index + 2) % 3;
      else if (event.key === "Home") index = 0;
      else if (event.key === "End") index = 2;
      else return;
      event.preventDefault();
      section = keys[index];
      void refresh();
      tabs
        .querySelector<HTMLButtonElement>(`[data-section="${section}"]`)
        ?.focus();
    });
  }
  async function refresh(): Promise<void> {
    const version = ++generation;
    error.textContent = "";
    for (const b of tabs.querySelectorAll<HTMLButtonElement>("button")) {
      b.setAttribute("aria-selected", String(b.dataset.section === section));
      b.tabIndex = b.dataset.section === section ? 0 : -1;
    }
    controls.hidden = section === "capabilities";
    if (section === "capabilities") {
      content.empty();
      for (const c of capabilities.statuses()) {
        const card = content.createDiv({ cls: "wisp-skill-card" });
        card.createEl("strong", { text: c.name });
        card.createEl("p", { text: c.description });
        card.createEl("p", {
          text: `${c.platforms} · ${c.version || "未安装"}`,
          cls: "wisp-skills-muted",
        });
        card.createSpan({ text: c.status, cls: "wisp-skill-status" });
        const button = card.createEl("button", {
          text: c.enabled ? "撤销本机授权" : "授权在本机使用",
          cls: c.enabled ? "" : "mod-cta",
        });
        button.disabled = !c.enabled && !["未授权", "可用"].includes(c.status);
        button.addEventListener("click", () =>
          action(async () => {
            if (c.enabled) {
              capabilities.setEnabled(false, c.id);
              return;
            }
            await new SkillActionModal(
              app,
              `启用 ${c.name}`,
              `${c.description}\n\n仅在当前设备授权。具体写入仍遵循任务审批，插件自己的配置和数据处理规则仍然适用。`,
              async () => {
                capabilities.setEnabled(true, c.id);
              },
            ).wait();
          }),
        );
        if (c.id === "quickadd" && c.status === "可用") {
          const flows = card.createDiv({ cls: "wisp-quickadd-flows" });
          const choices = await capabilities.quickadd.choices().catch((e) => {
            if (version === generation) fail(e);
            return [];
          });
          if (version !== generation) return;
          if (!choices.length)
            flows.createEl("p", {
              text: "尚无流程，请先在 QuickAdd 设置中创建普通 Capture 或 Template，再刷新。",
              cls: "wisp-skills-muted",
            });
          for (const choice of choices) {
            const row = flows.createDiv({ cls: "wisp-quickadd-flow" });
            row.createEl("strong", { text: choice.name });
            row.createEl("p", {
              text: `${choice.type} · ${choice.target || "未指定目标"}`,
              cls: "wisp-skills-muted",
            });
            row.createEl("p", {
              text:
                choice.reason ??
                (choice.approved
                  ? "此流程已在本机审核"
                  : "此流程未审核或配置已变化"),
            });
            const review = row.createEl("button", {
              text: choice.approved ? "撤销流程授权" : "复核并授权此流程",
            });
            review.disabled = !!choice.reason;
            review.addEventListener("click", () =>
              action(async () => {
                if (choice.approved) {
                  capabilities.quickadd.revoke(choice.id);
                  return;
                }
                await new SkillActionModal(
                  app,
                  "审核 QuickAdd 流程",
                  `${choice.name}\n类型：${choice.type}\n目标/模板：${choice.target}\n\n只允许普通文本输入。确认你已检查此流程的 QuickAdd 配置及模板；配置或模板改变后需要重新复核。执行时会检查目标文件是否确实变化，不能将打开输入框当作保存完成。`,
                  () =>
                    capabilities.quickadd.approve(choice.id, choice.revision),
                ).wait();
              }),
            );
          }
        }
      }
      const native = content.createDiv({ cls: "wisp-skill-card" });
      native.createEl("strong", { text: "Obsidian 原生能力" });
      native.createEl("p", {
        text: "读取、搜索、编辑笔记，创建 Canvas 和 Bases 定义、打开工作区视图。桌面支持分栏打开；手机使用标签页。具体写入仍需审批。",
      });
      const boundary = content.createEl("p", {
        text: "仅接入已适配的插件。安装任意插件不会自动开放它的全部 API；本次不支持进程、CLI 或 MCP。",
        cls: "wisp-skills-muted",
      });
      boundary.setAttribute("role", "note");
      return;
    }
    try {
      const entries = await skills.list();
      if (version !== generation) return;
      content.empty();
      const guide = content.createDiv({ cls: "wisp-skills-guide" });
      guide.createEl("strong", { text: "如何使用" });
      guide.createEl("p", { text: "① 先在本机启用技能；提示缺少依赖时，到「扩展能力」检查插件安装与授权。" });
      guide.createEl("p", { text: "② 在对话框输入 /，选择技能，再补充笔记名、路径或具体任务。也可以直接描述需求，由助手按需选择已启用的技能。" });
      guide.createEl("p", { text: "③ 点击「去对话中使用」会填入可编辑的示例，不会自动发送。替换示例中的笔记或目录后再发送；具体写入仍需审批。" });
      const selected = entries.filter(
        (s) =>
          s.builtin === (section === "builtin") &&
          `${s.name} ${s.description} ${s.id}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      );
      if (!selected.length) {
        const empty = content.createDiv({ cls: "wisp-skills-empty" });
        empty.createEl("strong", {
          text: query ? "没有匹配的技能" : "还没有自定义技能",
        });
        empty.createEl("p", {
          text: "从内置技能复制，或直接对 Deepdian 说“把这个流程保存为技能”。也可以新增或导入 SKILL.md。",
        });
      }
      for (const s of selected) renderEntry(s);
    } catch (e) {
      if (version === generation) fail(e);
    }
  }
  function renderEntry(s: SkillEntry): void {
    const card = content.createDiv({ cls: "wisp-skill-card" }),
      header = card.createDiv({ cls: "wisp-skill-card-header" });
    header.createEl("strong", { text: s.name });
    header.createSpan({
      text: s.status,
      cls: `wisp-skill-status${s.status === "可用" ? " is-available" : ""}`,
    });
    if (s.description) card.createEl("p", { text: s.description });
    card.createEl("p", {
      text: `${s.id} · ${s.platforms.map((p) => (p === "desktop" ? "桌面端" : "手机端")).join(" / ")}`,
      cls: "wisp-skills-muted",
    });
    const examples: Record<string, string> = {
      "builtin.note-summary": "请整理《笔记名》的结构和摘要，先展示修改建议。",
      "builtin.related-notes": "查找与“主题”相关的笔记，并说明它们之间的关联。",
      "builtin.obsidian-markdown": "请整理《笔记名》的属性和双链，先给修改方案。",
      "builtin.canvas-map": "根据《笔记名》创建一个 Canvas 知识地图。",
      "builtin.bases-table": "为“读书笔记”目录创建书单表格，显示名称和阅读状态。",
      "builtin.dataview-query": "查询“读书笔记”目录中 status 为 reading 的笔记。",
      "builtin.tasks-review": "列出今天未完成和逾期的任务，先不要修改。",
      "builtin.quickadd-capture": "使用我的“记录灵感”QuickAdd 流程记录：这里填写灵感内容。",
    };
    const example = examples[s.id] ?? `请使用“${s.name}”完成以下任务：这里填写具体需求。`;
    const usage = card.createDiv({ cls: "wisp-skill-example" });
    usage.createEl("strong", { text: "试着这样说" });
    usage.createEl("p", { text: example });
    usage.createEl("code", { text: `/${s.id}` });
    const details = card.createEl("details");
    details.createEl("summary", { text: "查看说明与依赖" });
    details.createEl("p", { text: `使用时机：${s.when_to_use}` });
    details.createEl("p", {
      text: `能力：${s.requires_tools.join("、") || "无"}；插件：${s.requires_plugins.join("、") || "无"}`,
    });
    details.createEl("pre", { text: s.body, cls: "wisp-skill-body" });
    if (s.path)
      details.createEl("p", { text: s.path, cls: "wisp-skills-muted" });
    const buttons = card.createDiv({ cls: "wisp-skills-actions" });
    if (useSkill && s.revision) {
      const use = buttons.createEl("button", { text: "去对话中使用" });
      use.disabled = s.status !== "可用";
      use.title = use.disabled ? `当前${s.status}，请先启用并检查依赖` : "填入草稿，由你确认后发送";
      use.addEventListener("click", () => action(() => useSkill(s.id, example)));
    }
    if (s.revision) {
      const toggle = buttons.createEl("button", {
        text:
          s.status === "可用"
            ? "停用"
            : s.status.includes("待复核")
              ? "复核并启用"
              : "在本机启用",
        cls: s.status === "可用" ? "" : "mod-cta",
      });
      toggle.addEventListener("click", () =>
        action(async () => {
          if (s.status === "可用") {
            skills.disable(s.id);
            return;
          }
          await new SkillActionModal(
            app,
            "确认启用技能",
            `${s.name}\n${s.description}\n\n${s.body}\n\n所需能力：${s.requires_tools.join("、") || "无"}。具体操作仍遵循审批。`,
            () => skills.enable(s.id, s.revision),
          ).wait();
        }),
      );
    }
    if (!s.revision) {
      buttons
        .createEl("button", { text: "打开文件修复" })
        .addEventListener("click", () => {
          void app.workspace.openLinkText(s.path, "", true).catch(fail);
        });
      return;
    }
    buttons
      .createEl("button", { text: s.builtin ? "复制并编辑" : "编辑" })
      .addEventListener("click", () => {
        const skill = s.builtin
          ? {
              ...s,
              id: `local.${s.id.slice(8)}-copy`,
              name: `${s.name}（自定义）`,
            }
          : s;
        new SkillEditorModal(
          app,
          skills,
          s.revision ? serializeSkill(skill) : undefined,
          () => void refresh(),
        ).open();
      });
    if (!s.builtin && s.revision) {
      buttons
        .createEl("button", { text: "打开文件" })
        .addEventListener("click", () => {
          void app.workspace.openLinkText(s.path, "", true).catch(fail);
        });
      buttons
        .createEl("button", { text: "导出" })
        .addEventListener("click", () => {
          const url = URL.createObjectURL(
            new Blob([serializeSkill(s)], {
              type: "text/markdown;charset=utf-8",
            }),
          );
          const link = card.createEl("a", {
            attr: { href: url, download: `${s.id.slice(6)}-SKILL.md` },
          });
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
      buttons
        .createEl("button", { text: "删除" })
        .addEventListener("click", () =>
          action(async () => {
            await new SkillActionModal(
              app,
              "删除技能",
              `将“${s.name}”移到 Obsidian 回收站。仅删除此技能文件。`,
              () => skills.remove(s.id, s.revision),
            ).wait();
          }),
        );
    }
  }
  void refresh();
}
