// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MembershipPanel } from "../src/membership/MembershipPanel";
import { MembershipClient } from "../src/membership/MembershipClient";
import { I18n } from "../src/i18n/I18n";
import { installObsidianDom } from "./helpers/obsidian-dom";
const modals: MembershipPanel[] = [];
beforeEach(installObsidianDom);
afterEach(() => {
  modals.splice(0).forEach((m) => m.destroy());
  document.body.replaceChildren();
});
const response = (value: unknown) => new Response(JSON.stringify(value));
it.each([false, true])("embedded account panel preserves purchase intent %s and clears private UI on logout", async (purchaseIntent) => {
  const secrets = new Map<string, string>();
  const client = new MembershipClient({
    secrets: {
      getSecret: (k) => secrets.get(k) ?? null,
      setSecret: (k, v) => {
        secrets.set(k, v);
      },
    },
    uuid: () => "device",
    now: () => Date.now(),
    request: async (url) => {
      if (url.endsWith("/Login"))
        return response({
          userId: "42",
          accessToken: "private-access",
          refreshToken: "private-refresh",
          accessExpiresAtMs: String(Date.now() + 300000),
          refreshExpiresAtMs: String(Date.now() + 86400000),
        });
      if (url.endsWith("/GetProfile")) return response({userId:"42",nickname:"Fly designer",email:"test@example.com"});
      if (url.endsWith("/ListPlans")) return response({plans:[{id:"plus",name:"Plus",priceCents:"990",currency:"CNY",durationDays:"30"}],channels:["CHANNEL_WECHAT_NATIVE"]});
      if (url.endsWith("/GetEntitlement"))
        return response({
          active: true,
          currentPlan: { name: "Test member" },
          subscriptionPeriods:[{planId:"plus",planName:"Purchased Plus",startsAtMs:"1796000000000",endsAtMs:"1798600000000",status:"active"},{planId:"pro",planName:"Upcoming Pro",startsAtMs:"1798600000000",endsAtMs:"1801200000000",status:"scheduled"}],
          expiresAtMs: String(Date.now() + 86400000),
        });
      if (url.endsWith("/usage"))
        return response({
          windows: [
            {
              kind: "month",
              remaining: 12345,
              limit: 24690,
              reset_at: Date.now() + 3600000,
            },
          ],
        });
      if (url.endsWith("/CreateWebLoginTicket"))
        return response({
          ticket: "x".repeat(43),
          expiresAtMs: String(Date.now() + 60000),
        });
      return response({});
    },
  });
  const modal = new MembershipPanel(document.createElement("div"), client, new I18n("en"), purchaseIntent);
  modals.push(modal);
  modal.mount();
  const root = modal.contentEl;
  const email = root.querySelector<HTMLInputElement>("input[type=email]")!;
  email.value = "test@example.com";
  email.dispatchEvent(new Event("input"));
  const code =
    root.querySelector<HTMLInputElement>("input[inputmode=numeric]") ??
    root.querySelectorAll<HTMLInputElement>("input")[1];
  code.value = "123456";
  code.dispatchEvent(new Event("input"));
  root.querySelector<HTMLButtonElement>("[data-action=login]")!.click();
  await vi.waitFor(() => expect(root.textContent).toContain("Test member"));
  await vi.waitFor(()=>expect(root.textContent).toContain("Fly designer"));
  expect(root.textContent).toContain("test@example.com");
  expect(root.textContent).toContain("Purchased Plus");
  expect(root.textContent).toContain("Upcoming Pro");
  expect(root.textContent).toContain("50%");
  expect(root.innerHTML).not.toContain("12345");
  expect(root.innerHTML).not.toContain("24690");
  expect(root.querySelector("progress")?.getAttribute("max")).toBe("100");
  await vi.waitFor(()=>expect(root.querySelector('.wisp-subscription-card select')).not.toBeNull());
  expect(root.textContent).toContain('9.90');
  expect(root.querySelector('.modal')).toBeNull();
  expect(root.querySelector('[data-action=purchase]')).toBeNull();
  expect(root.innerHTML).not.toContain("private-access");
  expect(root.innerHTML).not.toContain("private-refresh");
  root.querySelector<HTMLButtonElement>("[data-action=logout]")!.click();
  await vi.waitFor(() =>
    expect(root.querySelector("input[type=email]")).not.toBeNull(),
  );
  expect(root.textContent).not.toContain("Test member");
  expect(root.textContent).not.toContain("Fly designer");
  expect(root.textContent).not.toContain("Upcoming Pro");
  expect(root.querySelector("a.wisp-membership-purchase")).toBeNull();
});

it('normalizes percentages without exposing quota units', async () => {
  const { quotaPercentage } = await import('../src/membership/MembershipPanel');
  expect(quotaPercentage(12345,24690)).toBe(50);
  expect(quotaPercentage(-1,100)).toBe(0);
  expect(quotaPercentage(120,100)).toBe(100);
  expect(quotaPercentage(1,1000)).toBe(0.1);
  expect(quotaPercentage(10,0)).toBeNull();
  expect(quotaPercentage(NaN,100)).toBeNull();
  expect(quotaPercentage(10,Infinity)).toBeNull();
});

