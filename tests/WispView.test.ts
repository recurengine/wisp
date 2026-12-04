// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("obsidian", async (original) => ({
  ...await original<object>(),
  ItemView: class {
    app = { workspace: { on: () => ({}) } };
    containerEl: HTMLElement;
    constructor(leaf: { containerEl: HTMLElement }) { this.containerEl = leaf.containerEl; }
    registerDomEvent(element: HTMLElement, name: string, callback: EventListener) { element.addEventListener(name, callback); }
    registerEvent() {}
  },
  Modal: class {},
  Notice: class {},
  Platform: { isMobile: true },
  setIcon: () => {},
  MarkdownRenderer: { render: async (_app: unknown, text: string, element: HTMLElement) => { element.textContent = text; } }
}));
import { MembershipClient } from "../src/membership/MembershipClient";
import { WispView } from "../src/views/WispView";
import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
import { LiteAgentToolRegistry } from "../src/core/LiteAgentToolRegistry";
import type { LiteAgentProvider } from "../src/core/LiteAgentTypes";
import { SessionStore } from "../src/sessions/SessionStore";
import { I18n } from "../src/i18n/I18n";
import { installObsidianDom } from "./helpers/obsidian-dom";

const views: WispView[] = [];
beforeEach(installObsidianDom);
afterEach(async () => { for (const view of views.splice(0)) await view.onClose(); document.body.replaceChildren(); });
async function openView(store: SessionStore, runtime: LiteAgentRuntime, membership?: ConstructorParameters<typeof WispView>[1]["membership"], configured: boolean | (() => boolean) = true, getLocalSkills?: ConstructorParameters<typeof WispView>[1]["getLocalSkills"], getSessionTabsEnabled?: () => boolean) {
  const root = document.createElement("div");
  root.append(document.createElement("div"), document.createElement("div"));
  document.body.append(root);
  const view = new WispView({ containerEl: root } as never, {
    createRuntime: () => runtime, getMaxSteps: () => 10, requestToolApproval: async () => "approve",
    isDebugMode: () => false, isConfigured: () => typeof configured === "function" ? configured() : configured, openSettings: () => {},
    mobileLayout: "side", createTranscriptionProvider: () => null,
    sessionStore: store, i18n: new I18n("en"), membership, getLocalSkills, getSessionTabsEnabled
  });
  views.push(view);
  await view.onOpen();
  return { view, root };
}
function send(root: HTMLElement, text: string) {
  const input = root.querySelector("textarea")!;
  input.value = text;
  input.dispatchEvent(new Event("input"));
  root.querySelector<HTMLButtonElement>(".wisp-chat-send")!.click();
}
function storage() {
  let data: unknown = {};
  return { loadData: async () => structuredClone(data), saveData: async (next: unknown) => { data = structuredClone(next); } };
}

