import { expect, it } from "vitest";
import { DeviceSessionFiles } from "../src/sessions/DeviceSessionFiles";
import { SessionStore } from "../src/sessions/SessionStore";

function fixture() {
  const files = new Map<string,string>(); const folders = new Set<string>();
  const adapter = {
    exists: async (path:string) => files.has(path) || folders.has(path),
    mkdir: async (path:string) => { folders.add(path); },
    read: async (path:string) => { if(!files.has(path)) throw new Error("missing file"); return files.get(path)!; },
    write: async (path:string, text:string) => { files.set(path,text); },
    remove: async (path:string) => { files.delete(path); },
    list: async (path:string) => ({
      files: [...files.keys()].filter(key => key.slice(0,key.lastIndexOf("/"))===path),
      folders: [...folders].filter(key => key.slice(0,key.lastIndexOf("/"))===path)
    })
  };
  const device = (showForeign = true) => {
    const local = new Map<string,unknown>();
    const app = { vault:{adapter}, loadLocalStorage:(key:string)=>local.get(key) ?? null, saveLocalStorage:(key:string,value:unknown)=>local.set(key,value) };
    if (showForeign) app.saveLocalStorage("deepdian-show-foreign-conversations", true);
    const persistence = new DeviceSessionFiles(app as never);
    const plugin = { loadData: async()=>({}), saveData: async()=>{throw new Error("sessions must not write plugin data");} };
    const store = new SessionStore(plugin as never, ()=>1000,persistence);
    return {store,persistence,app,plugin};
  };
  return {files,device};
}

it("keeps two devices in separate Markdown files and forks read-only history",async()=>{
 const f=fixture(), desktop=f.device(), mobile=f.device();
 await desktop.store.load(); const desktopId=desktop.store.active().id;
 await desktop.store.updateHistory(desktopId,[{role:"user",content:"desktop question"},{role:"assistant",content:"answer"}]);
 await mobile.store.load(); const mobileId=mobile.store.active().id;
 expect(mobileId).not.toBe(desktopId); expect(mobile.store.isReadOnly(desktopId)).toBe(true);
 const original=[...f.files].find(([path])=>path.endsWith(".md") && path.includes(`/${desktop.persistence.deviceId}/`))!;
 expect(original[1]).toContain("## 用户\n\ndesktop question");
 await mobile.store.updateHistory(mobileId,[{role:"user",content:"mobile question"}]);
 await mobile.store.rename(desktopId,"overwrite"); expect(await mobile.store.delete(desktopId)).toBe(false);
 await mobile.store.switchTo(desktopId); const copy=await mobile.store.forkActive();
 expect(copy.history).toEqual(desktop.store.active().history); expect(copy.runs).toEqual([]);
 expect(mobile.store.isReadOnly(copy.id)).toBe(false);
 await mobile.store.updateHistory(copy.id,[...copy.history,{role:"user",content:"continue locally"}]);
 expect(f.files.get(original[0])).toBe(original[1]);
 const restored = new SessionStore(desktop.plugin as never,()=>1000,new DeviceSessionFiles(desktop.app as never));
 await restored.load(); expect(restored.active().id).toBe(desktopId);
 expect(restored.isReadOnly(copy.id)).toBe(true);
 expect([...f.files.keys()].filter(path=>path.endsWith(".md"))).toHaveLength(3);
});

it("imports legacy history once without modifying the original plugin data",async()=>{
 const f=fixture(), d=f.device();
 const legacy={sessions:[{id:"old",title:"old",history:[{role:"user",content:"legacy"}]}]};
 const plugin={loadData:async()=>structuredClone(legacy),saveData:async()=>{throw new Error("legacy must be preserved");}};
 const initial=new SessionStore(plugin as never,()=>1000,d.persistence); await initial.load();
 const count=f.files.size;
 const restored=new SessionStore(plugin as never,()=>1000,new DeviceSessionFiles(d.app as never)); await restored.load();
 expect(f.files.size).toBe(count); expect(restored.list().filter(s=>s.title==="old")).toHaveLength(1);
 expect(legacy.sessions[0].history[0].content).toBe("legacy");
});

