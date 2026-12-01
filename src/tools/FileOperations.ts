import { TFile, type App } from "obsidian";
import type { LiteAgentToolDefinition } from "../core/LiteAgentTypes";
import { safeVaultPath } from "./VaultPath";
export function ordinaryVaultPath(raw:unknown):string|null {
 if(typeof raw!=="string"||/^[a-z][a-z0-9+.-]*:/i.test(raw)||raw.includes("\0"))return null;
 const path=safeVaultPath(raw);if(!path||path.split("/").some(part=>part.startsWith(".")))return null;return path;
}
export function createFileOperationTools(app:App):LiteAgentToolDefinition[]{
 return (["copy","move"] as const).map(action=>({
  name:`${action}_file`,
  description: action==="move" ? "Move or rename one existing Vault file (note or attachment), updating links according to Obsidian preferences. Requires approval, never overwrites an existing target. Provide full source and destination filenames. Creates missing parent folders." : "Copy one existing Vault file (note or attachment) to a full destination path. Requires approval, leaves the source intact, never overwrites. Creates missing parent folders. Not recursive folder copying.",
  parameters:{type:"object",properties:{path:{type:"string",description:"Existing Vault-relative file path"},new_path:{type:"string",description:"Complete new Vault-relative path including filename and extension"}},required:["path","new_path"],additionalProperties:false},
  mutates:true,
  async execute(args,signal){
   signal?.throwIfAborted();const input=args as {path?:unknown;new_path?:unknown};const path=ordinaryVaultPath(input?.path),next=ordinaryVaultPath(input?.new_path);
   if(!path||!next)return {ok:false,error:"Source and destination must be ordinary paths inside the Vault"};
   const file=app.vault.getAbstractFileByPath(path);if(!(file instanceof TFile))return {ok:false,error:"Source file not found; folders are not supported"};
   if(path===next)return action==="move"?{ok:true,value:{path,new_path:next,moved:false,unchanged:true}}:{ok:false,error:"Source and destination are identical"};
   if(app.vault.getAbstractFileByPath(next))return {ok:false,error:"Destination already exists; refusing to overwrite"};
   let parent="";for(const part of next.split("/").slice(0,-1)){
    signal?.throwIfAborted();parent=parent?`${parent}/${part}`:part;const existing=app.vault.getAbstractFileByPath(parent);
    if(existing instanceof TFile)return {ok:false,error:"Destination parent is a file"};
    if(!existing)await app.vault.createFolder(parent);
   }
   signal?.throwIfAborted();if(file.path!==path||app.vault.getAbstractFileByPath(path)!==file)return {ok:false,error:"Source changed during operation; locate it again"};
   if(app.vault.getAbstractFileByPath(next))return {ok:false,error:"Destination appeared during operation; refusing to overwrite"};
   // Let uncertain host errors propagate so Agent recovery will never replay a possibly completed write.
   if(action==="move")await app.fileManager.renameFile(file,next);else await app.vault.copy(file,next);
   return {ok:true,value:{path,new_path:next,[action==="move"?"moved":"copied"]:true}};
  }
 }));
}
