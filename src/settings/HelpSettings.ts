import { Setting } from "obsidian";
import type { I18n, TranslationKey } from "../i18n/I18n";

export function renderHelp(root: HTMLElement, i18n: I18n): void {
  root.empty(); root.addClass("wisp-help-setting");
  root.setAttribute("role","tabpanel");root.setAttribute("aria-labelledby","wisp-settings-help-tab");
  const t=(key:TranslationKey)=>i18n.t(key);
  const page=root.createDiv({cls:"wisp-help"});
  const heading=(parent:HTMLElement,key:TranslationKey)=>new Setting(parent).setName(t(key)).setHeading().settingEl.addClass("wisp-help-heading");
  const paragraph=(parent:HTMLElement,key:TranslationKey)=>parent.createEl("p",{text:t(key)});
  const intro=page.createDiv({cls:"wisp-help-intro"});heading(intro,"help.title");paragraph(intro,"help.intro");
  const section=(key:TranslationKey)=>{const card=page.createEl("section",{cls:"wisp-help-section"});heading(card,key);return card;};
  const purpose=section("help.purpose");paragraph(purpose,"help.purposeBody");
  const name=section("help.name");paragraph(name,"help.nameBody");paragraph(name,"help.nameBoundary");
  const principle=section("help.how");const flow=principle.createEl("ol");
  for(const key of ["help.how1","help.how2","help.how3","help.how4"] as const)flow.createEl("li",{text:t(key)});
  const storage=section("help.storage");paragraph(storage,"help.storageBody");
  storage.createSpan({text:t("help.path"),cls:"wisp-help-label"});
  storage.createEl("code",{text:t("help.pathValue"),cls:"wisp-help-path"});paragraph(storage,"help.state");
  const devices=section("help.devices");paragraph(devices,"help.devicesBody");paragraph(devices,"help.sync");
  const modes=section("help.modes");
  const grid=modes.createDiv({cls:"wisp-help-modes"});
  for(const [name,body] of [["help.hosted","help.hostedBody"],["help.byok","help.byokBody"]] as const){
    const card=grid.createDiv({cls:"wisp-help-mode"});card.createEl("strong",{text:t(name)});paragraph(card,body);
  }
  const privacy=page.createEl("aside",{cls:"wisp-help-notice"});privacy.createEl("strong",{text:t("help.privacy")});paragraph(privacy,"help.privacyBody");
  const partial=section("help.partial");paragraph(partial,"help.partialBody");
  const frame=partial.createDiv({cls:"wisp-help-table-wrap",attr:{tabindex:"0","aria-label":t("help.partial")}});
  const table=frame.createEl("table");const row=table.createEl("thead").createEl("tr");
  for(const key of ["help.feature","help.requires","help.missing"] as const)row.createEl("th",{text:t(key),attr:{scope:"col"}});
  const tbody=table.createEl("tbody");
  for(const keys of [["help.chat","help.chatConfig","help.chatMissing"],["help.voice","help.voiceConfig","help.voiceMissing"],["help.web","help.webConfig","help.webMissing"]] as const){
    const tr=tbody.createEl("tr");tr.createEl("th",{text:t(keys[0]),attr:{scope:"row"}});
    tr.createEl("td",{text:t(keys[1])});tr.createEl("td",{text:t(keys[2])});
  }
  paragraph(partial,"help.boundary");
  const skills=section("help.skills");paragraph(skills,"help.skillsBody");
  const start=section("help.start");const steps=start.createEl("ol");
  for(const key of ["help.step1","help.step2","help.step3"] as const)steps.createEl("li",{text:t(key)});
}