describe("WispView recovery", () => {
  it("keeps one collapsed operation summary before the answer, including after reopening", async () => {
    const store = new SessionStore(storage() as never);
    await store.load();
    const tools = new LiteAgentToolRegistry();
    tools.register({ name: "read", description: "Read", parameters: { type: "object", properties: {} },
      execute: async () => ({ ok: true, value: "note" }) });
    let calls = 0;
    const runtime = new LiteAgentRuntime({ async *stream() {
      if (++calls % 2 === 1) yield { type: "tool_call", id: `read-${calls}`, name: "read", arguments: {} };
      else yield { type: "text", text: "Here is the answer." };
    } }, tools);
    const first = await openView(store, runtime);
    for (const input of ["Read one", "Read two"]) {
      send(first.root, input);
      await vi.waitFor(() => expect(first.root.querySelectorAll(".wisp-run-record")).toHaveLength(input === "Read one" ? 1 : 2));
    }
    const verify = (root: HTMLElement) => {
      expect(root.querySelectorAll(".wisp-chat-tool")).toHaveLength(0);
      const records = root.querySelectorAll<HTMLDetailsElement>(".wisp-run-record");
      expect(records).toHaveLength(2);
      for (const record of records) {
        expect(record.open).toBe(false);
        expect(record.parentElement?.nextElementSibling?.textContent).toContain("Here is the answer.");
      }
    };
    verify(first.root);
    await first.view.onClose();
    first.root.remove();
    verify((await openView(store, runtime)).root);
  });

  it("shows persisted operations after reopening and continues without repeating a write", async () => {
    const plugin = storage();
    const store = new SessionStore(plugin as never);
    await store.load();
    let writes = 0;
    const tools = new LiteAgentToolRegistry();
    tools.register({ name: "append", description: "Append", parameters: { type: "object", properties: {} }, mutates: true,
      execute: async () => { writes++; return { ok: true, value: "written" }; } });
    let calls = 0;
    const provider: LiteAgentProvider = { async *stream() {
      if (++calls === 1) yield { type: "tool_call", id: "write", name: "append", arguments: {} };
      else throw new Error("Network disconnected");
    } };
    const first = await openView(store, new LiteAgentRuntime(provider, tools));
    send(first.root, "Append once");
    await vi.waitFor(() => expect(first.root.querySelector(".wisp-run-records")?.textContent).toContain("Succeeded"));
    await first.view.onClose();
    first.root.remove();
    const restored = new SessionStore(plugin as never);
    await restored.load();
    const resumed: LiteAgentProvider = { async *stream(request) {
      expect(request.messages.some((message) => message.role === "tool")).toBe(true);
      yield { type: "text", text: "Finished remaining work." };
    } };
    const second = await openView(restored, new LiteAgentRuntime(resumed, tools));
    expect(second.root.querySelector(".wisp-run-records")?.textContent).toContain("Succeeded");
    second.root.querySelector<HTMLButtonElement>(".wisp-run-records button")!.click();
    await vi.waitFor(() => expect(restored.active().runs[0].status).toBe("completed"));
    expect(writes).toBe(1);
    expect(second.root.textContent).toContain("Finished remaining work.");
  });

  it("keeps send disabled until a stopped in-flight write and its record settle", async () => {
    const store = new SessionStore(storage() as never);
    await store.load();
    let started = false;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const tools = new LiteAgentToolRegistry();
    tools.register({ name: "append", description: "Append", parameters: { type: "object", properties: {} }, mutates: true,
      execute: async () => { started = true; await pending; return { ok: true, value: "written" }; } });
    const provider: LiteAgentProvider = { async *stream() { yield { type: "tool_call", id: "write", name: "append", arguments: {} }; } };
    const { root, view } = await openView(store, new LiteAgentRuntime(provider, tools));
    send(root, "Append");
    await vi.waitFor(() => expect(started).toBe(true));
    root.querySelector<HTMLButtonElement>(".wisp-chat-stop")!.click();
    send(root, "Do not start this yet");
    expect(root.querySelector<HTMLButtonElement>(".wisp-chat-send")!.disabled).toBe(true);
    expect(root.textContent).toContain("Stopping");
    let closed = false;
    const closing = view.onClose().then(() => { closed = true; });
    await Promise.resolve();
    expect(closed).toBe(false);
    finish();
    await closing;
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(".wisp-chat-send")!.disabled).toBe(false));
    expect(store.active().runs).toHaveLength(1);
    expect(store.active().runs[0].operations[0].status).toBe("succeeded");
    expect(store.active().runs[0].status).toBe("stopped");
  });

  it("approves every remaining write after an approve-all decision without re-prompting", async () => {
    const store = new SessionStore(storage() as never);
    await store.load();
    const executed: string[] = [];
    const tools = new LiteAgentToolRegistry();
    tools.register({ name: "write", description: "Write", parameters: { type: "object", properties: {} }, mutates: true,
      execute: async (args) => { executed.push(String(args.path)); return { ok: true, value: "written" }; } });
    let calls = 0;
    const provider: LiteAgentProvider = { async *stream() {
      calls += 1;
      if (calls === 1) {
        yield { type: "tool_call", id: "w1", name: "write", arguments: { path: "a.md" } };
        yield { type: "tool_call", id: "w2", name: "write", arguments: { path: "b.md" } };
        yield { type: "done", finishReason: "tool_calls" };
      } else {
        yield { type: "text", text: "Done." };
        yield { type: "done", finishReason: "stop" };
      }
    } };
    let approvals = 0;
    const root = document.createElement("div");
    root.append(document.createElement("div"), document.createElement("div"));
    document.body.append(root);
    const view = new WispView({ containerEl: root } as never, {
      createRuntime: () => new LiteAgentRuntime(provider, tools), getMaxSteps: () => 10,
      requestToolApproval: async () => { approvals += 1; return "approve-all"; },
      isDebugMode: () => false, isConfigured: () => true, openSettings: () => {},
      mobileLayout: "side", createTranscriptionProvider: () => null,
      sessionStore: store, i18n: new I18n("en")
    });
    views.push(view);
    await view.onOpen();
    send(root, "Write both");
    await vi.waitFor(() => expect(executed).toEqual(["a.md", "b.md"]));
    expect(approvals).toBe(1);
  });
});