it("retains device ordering and refreshes foreign files without changing local history",async()=>{
 const f=fixture(), a=f.device(),b=f.device(); await a.store.load(); const first=a.store.active().id;
 const second=await a.store.create(); await a.store.reorder(second.id,0);
 const restored=new SessionStore(a.plugin as never,()=>1000,new DeviceSessionFiles(a.app as never)); await restored.load();
 expect(restored.list()[0].id).toBe(second.id);
 await b.store.load(); await b.store.updateHistory(b.store.active().id,[{role:"user",content:"new remote"}]);
 await restored.refreshOtherDevices();
 expect(restored.list().some(s=>s.history[0]?.content==="new remote")).toBe(true);
 expect(restored.list().some(s=>s.id===first)).toBe(true);
});

it("retries a partially completed migration without duplicating imported conversations",async()=>{
 const f=fixture(),d=f.device(); const original=d.app.saveLocalStorage;
 d.app.saveLocalStorage=(key,value)=>{if(key==="deepdian-conversations-migrated")throw new Error("local storage failure");return original(key,value);};
 const plugin={loadData:async()=>({sessions:[{id:"legacy",title:"legacy",history:[{role:"user",content:"saved"}]}]}),saveData:async()=>{}};
 await expect(new SessionStore(plugin as never,()=>1000,d.persistence).load()).rejects.toThrow("local storage failure");
 const paths=[...f.files.keys()]; d.app.saveLocalStorage=original;
 const retry=new SessionStore(plugin as never,()=>1000,new DeviceSessionFiles(d.app as never)); await retry.load();
 expect([...f.files.keys()]).toEqual(paths); expect(retry.list()).toHaveLength(1);
});

it("refuses to replace a corrupt local snapshot",async()=>{
 const f=fixture(),d=f.device(); await d.store.load();
 const path=[...f.files.keys()].find(path=>path.endsWith(".json"))!; f.files.set(path,"incomplete local content");
 const restored=new SessionStore(d.plugin as never,()=>1000,new DeviceSessionFiles(d.app as never));
 await expect(restored.load()).rejects.toThrow();
 expect(f.files.get(path)).toBe("incomplete local content");
});

it("keeps local conversations usable while another device file is incomplete",async()=>{
 const f=fixture(),a=f.device(),b=f.device(); await a.store.load(); await b.store.load();
 const remote=[...f.files.keys()].find(path=>path.includes(`/${a.persistence.deviceId}/`) && path.endsWith(".json"))!;
 f.files.set(remote,"partial sync");
 const restored=new SessionStore(b.plugin as never,()=>1000,new DeviceSessionFiles(b.app as never));
 await restored.load(); expect(restored.active().ownerDevice).toBe(b.persistence.deviceId);
 expect(f.files.get(remote)).toBe("partial sync");
});

it("writes readable date-named transcripts without tool or internal recovery data",async()=>{
 const f=fixture(),d=f.device();await d.store.load();const id=d.store.active().id;
 await d.store.saveRun(id,{id:"run-private",input:"visible question",status:"completed",operations:[],messages:[
 {role:"user",content:"visible question"},
 {role:"assistant",content:"",toolCalls:[{id:"call-private",name:"read_note",arguments:{}}]},
 {role:"tool",content:"private tool result",toolCallId:"call-private",name:"read_note"},
 {role:"system",content:"private instruction"},
 {role:"assistant",content:"visible answer"}
 ]});
 const markdown=[...f.files].find(([path])=>path.endsWith(".md"))!;
 expect(markdown[0]).toMatch(/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3} visible question\.md$/);
 expect(markdown[1]).toContain("对话开始：");
 expect(markdown[1]).toContain("最后更新：");
 expect(markdown[1]).toContain("## 用户\n\nvisible question\n\n## Deepdian Agent助手\n\nvisible answer\n");
 expect(markdown[1]).not.toContain("private");expect(markdown[1]).not.toContain("<!--");
 const restored=new SessionStore(d.plugin as never,()=>1000,new DeviceSessionFiles(d.app as never));await restored.load();
 expect(restored.active().runs[0].messages.some(message=>message.role==="tool")).toBe(true);
});

