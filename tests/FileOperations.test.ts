import { describe,it,expect,vi } from "vitest";
import { TFile } from "obsidian";
import { createVaultToolRegistry } from "../src/tools/VaultToolRegistry";
import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
function fixture(){
 const source=Object.assign(new TFile(),{path:"Inbox/note.md"});const files=new Map<string,unknown>([[source.path,source],["Inbox",{}]]);
 const copy=vi.fn(async(file:TFile,path:string)=>{const next=Object.assign(new TFile(),{path});files.set(path,next);return next;});
 const renameFile=vi.fn(async(file:TFile,path:string)=>{files.delete(file.path);file.path=path;files.set(path,file);});
 const createFolder=vi.fn(async(path:string)=>{files.set(path,{})});
 const app={vault:{getAbstractFileByPath:(p:string)=>files.get(p)??null,copy,createFolder},fileManager:{renameFile}};
 return {registry:createVaultToolRegistry(app as never),source,files,copy,renameFile,createFolder};
}
describe("Agent file operations",()=>{
 it("copies a file into a new folder without moving the original",async()=>{const f=fixture();const result=await f.registry.get("copy_file")!.execute({path:f.source.path,new_path:"Archive/note.md"});expect(result.ok).toBe(true);expect(f.files.has("Inbox/note.md")).toBe(true);expect(f.copy).toHaveBeenCalledWith(f.source,"Archive/note.md");expect(f.renameFile).not.toHaveBeenCalled();});
 it("moves with FileManager so host link preferences apply",async()=>{const f=fixture();expect((await f.registry.get("move_file")!.execute({path:f.source.path,new_path:"Archive/note.md"})).ok).toBe(true);expect(f.renameFile).toHaveBeenCalledWith(f.source,"Archive/note.md");expect(f.files.has("Inbox/note.md")).toBe(false);});
 it.each(["copy_file","move_file"])("%s rejects conflicts, traversal and folder input",async(name)=>{const f=fixture();const tool=f.registry.get(name)!;f.files.set("Archive/note.md",Object.assign(new TFile(),{path:"Archive/note.md"}));for(const input of [{path:f.source.path,new_path:"Archive/note.md"},{path:f.source.path,new_path:"../note.md"},{path:f.source.path,new_path:".obsidian/config.json"},{path:"Inbox",new_path:"Copy"}])expect((await tool.execute(input)).ok).toBe(false);expect(f.copy).not.toHaveBeenCalled();expect(f.renameFile).not.toHaveBeenCalled();});
 it("does not move after the source changes during parent creation",async()=>{const f=fixture();f.createFolder.mockImplementationOnce(async()=>{f.source.path="Changed.md"});expect((await f.registry.get("move_file")!.execute({path:"Inbox/note.md",new_path:"Archive/note.md"})).ok).toBe(false);expect(f.renameFile).not.toHaveBeenCalled();});
 it.each(["copy_file","move_file"])("%s requires Agent approval",async(name)=>{const f=fixture();let step=0;const runtime=new LiteAgentRuntime({async *stream(){if(++step===1)yield {type:"tool_call",id:"f",name,arguments:{path:f.source.path,new_path:"Archive/note.md"}};}},f.registry);for await(const e of runtime.run("organize",{approveTool:async()=>false})){void e;}expect(f.copy).not.toHaveBeenCalled();expect(f.renameFile).not.toHaveBeenCalled();});
});
