import { describe,it,expect,vi } from "vitest";
import { createDownloadMediaTool } from "../src/membership/DownloadMediaTool";
import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
import { LiteAgentToolRegistry } from "../src/core/LiteAgentToolRegistry";
import type { App,TFile } from "obsidian";
import type { MembershipClient } from "../src/membership/MembershipClient";
function fixture(){
 const files=new Map<string,unknown>();const data=new Map<string,number>();
 const createBinary=vi.fn(async(path:string)=>{const file={path};files.set(path,file);data.set(path,0);return file;});
 const appendBinary=vi.fn(async(file:TFile,b:ArrayBuffer)=>{data.set(file.path,(data.get(file.path)??0)+b.byteLength)});
 const remove=vi.fn(async(file:TFile)=>{files.delete(file.path);data.delete(file.path)});
 const renameFile=vi.fn(async(file:TFile,next:string)=>{files.delete(file.path);data.set(next,data.get(file.path)!);data.delete(file.path);file.path=next;files.set(next,file)});
 const createFolder=vi.fn(async(path:string)=>{files.set(path,{})});
 const app={vault:{getAbstractFileByPath:(path:string)=>files.get(path)??null,createBinary,createFolder,appendBinary,delete:remove},fileManager:{renameFile,trashFile:remove}} as unknown as App;
 const hostedRequest=vi.fn(async(path:string)=>path==="/media/status"?Response.json({finished:true,complete:true,bytes:4}):new Response(new Uint8Array([137,80,78,71]),{headers:{"Content-Type":"image/png","X-Request-ID":"transfer"}}));
 return {app,client:{hostedRequest,mediaDownloadLimits:vi.fn(async()=>({mobile_mib:200,desktop_mib:500}))} as unknown as MembershipClient,hostedRequest,createBinary,createFolder,appendBinary,renameFile,remove,files,data};
}
describe("streaming media",()=>{
 it("writes chunks to a temporary file and only promotes after confirmation",async()=>{const f=fixture();const result=await createDownloadMediaTool(f.app,f.client).execute({media_id:"id",folder:"Attachments"});expect(result.ok).toBe(true);expect(f.createBinary.mock.calls[0][0]).toMatch(/\.part$/);expect(f.appendBinary).toHaveBeenCalledTimes(1);expect(f.renameFile).toHaveBeenCalledTimes(1);expect(JSON.stringify(result)).not.toContain("https://");expect([...f.data.values()]).toEqual([4]);expect(f.hostedRequest.mock.calls.map(c=>c[0])).toEqual(["/media/download","/media/status"]);});
 it("writes the first network chunk before the rest is received",async()=>{const f=fixture();let release!:()=>void;const gate=new Promise<void>(r=>{release=r});let pulls=0;f.hostedRequest.mockImplementationOnce(async()=>new Response(new ReadableStream({async pull(controller){if(++pulls===1){controller.enqueue(new Uint8Array(256*1024));return;}await gate;controller.enqueue(new Uint8Array(256*1024));controller.close();}}),{headers:{"Content-Type":"image/png","X-Request-ID":"transfer"}}));f.hostedRequest.mockImplementationOnce(async()=>Response.json({finished:true,complete:true,bytes:512*1024}));const pending=createDownloadMediaTool(f.app,f.client).execute({media_id:"id"});await vi.waitFor(()=>expect(f.appendBinary).toHaveBeenCalledTimes(1));expect(f.renameFile).not.toHaveBeenCalled();release();expect((await pending).ok).toBe(true);});
 it("does not promote a truncated or failed transfer",async()=>{const f=fixture();f.hostedRequest.mockImplementationOnce(async()=>new Response(new Uint8Array(4),{headers:{"Content-Type":"image/png","X-Request-ID":"transfer"}}));f.hostedRequest.mockImplementationOnce(async()=>Response.json({finished:true,complete:false,bytes:4}));const result=await createDownloadMediaTool(f.app,f.client).execute({media_id:"id"});expect(result.ok).toBe(false);expect(f.remove).toHaveBeenCalledTimes(1);expect(f.renameFile).not.toHaveBeenCalled();expect(f.data.size).toBe(0);});
 it("cleans partial files after append failure",async()=>{const f=fixture();f.appendBinary.mockRejectedValueOnce(new Error("Disk full"));expect((await createDownloadMediaTool(f.app,f.client).execute({media_id:"id"})).ok).toBe(false);expect(f.remove).toHaveBeenCalledTimes(1);expect(f.renameFile).not.toHaveBeenCalled();});
 it("cleans partial files on cancellation",async()=>{const f=fixture();const abort=new AbortController();f.appendBinary.mockImplementationOnce(async()=>{abort.abort()});await expect(createDownloadMediaTool(f.app,f.client).execute({media_id:"id"},abort.signal)).rejects.toThrow();expect(f.remove).toHaveBeenCalledTimes(1);expect(f.renameFile).not.toHaveBeenCalled();});
 it("reports the partial path if cleanup fails",async()=>{const f=fixture();f.appendBinary.mockRejectedValueOnce(new Error("disk error"));f.remove.mockRejectedValueOnce(new Error("locked"));const result=await createDownloadMediaTool(f.app,f.client).execute({media_id:"id"});expect(result.ok).toBe(false);expect(JSON.stringify(result)).toContain(".part");});
 it("rejects outside paths before fetching",async()=>{const f=fixture();expect((await createDownloadMediaTool(f.app,f.client).execute({media_id:"id",folder:"../outside"})).ok).toBe(false);expect(f.hostedRequest).not.toHaveBeenCalled();});
 it("rejects an existing final destination rather than overwriting it",async()=>{const f=fixture();f.appendBinary.mockImplementationOnce(async(file)=>{f.files.set(file.path.replace(/\.part$/,".png"),{})});const result=await createDownloadMediaTool(f.app,f.client).execute({media_id:"id"});expect(result.ok).toBe(false);expect(f.renameFile).not.toHaveBeenCalled();});
 it.each([false,true])("requires runtime approval (%s)",async(approved)=>{const f=fixture();const reg=new LiteAgentToolRegistry();reg.register(createDownloadMediaTool(f.app,f.client));let steps=0;const approveTool=vi.fn(async()=>approved);const runtime=new LiteAgentRuntime({async *stream(){if(++steps===1)yield {type:"tool_call",id:"d",name:"download_media",arguments:{media_id:"id"}};else yield {type:"text",text:"done"};}},reg);for await(const e of runtime.run("download",{approveTool})){void e;}expect(approveTool).toHaveBeenCalled();expect(f.renameFile).toHaveBeenCalledTimes(approved?1:0);if(!approved)expect(f.hostedRequest).not.toHaveBeenCalled();});
});

