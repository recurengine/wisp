import {App, Modal, setIcon} from "obsidian";
import {I18n} from "../i18n/I18n";
import type {TrialActivation} from "./MembershipClient";

export class TrialWelcomeModal extends Modal {
 constructor(app:App,private readonly trial:TrialActivation,private readonly i18n:I18n,private readonly website:string){super(app);}
 onOpen():void {
  this.modalEl.addClass("wisp-trial-modal");
  this.setTitle(this.i18n.t("account.trialTitle",{days:String(this.trial.days)}));
  const root=this.contentEl;
  const welcome=root.createEl("p",{cls:"wisp-trial-welcome"});setIcon(welcome.createSpan({attr:{"aria-hidden":"true"}}),"circle-check");welcome.createSpan({text:this.i18n.t("account.trialWelcome")});
  root.createEl("p",{text:this.i18n.t("account.trialDescription"),cls:"wisp-trial-description"});
  const features=root.createDiv({cls:"wisp-trial-features"});
  for(const [icon,key] of [["message-square","account.trialChat"],["mic","account.trialSpeech"],["layers","account.trialCapture"]] as const){const row=features.createDiv();setIcon(row.createSpan({attr:{"aria-hidden":"true"}}),icon);row.createSpan({text:this.i18n.t(key)});}
  const until=root.createDiv({cls:"wisp-trial-until"});setIcon(until.createSpan({attr:{"aria-hidden":"true"}}),"calendar");until.createSpan({text:this.i18n.t("account.trialUntil",{time:new Date(this.trial.endsAtMs).toLocaleString()})});
  root.createEl("p",{text:this.i18n.t("account.trialNote"),cls:"wisp-trial-note"});
  const actions=root.createDiv({cls:"wisp-trial-actions"});
  const start=actions.createEl("button",{text:this.i18n.t("account.trialBegin"),cls:"mod-cta"});start.addEventListener("click",()=>this.close());
  actions.createEl("a",{text:this.i18n.t("account.viewPlans"),href:new URL("/pricing",this.website).href,attr:{target:"_blank",rel:"noopener noreferrer"}});
  start.focus();
 }
 onClose():void{this.contentEl.empty();}
}
