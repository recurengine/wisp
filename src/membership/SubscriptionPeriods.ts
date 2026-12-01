import type {I18n} from "../i18n/I18n";
import type {SubscriptionPeriod} from "./MembershipClient";

export function renderSubscriptionPeriods(parent:HTMLElement,periods:readonly SubscriptionPeriod[],i18n:I18n):void{
 if(!periods.length)return;
 const section=parent.createDiv({cls:"wisp-subscription-periods"});
 section.createEl("h3",{text:i18n.t("account.periods")});
 const list=section.createEl("ol");
 let expanded=false;
 const more=periods.length>3?section.createEl("button",{attr:{type:"button","aria-expanded":"false"}}):undefined;
 function render():void{
  list.replaceChildren();
  for(const period of expanded?periods:periods.slice(0,3)){
   const row=list.createEl("li");const header=row.createDiv({cls:"wisp-period-heading"});
   header.createEl("strong",{text:period.planName});
   header.createSpan({text:i18n.t(period.status==="active"?"account.periodActive":"account.periodScheduled"),cls:period.status==="active"?"wisp-period-state is-active":"wisp-period-state"});
   row.createEl("p",{text:`${formatPeriodDate(period.startsAtMs)} — ${formatPeriodDate(period.endsAtMs)}`,cls:"wisp-period-range"});
  }
  if(more){more.textContent=i18n.t(expanded?"account.periodsLess":"account.periodsMore",{count:String(periods.length)});more.setAttribute("aria-expanded",String(expanded));}
 }
 more?.addEventListener("click",()=>{expanded=!expanded;render();});render();
}
function formatPeriodDate(value:string):string{
 const time=Number(value);if(!Number.isFinite(time)||time<=0)return "—";
 return new Date(time).toLocaleString(undefined,{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
}
