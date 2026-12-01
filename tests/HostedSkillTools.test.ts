import { describe, expect, it, vi } from "vitest";
import { createHostedSkillTools } from "../src/membership/HostedSkillTools";
import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
import { LiteAgentToolRegistry } from "../src/core/LiteAgentToolRegistry";
import type { MembershipClient } from "../src/membership/MembershipClient";

describe("server skills in agent", () => {
  it("discovers and executes metadata before returning a summary", async () => {
    const request = vi.fn(async (path: string) => path === "/skills" ? Response.json({skills:[{id:"social-post-metadata"}]}) : Response.json({result:{title:"Source title",text:"Source text",source_url:"https://www.xiaohongshu.com/explore/example"}}));
    const client = { hostedRequest: request } as unknown as MembershipClient;
    const registry = new LiteAgentToolRegistry();registry.registerAll(createHostedSkillTools(client));
    let step = 0;
    const runtime = new LiteAgentRuntime({async *stream(input) {
      step++;
      if(step===1) yield {type:"tool_call",id:"list",name:"list_skills",arguments:{}};
      else if(step===2) yield {type:"tool_call",id:"execute",name:"execute_skill",arguments:{id:"social-post-metadata",input:{text:"https://xhslink.com/example"}}};
      else {expect(JSON.stringify(input.messages)).toContain("Source text");yield {type:"text",text:"Summary based on source"};}
    }},registry);
    const events=[];for await (const event of runtime.run("Summarize this link")) events.push(event);
    expect(events).toContainEqual({type:"text",text:"Summary based on source"});
    expect(request.mock.calls.map(call=>call[0])).toEqual(["/skills","/skills/execute"]);
    expect(events.filter(e=>e.type==="tool_call").every(e=>!e.mutates)).toBe(true);
  });
  it("returns an actionable tool failure without creating notes",async()=>{
    const client={hostedRequest:vi.fn().mockRejectedValue(new Error("post unavailable"))} as unknown as MembershipClient;
    expect(await createHostedSkillTools(client)[1].execute({id:"social-post-metadata",input:{text:"bad"}})).toEqual({ok:false,error:"post unavailable"});
  });
});