it("clearing history removes its old files and starts a new identity",async()=>{
 const f=fixture(),d=f.device();await d.store.load();const old=d.store.active().id;
 await d.store.updateHistory(old,[{role:"user",content:"old conversation"}]);
 const oldPaths=[...f.files.keys()];await d.store.clearHistory(old);
 expect(d.store.active().id).not.toBe(old);expect(d.store.active().title).toBe("New chat");
 expect(oldPaths.every(path=>!f.files.has(path))).toBe(true);
 await d.store.updateHistory(d.store.active().id,[{role:"user",content:"new topic"}]);
 expect([...f.files.keys()].some(path=>path.endsWith(" new topic.md"))).toBe(true);
});

it("upgrades encoded legacy Markdown into a readable transcript plus recovery state",async()=>{
 const f=fixture(),d=f.device();await d.store.load();
 const session={...d.store.active(),title:"旧对话",history:[{role:"user",content:"真正的问题"},{role:"assistant",content:"真正的回答"}]};
 f.files.clear();
 const old=`Deepdian/conversations/${d.persistence.deviceId}/${session.id}.md`;
 f.files.set(old,"# unreadable\n<!-- deepdian-session-v1:"+encodeURIComponent(JSON.stringify(session))+" -->\n");
 const restored=new SessionStore(d.plugin as never,()=>1000,new DeviceSessionFiles(d.app as never));await restored.load();
 expect(f.files.has(old)).toBe(false);
 const transcript=[...f.files].find(([path])=>path.endsWith(".md"))!;
 expect(transcript[0]).toContain(" 旧对话.md");expect(transcript[1]).toContain("真正的问题");
 expect(transcript[1]).not.toContain("deepdian-session-v1");
 expect(restored.active().history).toEqual(session.history);
 expect([...f.files.keys()].some(path=>path.includes("/.state/")&&path.endsWith(".json"))).toBe(true);
});

it("uses readable device/account directories while keeping stable ownership",async()=>{
 const f=fixture(),d=f.device();await d.store.load();const id=d.store.active().id;
 await d.store.updateHistory(id,[{role:"user",content:"question",timestamp:1000},{role:"assistant",content:"answer",timestamp:2000}]);
 const files=new DeviceSessionFiles(d.app as never,()=>({deviceType:"macOS",account:"user@example.com"}));
 const restored=new SessionStore(d.plugin as never,()=>1000,files);await restored.load();
 expect(restored.active().id).toBe(id);
 const paths=[...f.files.keys()];
 expect(paths.some(path=>path.includes(`/macOS-user@example.com-${files.deviceId.slice(0,8)}/`))).toBe(true);
 expect(paths.some(path=>path.includes(`/${files.deviceId}/`))).toBe(false);
 const markdown=[...f.files].find(([path])=>path.endsWith(".md"))![1];
 expect(markdown).toContain("## Deepdian Agent助手 · ");expect(markdown).toContain("## 用户 · ");
 const other=f.device();await other.store.load();expect(other.store.isReadOnly(id)).toBe(true);
});

it("does not remove old device directories through the adapter when relocating or creating",async()=>{
 const f=fixture(),d=f.device();await d.store.load();
 Object.assign(d.app.vault.adapter,{rmdir:async()=>{throw new Error("EISDIR: rm cannot remove a directory");}});
 const files=new DeviceSessionFiles(d.app as never,()=>({deviceType:"macOS",account:"user@example.com"}));
 const restored=new SessionStore(d.plugin as never,()=>1000,files);
 await expect(restored.load()).resolves.toBeUndefined();
 await expect(restored.create()).resolves.toHaveProperty("title","New chat");
});

