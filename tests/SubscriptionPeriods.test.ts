// @vitest-environment happy-dom
import {beforeEach,it,expect} from "vitest";
import {installObsidianDom} from "./helpers/obsidian-dom";
import {I18n} from "../src/i18n/I18n";
import {renderSubscriptionPeriods} from "../src/membership/SubscriptionPeriods";
beforeEach(installObsidianDom);
it("shows purchased periods in order with distinct active and scheduled states and expands a long list",()=>{
 const root=document.createElement("div");
 const rows=Array.from({length:5},(_,i)=>({planId:"plus",planName:`Plus ${i+1}`,startsAtMs:String(Date.UTC(2026,11,i+1)),endsAtMs:String(Date.UTC(2026,11,i+2)),status:i===0?"active":"scheduled"}));
 renderSubscriptionPeriods(root,rows,new I18n("zh-CN"));
 expect(root.querySelectorAll("li")).toHaveLength(3);expect(root.textContent).toContain("生效中");expect(root.textContent).toContain("待生效");expect(root.textContent).not.toContain("Plus 4");
 root.querySelector<HTMLButtonElement>("button")!.click();expect(root.querySelectorAll("li")).toHaveLength(5);expect(root.textContent).toContain("Plus 5");
 root.querySelector<HTMLButtonElement>("button")!.click();expect(root.querySelectorAll("li")).toHaveLength(3);
});
it("does not invent paid records for trial or empty membership and renders plan names as text",()=>{
 const root=document.createElement("div");renderSubscriptionPeriods(root,[],new I18n("zh-CN"));expect(root.childElementCount).toBe(0);
 renderSubscriptionPeriods(root,[{planId:"p",planName:'<img src=x>',startsAtMs:"0",endsAtMs:"0",status:"scheduled"}],new I18n("zh-CN"));
 expect(root.querySelector("img")).toBeNull();expect(root.textContent).toContain('<img src=x>');
});