describe("composer shortcuts", () => {
  it.each(["ctrlKey", "metaKey"])("sends with %s + Enter and keeps plain Enter", async (modifier) => {
    const store = new SessionStore(storage() as never);
    await store.load();
    let calls = 0;
    const runtime = new LiteAgentRuntime({ async *stream() { calls++; yield { type: "text", text: "OK" }; } }, new LiteAgentToolRegistry());
    const { root } = await openView(store, runtime);
    expect(root.querySelector(".wisp-chat-header .wisp-chat-session-bar")).not.toBeNull();
    expect(root.querySelector(".wisp-chat-composer .wisp-chat-session-bar")).toBeNull();
    expect(root.querySelector(".wisp-account-bar")).toBeNull();
    const input = root.querySelector("textarea")!;
    input.value = "Hello";
    input.dispatchEvent(new Event("input"));
    const plain = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(calls).toBe(0);
    const shortcut = new KeyboardEvent("keydown", { key: "Enter", [modifier]: true, bubbles: true, cancelable: true });
    input.dispatchEvent(shortcut);
    expect(shortcut.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(calls).toBe(1));
  });
});

describe("conversation reading position", () => {
  it("does not drag history readers down as new text arrives", async () => {
    const store = new SessionStore(storage() as never);
    await store.load();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const runtime = new LiteAgentRuntime({ async *stream() {
      yield { type: "text", text: "First" };
      await gate;
      yield { type: "text", text: " second" };
    } }, new LiteAgentToolRegistry());
    const { root } = await openView(store, runtime);
    const transcript = root.querySelector<HTMLElement>(".wisp-chat-transcript")!;
    Object.defineProperty(transcript, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(transcript, "clientHeight", { configurable: true, value: 400 });
    send(root, "Hello");
    await vi.waitFor(() => expect(root.textContent).toContain("First"));
    transcript.scrollTop = 300;
    transcript.dispatchEvent(new Event("scroll"));
    release();
    await vi.waitFor(() => expect(root.textContent).toContain("First second"));
    expect(transcript.scrollTop).toBe(300);
  });
});

it("shows pricing on a quota failure and after reopening, without the generic English reply",async()=>{
 const store=new SessionStore(storage() as never);await store.load();
 const runtime=new LiteAgentRuntime({async *stream(){throw Object.assign(new Error("5 小时额度剩余不足以预留本次请求。"),{code:"hosted_quota_exceeded"});yield {type:"done"};}},new LiteAgentToolRegistry());
 const membership={client:{config:{website:"https://example.com"},signedIn:true,subscribe:()=>()=>{}} as never,open:()=>{}};
 const {root}=await openView(store,runtime,membership);send(root,"test");
 await vi.waitFor(()=>expect(root.querySelector<HTMLAnchorElement>(".wisp-quota-upgrade")?.href).toBe("https://example.com/pricing"));
 expect(root.textContent).not.toContain("I couldn't complete that request.");
 await vi.waitFor(()=>expect(store.active().runs.at(-1)?.status).toBe("failed"));
 const reopened=await openView(store,runtime,membership);
 expect(reopened.root.querySelector<HTMLAnchorElement>(".wisp-quota-upgrade")?.href).toBe("https://example.com/pricing");
});

it("guides an unauthenticated chat to sign in or configure a key", async () => {
  const store = new SessionStore(storage() as never);
  await store.load();
  const open = vi.fn();
  const runtime = new LiteAgentRuntime({ async *stream() {
    await Promise.resolve();
    throw new Error("auth");
    yield { type: "text", text: "unreachable" };
  } }, new LiteAgentToolRegistry());
  const { root } = await openView(store, runtime, { client: {} as never, open });
  send(root, "Hello");
  await vi.waitFor(() => expect(root.querySelector(".wisp-chat-setup-text")?.textContent).toContain("Before chatting"));
  expect(root.querySelector(".wisp-chat-error")).toBeNull();
  expect(root.querySelector(".wisp-chat-setup pre")).toBeNull();
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".wisp-chat-setup button")];
  expect(buttons.some(b => b.textContent === "Configure API key")).toBe(true);
  buttons.find(b => b.textContent === "Sign in")!.click();
  expect(open).toHaveBeenCalledWith(false);
});


