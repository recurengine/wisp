import type { App } from "obsidian";
import type { WispSession, SessionPersistence } from "./SessionStore";

const ROOT = "Deepdian/conversations";
const LEGACY_MARKER = "\n<!-- deepdian-session-v1:";
const LEGACY_PROMPT = "Continue the interrupted task using the recorded tool results. Do not repeat successful writes. Read current notes again before further edits.";

export function conversationFileName(session: WispSession): string {
  const date = new Date(session.createdAt);
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  const time = `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}-${pad(date.getMilliseconds(),3)}`;
  const title = session.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g," ").trim().slice(0,50) || "新对话";
  return `${time} ${title}.md`;
}

function displayTime(value:number):string {
  return new Date(value).toLocaleString("sv-SE", { hour12:false });
}

export function conversationMarkdown(session: WispSession): string {
  const messages = session.history.filter(message =>
    (message.role === "user" || message.role === "assistant") && message.content.trim() && message.content !== LEGACY_PROMPT);
  return `# ${session.title.replace(/\n/g," ")}\n\n对话开始：${displayTime(session.createdAt)}\n\n最后更新：${displayTime(session.updatedAt)}\n\n` + messages.map(message => `## ${message.role === "user" ? "用户" : "Deepdian Agent助手"}${message.timestamp ? ` · ${displayTime(message.timestamp)}` : ""}\n\n${message.content}\n`).join("\n");
}

