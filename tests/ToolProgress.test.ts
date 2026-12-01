import {it,expect,vi} from "vitest";
import {LiteAgentRuntime} from "../src/core/LiteAgentRuntime";
import {LiteAgentToolRegistry} from "../src/core/LiteAgentToolRegistry";
it("reports transient progress to the UI without putting progress into model messages",async()=>{
 const reg=new LiteAgentToolRegistry();reg.register({name:"download_media",description:"test",parameters:{type:"object",properties:{}},mutates:true,async execute(_args,_signal,context){context?.reportProgress({phase:"downloading",bytes:1024,total:2048});return {ok:true,value:{path:"file.mp4"}};}});
 let calls=0;const onToolProgress=vi.fn();const runtime=new LiteAgentRuntime({async *stream(req){if(++calls===1)yield {type:"tool_call",id:"download",name:"download_media",arguments:{}};else {expect(JSON.stringify(req.messages)).not.toContain('"phase"');yield {type:"text",text:"Saved"};}}},reg);
 for await(const e of runtime.run("download",{approveTool:async()=>true,onToolProgress})){void e;}
 expect(onToolProgress).toHaveBeenCalledWith("download","download_media",{phase:"downloading",bytes:1024,total:2048});
});