it("shows setup guidance immediately when opening an unconfigured plugin", async () => {
  const store = new SessionStore(storage() as never);
  await store.load();
  const runtime = new LiteAgentRuntime({ async *stream() { yield { type: "text", text: "unused" }; } }, new LiteAgentToolRegistry());
  const open = vi.fn();
  const { root } = await openView(store, runtime, { client: {} as never, open }, false);
  expect(root.querySelector(".wisp-chat-setup-text")?.textContent).toContain("Before chatting");
  expect(root.querySelector(".wisp-chat-error")).toBeNull();
  expect(root.querySelector("textarea")?.value).toBe("");
  [...root.querySelectorAll<HTMLButtonElement>(".wisp-chat-setup button")].find(b => b.textContent === "Sign in")!.click();
  expect(open).toHaveBeenCalledWith(false);
});

it("copies a foreign conversation before sending instead of continuing its original run",async()=>{
 const foreign={id:"other-session",ownerDevice:"other-device",title:"Other topic",createdAt:1,updatedAt:1,history:[{role:"user",content:"original question"},{role:"assistant",content:"original answer"}],runs:[]};
 const persistence={deviceId:"local-device",load:async()=>({sessions:[foreign],activeSessionId:"other-session",migrated:true}),save:async()=>{}};
 const store=new SessionStore(storage() as never,()=>1000,persistence);
 await store.load(); await store.switchTo("other-session");
 const runtime=new LiteAgentRuntime({async *stream(request){
  expect(request.messages.some(message=>message.content==="original answer")).toBe(true);
  yield {type:"text",text:"local answer"};
 }},new LiteAgentToolRegistry());
 const {root}=await openView(store,runtime); send(root,"continue here");
 await vi.waitFor(()=>expect(store.active().history.some(message=>message.content==="local answer")).toBe(true));
 expect(store.active().id).not.toBe("other-session");
 expect(store.list().find(session=>session.id==="other-session")?.history).toEqual(foreign.history);
 expect(root.textContent).toContain("Other device (read-only)");
});

it("refreshes the open chat after login without losing the draft or requiring reopen",async()=>{
 const secrets=new Map<string,string>();
 const client=new MembershipClient({secrets:{getSecret:key=>secrets.get(key)??null,setSecret:(key,value)=>{secrets.set(key,value);}},uuid:()=>"device",now:()=>1000,
 request:async()=>Response.json({userId:"1",accessToken:"access",refreshToken:"refresh",accessExpiresAtMs:"9999999999999",refreshExpiresAtMs:"9999999999999"})});
 const store=new SessionStore(storage() as never);await store.load();
 const runtime=new LiteAgentRuntime({async *stream(){yield {type:"text",text:"answer"};}},new LiteAgentToolRegistry());
 const {view,root}=await openView(store,runtime,{client,open:()=>{}},()=>client.signedIn);
 expect(root.querySelector(".wisp-chat-setup")).not.toBeNull();
 expect(root.querySelector(".wisp-chat-welcome")).not.toBeNull();
 expect(root.querySelectorAll(".wisp-chat-examples button")).toHaveLength(3);
 const input=root.querySelector("textarea")!;input.value="my draft";
 await client.login("test@example.com","123456");
 expect(root.querySelector(".wisp-chat-setup")).toBeNull();expect(input.value).toBe("my draft");
 expect(root.querySelectorAll(".wisp-chat-welcome")).toHaveLength(1);
 expect(root.querySelectorAll(".wisp-chat-examples button")).toHaveLength(3);
 await client.logout();
 expect(root.querySelector(".wisp-chat-setup")).not.toBeNull();
 expect(root.querySelectorAll(".wisp-chat-welcome")).toHaveLength(1);
 await view.onClose();await client.logout();
});