/** Markdown is a readable transcript. Recovery state lives in a separate hidden directory. */
export class DeviceSessionFiles implements SessionPersistence {
  readonly deviceId: string;
  private ownedPaths = new Set<string>();
  private tail = Promise.resolve();
  constructor(private readonly app: App, private readonly label?: () => { deviceType:string; account:string }) {
    const saved: unknown = app.loadLocalStorage("deepdian-conversation-device");
    this.deviceId = typeof saved === "string" && /^[a-zA-Z0-9-]+$/.test(saved) ? saved : crypto.randomUUID();
    app.saveLocalStorage("deepdian-conversation-device",this.deviceId);
  }
  get directory():string {
    if (!this.label) return `${ROOT}/${this.deviceId}`;
    const value=this.label();
    const clean=(text:string)=>Array.from(text.replace(/[\\/:*?"<>|\u0000-\u001f]/g," ").replace(/\s+/g," ").trim()).slice(0,60).join("") || "未登录";
    return `${ROOT}/${clean(value.deviceType)}-${clean(value.account)}-${this.deviceId.slice(0,8)}`;
  }
  showForeignSessions(): boolean { return this.app.loadLocalStorage("deepdian-show-foreign-conversations") === true; }
  setShowForeignSessions(show: boolean): void { this.app.saveLocalStorage("deepdian-show-foreign-conversations", show); }
  private closedForeignSessions(): Set<string> {
    const value: unknown = this.app.loadLocalStorage("deepdian-closed-foreign-conversations");
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  }
  setForeignSessionClosed(owner: string, id: string, closed: boolean): void {
    if (owner === this.deviceId || !/^[a-zA-Z0-9-]+$/.test(owner) || !/^[a-zA-Z0-9-]+$/.test(id)) throw new Error("Invalid foreign conversation identity");
    const values = this.closedForeignSessions(), key = `${owner}/${id}`;
    if (closed) values.add(key); else values.delete(key);
    this.app.saveLocalStorage("deepdian-closed-foreign-conversations", [...values]);
  }
  hasClosedForeignSessions(): boolean { return this.showForeignSessions() && this.closedForeignSessions().size > 0; }
  restoreClosedForeignSessions(): void { this.app.saveLocalStorage("deepdian-closed-foreign-conversations", []); }
  async load(): Promise<{sessions: unknown[]; activeSessionId: string; migrated: boolean; needsUpgrade: boolean}> {
    const sessions = new Map<string, unknown>();
    const adapter = this.app.vault.adapter;
    let needsUpgrade = false;
    const showForeign = this.showForeignSessions();
    if (await adapter.exists(ROOT)) {
      for (const folder of (await adapter.list(ROOT)).folders) {
        let owner = folder.slice(ROOT.length+1);
        const descriptor=`${folder}/.device.json`;
        if (await adapter.exists(descriptor)) {
          try {
            const value:unknown=JSON.parse(await adapter.read(descriptor));
            if (!value || typeof value!=="object" || !("deviceId" in value) || typeof value.deviceId!=="string") continue;
            owner=value.deviceId;
          } catch { continue; }
        }
        if (!/^[a-zA-Z0-9-]+$/.test(owner)) continue;
        if (owner !== this.deviceId && !showForeign) continue;
        if (owner===this.deviceId) {
          if (await adapter.exists(descriptor)) this.ownedPaths.add(descriptor);
          if (folder!==this.directory || this.label) needsUpgrade=true;
        }
        const stateDir = `${folder}/.state`;
        if (await adapter.exists(stateDir)) {
          for (const path of (await adapter.list(stateDir)).files.filter(path=>path.endsWith(".json"))) {
            try {
              const value: unknown = JSON.parse(await adapter.read(path));
              if (!value || typeof value !== "object" || !("session" in value) || !("markdownFile" in value)) throw new Error("Invalid conversation state");
              const {session, markdownFile} = value;
              if (!session || typeof session !== "object" || !("id" in session) || typeof session.id !== "string" || !/^[a-zA-Z0-9-]+$/.test(session.id) || path !== `${stateDir}/${session.id}.json` || typeof markdownFile !== "string" || /[\\/]/.test(markdownFile) || !markdownFile.endsWith(".md")) throw new Error("Invalid conversation identity");
              if (!(await adapter.exists(`${folder}/${markdownFile}`))) throw new Error("Conversation transcript is missing");
              sessions.set(`${owner}/${session.id}`,{...session, ownerDevice:owner});
              if (owner === this.deviceId) { this.ownedPaths.add(path); this.ownedPaths.add(`${folder}/${markdownFile}`); }
            } catch (error) { if (owner === this.deviceId) throw error; }
          }
        }
        // Read old encoded Markdown once, then upgrade only files owned by this device.
        for (const path of (await adapter.list(folder)).files.filter(path=>path.endsWith(".md"))) {
          try {
            const text = await adapter.read(path);
            const offset = text.lastIndexOf(LEGACY_MARKER);
            if (offset < 0) {
              if (owner === this.deviceId && path.endsWith(".md") && /^[a-zA-Z0-9-]+\.md$/.test(path.slice(folder.length+1)) && !this.ownedPaths.has(path)) throw new Error(`Invalid conversation snapshot: ${path}`);
              continue;
            }
            if (!text.endsWith(" -->\n")) throw new Error(`Invalid conversation snapshot: ${path}`);
            const value: unknown = JSON.parse(decodeURIComponent(text.slice(offset+LEGACY_MARKER.length,-5)));
            if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string" || !/^[a-zA-Z0-9-]+$/.test(value.id)) throw new Error("Invalid conversation identity");
            const key = `${owner}/${value.id}`;
            if (!sessions.has(key)) sessions.set(key,{...value,ownerDevice:owner});
            if (owner === this.deviceId) {this.ownedPaths.add(path);needsUpgrade=true;}
          } catch (error) {if(owner === this.deviceId) throw error;}
        }
      }
    }
    const closed = this.closedForeignSessions();
    const values = [...sessions.values()].filter(value => {
      const session = value as {id:string; ownerDevice:string};
      return session.ownerDevice === this.deviceId || !closed.has(`${session.ownerDevice}/${session.id}`);
    });
    const order: unknown = this.app.loadLocalStorage("deepdian-conversation-order");
    if (Array.isArray(order)) values.sort((a,b)=>{
      const rank=(value:unknown)=>{const index=order.indexOf((value as {id:string}).id);return index<0?order.length:index;};
      return rank(a)-rank(b);
    });
    const active: unknown = this.app.loadLocalStorage("deepdian-active-conversation");
    return {sessions:values,activeSessionId:typeof active==="string"?active:"",migrated:this.app.loadLocalStorage("deepdian-conversations-migrated")===true,needsUpgrade};
  }
  save(sessions: readonly WispSession[],active:string):Promise<void> {
    const snapshot=structuredClone(sessions);
    const next=this.tail.then(async()=>{
      const adapter=this.app.vault.adapter,dir=this.directory,stateDir=`${dir}/.state`;
      for(const folder of ["Deepdian",ROOT,dir,stateDir]) if(!(await adapter.exists(folder))) await adapter.mkdir(folder);
      const paths=new Set<string>();
      if (this.label) {
        const descriptor=`${dir}/.device.json`;
        const text=JSON.stringify({deviceId:this.deviceId,...this.label()});
        if (!(await adapter.exists(descriptor)) || await adapter.read(descriptor)!==text) await adapter.write(descriptor,text);
        paths.add(descriptor);
      }
      for(const session of snapshot.filter(session=>session.ownerDevice===this.deviceId)) {
        if(!/^[a-zA-Z0-9-]+$/.test(session.id))throw new Error("Invalid conversation id");
        const base=conversationFileName(session);
        let file=base,index=2;
        while(paths.has(`${dir}/${file}`)) file=base.replace(/\.md$/,` (${index++}).md`);
        const path=`${dir}/${file}`,statePath=`${stateDir}/${session.id}.json`;
        const markdown=conversationMarkdown(session),state=JSON.stringify({markdownFile:file,session});
        if(!(await adapter.exists(path))||await adapter.read(path)!==markdown)await adapter.write(path,markdown);
        if(!(await adapter.exists(statePath))||await adapter.read(statePath)!==state)await adapter.write(statePath,state);
        paths.add(path);paths.add(statePath);
      }
      for(const path of this.ownedPaths)if(!paths.has(path)&&await adapter.exists(path))await adapter.remove(path);
      // Keep empty legacy directories: some Obsidian adapters implement nonrecursive
      // rmdir through file removal and throw EISDIR after the save has succeeded.
      this.ownedPaths=paths;
      this.app.saveLocalStorage("deepdian-conversation-order",snapshot.map(session=>session.id));
      this.app.saveLocalStorage("deepdian-active-conversation",active);
      this.app.saveLocalStorage("deepdian-conversations-migrated",true);
    });
    this.tail=next.catch(()=>undefined);return next;
  }
}
