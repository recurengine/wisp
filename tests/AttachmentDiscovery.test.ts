import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
import { describe,it,expect } from "vitest";
import { TFile } from "obsidian";
import { createVaultToolRegistry } from "../src/tools/VaultToolRegistry";
function fixture(){
 const files=["a.png","b.HEIC","Folder/c.png","Folder/note.md"].map(path=>Object.assign(new TFile(),{path,name:path.split("/").at(-1),extension:path.split(".").at(-1),stat:{size:12,mtime:1}}));
 const app={vault:{getFiles:()=>files,getMarkdownFiles:()=>files.filter(f=>f.extension==="md"),getAbstractFileByPath:(path:string)=>files.find(f=>f.path===path)},metadataCache:{resolvedLinks:{"Folder/note.md":{"a.png":1}},getFileCache:()=>({})}};
 return {app,tools:createVaultToolRegistry(app as never)};
}
describe("attachment discovery",()=>{
 it("lists root images with stable pagination and no nested files",async()=>{const f=fixture();const tool=f.tools.get("list_files")!;const result=await tool.execute({folder:"/",images_only:true,limit:1});expect(result.ok).toBe(true);expect(result.value).toMatchObject({files:[{path:"a.png"}],next_offset:1});const next=await tool.execute({folder:"/",images_only:true,limit:1,offset:1});expect(next.value).toMatchObject({files:[{path:"b.HEIC"}],next_offset:null});});
 it("finds resolved references and flags incomplete cache",async()=>{const f=fixture();const tool=f.tools.get("get_file_references")!;expect((await tool.execute({path:"a.png"})).value).toMatchObject({references:[{path:"Folder/note.md",count:1}],cache_complete:true});f.app.metadataCache.getFileCache=()=>null as never;expect((await tool.execute({path:"b.HEIC"})).value).toMatchObject({references:[],cache_complete:false});});
 it("rejects paths outside ordinary vault files",async()=>{const f=fixture();expect((await f.tools.get("list_files")!.execute({folder:"../"})).ok).toBe(false);expect((await f.tools.get("get_file_references")!.execute({path:".obsidian/config.json"})).ok).toBe(false);});
});

it("runs discovery, exact reference lookup and an approved move through the real runtime",async()=>{
 const f=fixture();let moved=false,step=0;
 Object.assign(f.app,{fileManager:{renameFile:async(file:TFile,path:string)=>{file.path=path;moved=true;}}});
 Object.assign(f.app.vault,{createFolder:async()=>{}});
 const calls=[{name:"list_files",arguments:{folder:"/",images_only:true}},{name:"get_file_references",arguments:{path:"a.png"}},{name:"move_file",arguments:{path:"a.png",new_path:"Folder/a.png"}}];
 const runtime=new LiteAgentRuntime({async *stream(){const call=calls[step++];if(call)yield {type:"tool_call",id:String(step),...call};else yield {type:"text",text:"Done"};}},f.tools);
 let approvals=0;const events=[];
 for await(const e of runtime.run("organize images",{approveTool:async()=>{approvals++;return true;}}))events.push(e);
 expect(events.filter(e=>e.type==="tool_result").every(e=>e.type==="tool_result"&&e.result.ok)).toBe(true);
 expect(approvals).toBe(1);expect(moved).toBe(true);
 expect(f.app.vault.getFiles().some(file=>file.path==="Folder/a.png")).toBe(true);
 expect(f.app.vault.getFiles().some(file=>file.path==="b.HEIC")).toBe(true);
});