it("shows and selects a new conversation tab after clicking plus",async()=>{
 const store=new SessionStore(storage() as never);await store.load();const previous=store.active().id;
 const runtime=new LiteAgentRuntime({async *stream(){yield {type:"text",text:"unused"};}},new LiteAgentToolRegistry());
 const {root}=await openView(store,runtime);
 root.querySelector<HTMLButtonElement>(".wisp-chat-new-session")!.click();
 await vi.waitFor(()=>expect(root.querySelectorAll(".wisp-chat-session-tab")).toHaveLength(2));
 expect(store.active().id).not.toBe(previous);
 expect(root.querySelectorAll(".wisp-chat-session-tab.is-active")).toHaveLength(1);
});

it("selects a local skill from slash menu without sending or clearing the draft",async()=>{
 const store=new SessionStore(storage() as never);await store.load();let requests=0;const runtime=new LiteAgentRuntime({async *stream(){requests++;yield {type:"text",text:"ok"};}},new LiteAgentToolRegistry());
 const {root}=await openView(store,runtime,undefined,true,async()=>[{id:"local.test",name:"整理笔记",description:"按步骤整理",status:"可用"} as never]);
 const input=root.querySelector("textarea")!;input.value="/";input.dispatchEvent(new Event("input"));
 await vi.waitFor(()=>expect(root.querySelector(".wisp-skill-option")).toBeTruthy());root.querySelector<HTMLButtonElement>(".wisp-skill-option")!.click();
 expect(input.value).toBe("/local.test ");expect(root.querySelector<HTMLElement>(".wisp-skill-menu")!.hidden).toBe(true);expect(requests).toBe(0);
});

it("allows closing a read-only device tab locally instead of presenting a disabled delete button",async()=>{
 const foreign={id:'phone-session',ownerDevice:'phone',title:'Phone chat',createdAt:1,updatedAt:1,history:[{role:'user',content:'phone history'}],runs:[]};let closed=false;
 const persistence={deviceId:'desktop',load:async()=>({sessions:closed?[]:[foreign],activeSessionId:'',migrated:true}),save:async()=>{},setForeignSessionClosed:(_owner:string,_id:string,value:boolean)=>{closed=value;}};
 const store=new SessionStore(storage() as never,()=>100,persistence);await store.load();const runtime=new LiteAgentRuntime({async *stream(){yield {type:'text',text:'unused'};}},new LiteAgentToolRegistry());const {root}=await openView(store,runtime);
 const tab=[...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(t=>t.textContent?.includes('Phone chat'))!;const close=tab.querySelector<HTMLButtonElement>('.wisp-chat-session-tab-close')!;expect(close.disabled).toBe(false);close.click();await vi.waitFor(()=>expect(root.textContent).not.toContain('Phone chat'));expect(closed).toBe(true);
});
it('prepares a skill draft without sending and preserves an existing task draft',async()=>{
 const store=new SessionStore(storage() as never);await store.load();let calls=0;const runtime=new LiteAgentRuntime({async *stream(){calls++;yield {type:'text',text:'unused'};}},new LiteAgentToolRegistry());const {view,root}=await openView(store,runtime);const input=root.querySelector('textarea')!;input.value='整理我的读书笔记';
 expect(view.prepareSkillDraft('builtin.note-summary','请整理指定笔记')).toBe(true);expect(input.value).toBe('/builtin.note-summary 整理我的读书笔记');expect(calls).toBe(0);
});

it("shows only the active tab when disabled and restores all tabs without losing sessions", async () => {
  const store = new SessionStore(storage() as never); await store.load();
  await store.create();
  const runtime = new LiteAgentRuntime({async *stream(){yield {type:"text",text:"unused"};}},new LiteAgentToolRegistry());
  let enabled = false;
  const {view, root} = await openView(store,runtime,undefined,true,undefined,()=>enabled);
  const count=store.list().length;
  expect(count).toBeGreaterThan(1);
  expect(root.querySelectorAll(".wisp-chat-session-tab")).toHaveLength(1);
  const add=root.querySelector<HTMLButtonElement>(".wisp-chat-new-session")!;
  expect(add.hidden).toBe(true);
  add.click(); await new Promise(resolve=>setTimeout(resolve,0));
  expect(store.list()).toHaveLength(count);
  enabled=true; view.refreshExternalSessions();
  expect(add.hidden).toBe(false);
  expect(root.querySelectorAll(".wisp-chat-session-tab")).toHaveLength(count);
  expect(store.list()).toHaveLength(count);
});