it("closes a foreign tab locally across refresh and restart without deleting its source, and can restore it",async()=>{
 const f=fixture(),phone=f.device(),computer=f.device();await phone.store.load();const remoteId=phone.store.active().id;await phone.store.updateHistory(remoteId,[{role:'user',content:'phone history'}]);await computer.store.load();await computer.store.switchTo(remoteId);
 const original=new Map(f.files);expect(await computer.store.closeForeignSession(remoteId)).toBe(true);expect(computer.store.list().some(s=>s.id===remoteId)).toBe(false);expect(computer.store.isReadOnly(computer.store.active().id)).toBe(false);
 for(const [path,content] of original)if(path.includes(`/${phone.persistence.deviceId}/`))expect(f.files.get(path)).toBe(content);
 await phone.store.updateHistory(remoteId,[{role:'user',content:'phone history'},{role:'assistant',content:'updated remotely'}]);await computer.store.refreshOtherDevices();expect(computer.store.list().some(s=>s.id===remoteId)).toBe(false);
 const restored=new SessionStore(computer.plugin as never,()=>1000,new DeviceSessionFiles(computer.app as never));await restored.load();expect(restored.list().some(s=>s.id===remoteId)).toBe(false);expect(restored.hasClosedForeignSessions()).toBe(true);
 await restored.restoreClosedForeignSessions();expect(restored.list().some(s=>s.id===remoteId)).toBe(true);expect(restored.hasClosedForeignSessions()).toBe(false);expect(await restored.delete(remoteId)).toBe(false);
});

it('rolls back local dismissal if tab state persistence fails',async()=>{
 const f=fixture(),phone=f.device(),computer=f.device();await phone.store.load();const remoteId=phone.store.active().id;await computer.store.load();await computer.store.switchTo(remoteId);
 const save=computer.app.saveLocalStorage;computer.app.saveLocalStorage=(key,value)=>{if(key==='deepdian-conversation-order')throw Error('disk failure');return save(key,value);};
 await expect(computer.store.closeForeignSession(remoteId)).rejects.toThrow('disk failure');expect(computer.store.active().id).toBe(remoteId);expect(computer.store.hasClosedForeignSessions()).toBe(false);
 computer.app.saveLocalStorage=save;await computer.store.refreshOtherDevices();expect(computer.store.list().some(s=>s.id===remoteId)).toBe(true);
});

it('hides foreign conversations by default with a device-local opt-in setting',async()=>{
 const f=fixture(),phone=f.device(false),computer=f.device(false);await phone.store.load();const phoneId=phone.store.active().id;await computer.store.load();const localId=computer.store.active().id;
 expect(computer.store.list().some(s=>s.id===phoneId)).toBe(false);
 computer.persistence.setShowForeignSessions(true);await computer.store.refreshOtherDevices();expect(computer.store.list().some(s=>s.id===phoneId)).toBe(true);expect(computer.store.isReadOnly(phoneId)).toBe(true);
 await computer.store.switchTo(phoneId);computer.persistence.setShowForeignSessions(false);await computer.store.refreshOtherDevices();expect(computer.store.list().some(s=>s.id===phoneId)).toBe(false);expect(computer.store.active().id).toBe(localId);
 const restored=new SessionStore(computer.plugin as never,()=>1000,new DeviceSessionFiles(computer.app as never));await restored.load();expect(restored.list().some(s=>s.id===phoneId)).toBe(false);
 expect(phone.persistence.showForeignSessions()).toBe(false);expect(f.files.has([...f.files.keys()].find(p=>p.endsWith(`/${phoneId}.json`))!)).toBe(true);
});