it('does not repaint an unmounted panel after an in-flight membership refresh', async()=>{
 const secrets=new Map<string,string>();
 let resolveMember!: (value:Response)=>void;
 const client=new MembershipClient({secrets:{getSecret:k=>secrets.get(k)??null,setSecret:(k,v)=>{secrets.set(k,v);}},uuid:()=>"device",now:()=>Date.now(),request:async url=>{
  if(url.endsWith('/Login'))return response({userId:'1',accessToken:'secret',refreshToken:'secret-refresh',accessExpiresAtMs:String(Date.now()+300000),refreshExpiresAtMs:String(Date.now()+600000)});
  if(url.endsWith('/GetEntitlement'))return new Promise(resolve=>{resolveMember=resolve;});
  return response({windows:[]});
 }});
 await client.login('test@example.com','123456');
 const root=document.createElement('div');const panel=new MembershipPanel(root,client,new I18n('en'));
 panel.mount();panel.destroy();
 resolveMember(response({active:true,currentPlan:{name:'Late account'}}));
 await new Promise(resolve=>setTimeout(resolve,0));
 expect(root.childElementCount).toBe(0);
});

it('starts the configured trial once and displays a single percent-only allowance',async()=>{
 const secrets=new Map<string,string>();let started=false,starts=0;
 const client=new MembershipClient({secrets:{getSecret:k=>secrets.get(k)??null,setSecret:(k,v)=>{secrets.set(k,v);}},uuid:()=>"test-device",now:()=>Date.now(),request:async url=>{
  if(url.endsWith('/Login'))return response({userId:'17',accessToken:'test-session',refreshToken:'test-refresh',accessExpiresAtMs:String(Date.now()+300000),refreshExpiresAtMs:String(Date.now()+600000)});
  if(url.endsWith('/trial/start')){started=true;starts++;return response({active:true});}
  if(url.endsWith('/GetEntitlement'))return response({active:started,currentPlan:started?{name:'Trial'}:undefined});
  return response({active:started,trial:started,trial_available:!started,trial_days:3,windows:started?[{kind:'trial',limit:60000000,remaining:30000000,reset_at:Date.now()+3600000}]:[]});
 }});
 await client.login('member@example.com','123456');const root=document.createElement('div');document.body.append(root);const panel=new MembershipPanel(root,client,new I18n('zh-CN'));modals.push(panel);panel.mount();
 await vi.waitFor(()=>expect(root.querySelector('[data-action="trial"]')).toBeTruthy());
 (root.querySelector('[data-action="trial"]') as HTMLButtonElement).click();
 await vi.waitFor(()=>expect(root.querySelector('.wisp-quota-percent')?.textContent).toBe('50%'));
 expect(starts).toBe(1);expect(root.querySelectorAll('.wisp-quota-card')).toHaveLength(1);expect(root.textContent).not.toContain('60000000');expect(root.querySelector('[data-action="trial"]')).toBeNull();
});

it('loads configured offers without replacing the focused login inputs',async()=>{
 let resolveCatalog!: (value:Response)=>void;
 const client=new MembershipClient({secrets:{getSecret:()=>null,setSecret:()=>{}},uuid:()=>"device",now:()=>Date.now(),request:async url=>{
  if(url.endsWith('/ListPlans'))return new Promise(resolve=>{resolveCatalog=resolve});
  return response({});
 }});
 const root=document.createElement('div');document.body.append(root);const panel=new MembershipPanel(root,client,new I18n('zh-CN'));modals.push(panel);panel.mount();
 const input=root.querySelector<HTMLInputElement>('input[type="email"]')!;input.focus();input.value='typing@example.com';input.dispatchEvent(new Event('input'));
 expect(root.querySelectorAll('.wisp-membership-feature')).toHaveLength(4);
 expect(root.querySelector<HTMLAnchorElement>('.wisp-plans-link')?.href).toMatch(/\/pricing$/);
 expect(root.textContent).not.toContain('9.9');
 resolveCatalog(response({plans:[{name:'Plus',currency:'CNY',priceCents:'990',durationDays:'30'}],trialEnabled:true,trialDays:'3'}));
 await vi.waitFor(()=>expect(root.textContent).toContain('9.9'));
 expect(root.textContent).toContain('3 天试用');expect(document.activeElement).toBe(input);expect(input.value).toBe('typing@example.com');
});

it('announces a newly granted trial once after login without persisting the notice',async()=>{
 const secrets=new Map<string,string>();let first=true;
 const client=new MembershipClient({secrets:{getSecret:k=>secrets.get(k)??null,setSecret:(k,v)=>{secrets.set(k,v)}},uuid:()=>"trial-notice",now:()=>Date.now(),request:async url=>{
  if(url.endsWith('/Login')){const activation=first?{days:'5',startsAtMs:'1000',endsAtMs:'432001000'}:undefined;first=false;return response({userId:'51',accessToken:'session',refreshToken:'refresh',accessExpiresAtMs:String(Date.now()+300000),refreshExpiresAtMs:String(Date.now()+600000),trialActivation:activation});}
  if(url.endsWith('/GetEntitlement'))return response({active:true,currentPlan:{name:'Trial'}});
  return response({windows:[]});
 }});
 const root=document.createElement('div');document.body.append(root);const announce=vi.fn();const panel=new MembershipPanel(root,client,new I18n('en'),false,announce);modals.push(panel);panel.mount();
 const [email,code]=Array.from(root.querySelectorAll('input'));email.value='new@example.com';email.dispatchEvent(new Event('input'));code.value='123456';code.dispatchEvent(new Event('input'));
 (root.querySelector('[data-action="login"]') as HTMLButtonElement).click();
 await vi.waitFor(()=>expect(announce).toHaveBeenCalledTimes(1));expect(announce.mock.calls[0][0].days).toBe(5);
 expect([...secrets.values()].join('')).not.toContain('trialActivation');expect(await client.login('new@example.com','123456')).toBeUndefined();expect(announce).toHaveBeenCalledTimes(1);
});