it("uses configured mobile 200 and desktop 500 MiB limits",async()=>{
 for(const mobile of [false,true]){const f=fixture();f.hostedRequest.mockImplementationOnce(async()=>new Response(new Uint8Array(4),{headers:{"Content-Type":"video/mp4","Content-Length":String(300*1024*1024),"X-Request-ID":"transfer"}}));const result=await createDownloadMediaTool(f.app,f.client,{mobile}).execute({media_id:"id"});expect(result.ok).toBe(false);expect(f.createBinary).toHaveBeenCalledTimes(mobile?0:1);if(mobile)expect(JSON.stringify(result)).toContain("200 MiB");}
});
it("splits large network chunks into bounded writes",async()=>{const f=fixture();f.hostedRequest.mockImplementationOnce(async()=>new Response(new Uint8Array(1024*1024),{headers:{"Content-Type":"video/mp4","X-Request-ID":"transfer"}}));f.hostedRequest.mockImplementationOnce(async()=>Response.json({finished:true,complete:true,bytes:1024*1024}));expect((await createDownloadMediaTool(f.app,f.client).execute({media_id:"id"})).ok).toBe(true);expect(f.appendBinary).toHaveBeenCalledTimes(4);for(const call of f.appendBinary.mock.calls)expect(call[1].byteLength).toBeLessThanOrEqual(256*1024);});

it("streams more than 50 MiB on desktop without accumulating a full buffer",async()=>{const f=fixture();const chunk=new Uint8Array(1024*1024);let sent=0;f.hostedRequest.mockImplementationOnce(async()=>new Response(new ReadableStream({pull(c){if(sent++<60)c.enqueue(chunk);else c.close();}}),{headers:{"Content-Type":"video/mp4","X-Request-ID":"transfer"}}));f.hostedRequest.mockImplementationOnce(async()=>Response.json({finished:true,complete:true,bytes:60*1024*1024}));const result=await createDownloadMediaTool(f.app,f.client).execute({media_id:"id"});expect(result.ok).toBe(true);expect(f.appendBinary).toHaveBeenCalledTimes(240);expect([...f.data.values()]).toEqual([60*1024*1024]);});
it("cleans up when an unknown-length stream exceeds an explicit limit",async()=>{const f=fixture();f.hostedRequest.mockImplementationOnce(async()=>new Response(new Uint8Array(2*1024*1024),{headers:{"Content-Type":"video/mp4","X-Request-ID":"transfer"}}));expect((await createDownloadMediaTool(f.app,f.client).execute({media_id:"id",max_size_mib:1})).ok).toBe(false);expect(f.remove).toHaveBeenCalledTimes(1);expect(f.renameFile).not.toHaveBeenCalled();});
it("cannot increase the administrator limit with a tool parameter",async()=>{
 const f=fixture();f.hostedRequest.mockImplementationOnce(async()=>new Response(new Uint8Array(4),{headers:{"Content-Type":"video/mp4","Content-Length":String(201*1024*1024),"X-Request-ID":"transfer"}}));
 const result=await createDownloadMediaTool(f.app,f.client,{mobile:true}).execute({media_id:"id",max_size_mib:1024});
 expect(result.ok).toBe(false);expect(JSON.stringify(result)).toContain("200 MiB");expect(f.createBinary).not.toHaveBeenCalled();
});
it("reads new administrator values on the next download and fails closed when unavailable",async()=>{
 const f=fixture();const limits=vi.spyOn(f.client,"mediaDownloadLimits");limits.mockResolvedValueOnce({mobile_mib:1,desktop_mib:2});
 f.hostedRequest.mockImplementationOnce(async()=>new Response(new Uint8Array(4),{headers:{"Content-Type":"video/mp4","Content-Length":String(3*1024*1024),"X-Request-ID":"transfer"}}));
 const tool=createDownloadMediaTool(f.app,f.client);
 expect((await tool.execute({media_id:"id"})).ok).toBe(false);expect(f.createBinary).not.toHaveBeenCalled();
 limits.mockRejectedValueOnce(new Error("settings unavailable"));
 expect((await tool.execute({media_id:"id"})).ok).toBe(false);expect(f.hostedRequest).toHaveBeenCalledTimes(1);
});

it("respects the user's trash preference when cleaning a failed partial download",async()=>{
 const f=fixture();const trashFile=vi.fn(f.remove);f.app.fileManager.trashFile=trashFile;
 f.appendBinary.mockRejectedValueOnce(new Error("Disk full"));
 const result=await createDownloadMediaTool(f.app,f.client).execute({media_id:"id"});
 expect(result.ok).toBe(false);expect(trashFile).toHaveBeenCalledOnce();
 expect(f.renameFile).not.toHaveBeenCalled();
});
