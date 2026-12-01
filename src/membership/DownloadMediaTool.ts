import { AGENT_ATTACHMENT_DIRECTORY } from "../tools/AttachmentDirectory";
import { TFile, type App } from "obsidian";
import type { MembershipClient } from "./MembershipClient";
import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { ordinaryVaultPath } from "../tools/FileOperations";
const extensions:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif","image/avif":"avif","video/mp4":"mp4","image/heif":"heic","image/heic":"heic"};
const writeChunkBytes=256*1024;
export function createDownloadMediaTool(app:App,client:MembershipClient,options:{mobile?:boolean}={}):LiteAgentToolDefinition {
 return {
  name:"download_media",
  description:"Stream a media ID returned by a server skill into the local Vault after write approval. No URL input or output. Returns only final local path, type and bytes. Limits are configured by the administrator (initial desktop 500 MiB, mobile 200 MiB) and fetched before each download. max_size_mib can only lower that limit; never increase it to retry. Failed downloads are not promoted to final files. Never show CDN URLs.",
  parameters:{type:"object",properties:{media_id:{type:"string",description:"Opaque media ID from execute_skill"},folder:{type:"string",description:"Optional Vault directory; defaults to Attachments/Deepdian"},max_size_mib:{type:"integer",minimum:1,maximum:1024,description:"Optional smaller file-size limit in MiB, capped by administrator settings (initial desktop 500, mobile 200)"}},required:["media_id"],additionalProperties:false},
  mutates:true,
  async execute(args,signal,context){
   let downloaded=0;let total:number|undefined;let lastReport=0;
   const report=(phase:import("../core/LiteAgentTypes").LiteAgentToolProgress["phase"],force=true)=>{
    if(force||Date.now()-lastReport>=100){lastReport=Date.now();context?.reportProgress({phase,bytes:downloaded,...(total?{total}:{})});}
   };
   const input=args as {media_id?:unknown;folder?:unknown;max_size_mib?:unknown};
   if(!input||typeof input.media_id!=="string"||!input.media_id||input.media_id.length>100)return {ok:false,error:"Invalid media ID"};
   const folder=ordinaryVaultPath(input.folder??AGENT_ATTACHMENT_DIRECTORY);if(!folder)return {ok:false,error:"Destination must be an ordinary folder inside the Vault"};
   const requestedLimit=input.max_size_mib??1024;
   if(typeof requestedLimit!=="number"||!Number.isInteger(requestedLimit)||requestedLimit<1||requestedLimit>1024)return {ok:false,error:"max_size_mib must be an integer from 1 to 1024"};
   let temporary:TFile|undefined;let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;let response:Response|undefined;
   try {
    signal?.throwIfAborted();report("preparing");
    const limits=await client.mediaDownloadLimits(signal);
    const limitMiB=Math.min(requestedLimit,options.mobile?limits.mobile_mib:limits.desktop_mib);
    const maxBytes=limitMiB*1024*1024;
    response=await client.hostedRequest("/media/download",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:input.media_id,platform:options.mobile?"mobile":"desktop"}),signal});
    const mime=(response.headers.get("Content-Type")??"").split(";")[0].trim();const ext=extensions[mime];
    if(!ext)throw new Error("Unsupported media type");
    const expected=Number(response.headers.get("Content-Length")??0);total=expected>0?expected:undefined;report("downloading");
    if(expected>maxBytes)throw new Error(`Media exceeds ${limitMiB} MiB limit; configured download limit cannot be increased by tool parameters`);
    const transfer=response.headers.get("X-Request-ID");if(!transfer)throw new Error("Server does not support verified streaming downloads");
    if(typeof app.vault.appendBinary!=="function")throw new Error("Streaming writes require Obsidian 1.12.3 or later");
    reader=response.body?.getReader();if(!reader)throw new Error("Empty download response");
    let parent="";for(const segment of folder.split("/")){
     signal?.throwIfAborted();parent=parent?`${parent}/${segment}`:segment;
     const existing=app.vault.getAbstractFileByPath(parent);
     if(existing instanceof TFile)throw new Error("Destination parent is a file");
     if(!existing)await app.vault.createFolder(parent);
    }
    const base=`${folder}/media-${crypto.randomUUID()}`;const partial=base+".part";const path=base+"."+ext;
    if(app.vault.getAbstractFileByPath(partial)||app.vault.getAbstractFileByPath(path))throw new Error("Destination already exists");
    temporary=await app.vault.createBinary(partial,new ArrayBuffer(0));
    let size=0,received=0,pending=0;
    const buffer=new Uint8Array(writeChunkBytes);
    const flush=async()=>{
     if(!pending)return;
     signal?.throwIfAborted();
     await app.vault.appendBinary(temporary!,pending===buffer.length?buffer.buffer:buffer.slice(0,pending).buffer);
     size+=pending;downloaded=size;pending=0;report("downloading",false);
    };
    for(;;){
     signal?.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;
     if(received+chunk.value.byteLength>maxBytes)throw new Error(`Media exceeds ${limitMiB} MiB limit`);
     received+=chunk.value.byteLength;
     for(let offset=0;offset<chunk.value.byteLength;){
      const count=Math.min(buffer.length-pending,chunk.value.byteLength-offset);
      buffer.set(chunk.value.subarray(offset,offset+count),pending);pending+=count;offset+=count;
      if(pending===buffer.length)await flush();
     }
    }
    await flush();
    if(!size||expected>0&&size!==expected)throw new Error("Download incomplete; temporary attachment will be removed");
    // Content-Length alone cannot detect interrupted chunked responses. Ask the
    // authenticated server to confirm the upstream stream completed successfully.
    report("verifying");
    let confirmed=false;
    for(let attempt=0;attempt<20;attempt++){
     signal?.throwIfAborted();const status=await client.hostedRequest("/media/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:transfer}),signal});
     const receipt=await status.json() as {finished?:boolean;complete?:boolean;bytes?:number};
     if(receipt.finished){confirmed=receipt.complete===true&&receipt.bytes===size;break;}
     await new Promise(resolve=>window.setTimeout(resolve,100));
    }
    if(!confirmed)throw new Error("Server did not confirm a complete download");
    signal?.throwIfAborted();if(app.vault.getAbstractFileByPath(path))throw new Error("Destination appeared during download; refusing to overwrite");
    await app.fileManager.renameFile(temporary,path);temporary=undefined;report("completed");
    return {ok:true,value:{path,mime_type:mime,bytes:size,saved:true}};
   }catch(e){
    report(signal?.aborted?"cancelled":"failed");
    let cleanup="";
    if(temporary){try{await app.fileManager.trashFile(temporary);}catch{cleanup=` Temporary file remains: ${temporary.path}`;}}
    if(signal?.aborted){if(cleanup)throw new Error("Download cancelled."+cleanup);signal.throwIfAborted();}
    return {ok:false,error:(e instanceof Error?e.message:"Media download failed")+cleanup};
   }finally{
    try{if(reader)await reader.cancel();else await response?.body?.cancel();}catch{/* The failed/cancelled transport may already be closed. */}
   }
  }
 };
}
