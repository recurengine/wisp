// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { MembershipClient } from "../src/membership/MembershipClient";
import { HostedChatProvider, HostedTranscriptionProvider, HostedSearchProvider } from "../src/membership/HostedProviders";
import { TFile } from "obsidian";
import { LiteAgentRuntime } from "../src/core/LiteAgentRuntime";
import { createVaultToolRegistry } from "../src/tools/VaultToolRegistry";
function fixture() {
 const saved = new Map<string,string>();
 const requests: {url:string; init:RequestInit}[] = [];
 const request = vi.fn(async (url:string, init:RequestInit) => {
  requests.push({url,init});
  if (url.endsWith('/Login')) return Response.json({userId:'1',accessToken:'session-token',refreshToken:'refresh',accessExpiresAtMs:String(Date.now()+3600000),refreshExpiresAtMs:String(Date.now()+7200000)});
  if (url.endsWith('/chat/completions')) return new Response('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  if (url.endsWith('/audio/transcriptions')) return Response.json({text:'hello'});
  if (url.endsWith('/search')) return Response.json({results:[{title:'source',url:'https://example.com',snippet:'result'}]});
  return Response.json({});
 });
 const client = new MembershipClient({secrets:{getSecret:k=>saved.get(k)??null,setSecret:(k,v)=>{saved.set(k,v);}},request,uuid:()=>crypto.randomUUID(),now:()=>Date.now()});
 client.configure({api:'http://127.0.0.1:18080',website:'http://localhost:5173'});
 return {client,requests,request};
}
describe('hosted membership services',()=>{
 it('uses the same account for all services without supplier keys',async()=>{
  const {client,requests}=fixture();await client.login('local@example.com','123456');
  expect(client.useHosted).toBe(true);
  const events=[];for await(const e of new HostedChatProvider(client).stream({messages:[{role:'user',content:'hello'}],tools:[]}))events.push(e);
  expect(events).toContainEqual({type:'text',text:'OK'});
  expect(await new HostedTranscriptionProvider(client).transcribe(new Blob(['audio'],{type:'audio/wav'}))).toBe('hello');
  expect((await new HostedSearchProvider(client).search('test')).results).toHaveLength(1);
  for(const req of requests.filter(r=>r.url.includes('/hosted/'))){expect(new Headers(req.init.headers).get('Authorization')).toBe('Bearer session-token');expect(new Headers(req.init.headers).get('X-Request-ID')).toBeTruthy();}
  await client.logout();expect(client.useHosted).toBe(true);
  await expect(new HostedSearchProvider(client).search('test')).rejects.toThrow();
  client.setMode('byok');expect(client.useHosted).toBe(false);
 });
 it('does not treat interrupted or error streams as successful',async()=>{
  const {client,request}=fixture();await client.login('local@example.com','123456');
  request.mockResolvedValueOnce(new Response('data: {"error":"settlement_pending"}\n\n'));
  await expect((async()=>{for await(const e of new HostedChatProvider(client).stream({messages:[{role:'user',content:'x'}],tools:[]})){void e;}})()).rejects.toThrow();
 });
});
it('closes a completed SSE reader before aborting its transport',async()=>{
 const {client,request}=fixture();await client.login('local@example.com','123456');
 request.mockImplementationOnce(async(_url,init)=>new Response(new ReadableStream({
  start(c){c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n'));},
  cancel(){if(init.signal?.aborted)throw new Error('BodyStreamBuffer was aborted');}
 })));
 const events=[];for await(const event of new HostedChatProvider(client).stream({messages:[{role:'user',content:'hello'}],tools:[]}))events.push(event);
 expect(events.at(-1)?.type).toBe('done');
});
it('discards a response after account or environment changes',async()=>{
 const {client,request}=fixture();await client.login('local@example.com','123456');
 let release!: (value:Response)=>void;
 request.mockImplementationOnce(()=>new Promise<Response>(resolve=>{release=resolve;}));
 const pending=new HostedSearchProvider(client).search('test');
 client.configure({api:'http://localhost:18080',website:'http://localhost:5173'});
 release(Response.json({results:[]}));
 await expect(pending).rejects.toThrow();
});

it.each(["month","trial"])("explains %s quota separately and preserves an upgrade code",async(kind)=>{
 const {client,request}=fixture();await client.login('local@example.com','123456');
 request.mockResolvedValueOnce(Response.json({error:"quota_exceeded",quota:{kind,reset_at:Date.now()+60000,reason:"reservation_insufficient"}},{status:429}));
 await expect(client.hostedRequest("/search",{method:"POST"})).rejects.toMatchObject({code:"hosted_quota_exceeded",message:expect.stringContaining(kind==="trial"?"试用额度":"本周期额度")});
});
it("does not present concurrency as quota exhaustion",async()=>{
 const {client,request}=fixture();await client.login('local@example.com','123456');request.mockResolvedValueOnce(Response.json({error:"concurrency_exceeded"},{status:429}));
 await expect(client.hostedRequest("/search",{method:"POST"})).rejects.toMatchObject({code:"hosted_concurrency_exceeded",message:expect.stringContaining("并发")});
});

it("fits a short prompt with many large tool results into one hosted request", async () => {
  const {client, requests} = fixture();
  await client.login("local@example.com", "123456");
  const toolCalls = Array.from({length: 24}, (_, index) => ({
    id: `call-${index}`, name: "read_note", arguments: {path: `note-${index}.md`}
  }));
  const results = toolCalls.map((call, index) => ({
    role: "tool" as const, toolCallId: call.id, name: call.name,
    content: `note-${index} ` + "正文<&>".repeat(1000)
  }));
  for await (const event of new HostedChatProvider(client).stream({
    messages: [
      {role: "system", content: "system"},
      {role: "user", content: "旧对话".repeat(20000)},
      {role: "assistant", content: "旧回答"},
      {role: "user", content: "请整理笔记"},
      {role: "assistant", content: "", toolCalls},
      ...results
    ],
    tools: []
  })) void event;
  const payload = String(requests.at(-1)?.init.body);
  const encoded = payload.replace(/[<>&]/g, "\\u0000");
  expect(new TextEncoder().encode(encoded).length).toBeLessThan(123904);
  const {messages} = JSON.parse(payload);
  expect(messages.slice(0, 2).map((message: {content: string}) => message.content)).toEqual(["system", "请整理笔记"]);
  expect(messages.filter((message: {role: string}) => message.role === "tool").map((message: {tool_call_id: string}) => message.tool_call_id)).toEqual(toolCalls.map(call => call.id));
  expect(messages.at(-1).content).toContain("note-23");
  expect(results[0].content).toContain("正文<&>".repeat(1000));
});

it("completes 30 consecutive vault reads within the production context limit", async () => {
  const {client, request} = fixture();
  await client.login("local@example.com", "123456");
  const files = Array.from({length: 30}, (_, i) => Object.assign(new TFile(), {path: `note-${i + 1}.md`}));
  const notes = new Map(files.map((file) => [file.path, file]));
  const noteText = (path: string) => `${path}\n${"中文笔记<&>".repeat(1200)}`;
  const cachedRead = vi.fn(async (file: TFile) => noteText(file.path));
  const tools = createVaultToolRegistry({
    vault: {getAbstractFileByPath: (path: string) => notes.get(path) ?? null, cachedRead}
  } as never);
  const sizes: number[] = [];
  request.mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init.body));
    Object.assign(body, {
      model: "deepseek-flash",
      thinking: {type: "disabled"},
      stream_options: {include_usage: true}
    });
    const encoded = JSON.stringify(body).replace(/[<>&\u2028\u2029]/g, "\\u0000");
    const size = new TextEncoder().encode(encoded).length + 4096;
    sizes.push(size);
    if (size > 128000) return Response.json({error: "input_budget_exceeded"}, {status: 413});
    const turn = sizes.length;
    const toolMessages = body.messages.filter((message: {role: string}) => message.role === "tool");
    expect(toolMessages.map((message: {tool_call_id: string}) => message.tool_call_id))
      .toEqual(files.slice(0, turn - 1).map((_, i) => `call-${i + 1}`));
    if (turn > 1) expect(toolMessages.at(-1)?.content).toContain(files[turn - 2].path);
    const choice = turn <= files.length ? {
      delta: {tool_calls: [{index: 0, id: `call-${turn}`, function: {
        name: "read_note", arguments: JSON.stringify({path: files[turn - 1].path})
      }}]},
      finish_reason: "tool_calls"
    } : {delta: {content: "30 份笔记已读完。"}, finish_reason: "stop"};
    return new Response(`data: ${JSON.stringify({choices: [choice]})}\n\ndata: [DONE]\n\n`);
  });

  const checkpoints: {path?: string; content?: string}[] = [];
  const runtime = new LiteAgentRuntime(new HostedChatProvider(client), tools);
  const events = [];
  for await (const event of runtime.run("请整理这 30 份笔记", {
    onCheckpoint: async (run) => {
      const result = run.operations.at(-1)?.result;
      if (result?.ok) checkpoints.push(result.value as {path: string; content: string});
    }
  })) events.push(event);

  expect(cachedRead.mock.calls.map(([file]) => file.path)).toEqual(files.map((file) => file.path));
  expect(sizes).toHaveLength(31);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(128000);
  expect(Math.max(...sizes)).toBeGreaterThan(64000);
  expect(events.filter((event) => event.type === "error")).toEqual([]);
  expect(events.slice(-2)).toEqual([{type: "text", text: "30 份笔记已读完。"}, {type: "done"}]);
  expect(checkpoints.at(-1)).toEqual({path: "note-30.md", content: noteText("note-30.md")});
});

it("sends only current turn image bytes in hosted chat", async () => {
  const {client, requests} = fixture();
  await client.login("local@example.com", "123456");
  const image = {type:"image" as const, path:"screen.png", name:"screen.png", mimeType:"image/png"};
  const loadImage = vi.fn(async () => "YWJj".repeat(40000));
  const stream = new HostedChatProvider(client).stream({
    messages: [
      {role:"user", content:"old", attachments:[image]},
      {role:"assistant", content:"ok"},
      {role:"user", content:"看图", attachments:[image]}
    ], tools:[], loadImage
  });
  for await (const event of stream) void event;
  expect(loadImage).toHaveBeenCalledTimes(1);
  const {messages} = JSON.parse(String(requests.at(-1)?.init.body));
  expect(typeof messages[0].content).toBe("string");
  expect(messages[2].content).toContainEqual({type:"image_url", image_url:{url:"data:image/png;base64," + "YWJj".repeat(40000)}});
});

it("rejects missing or excessive hosted images before sending", async () => {
  const {client,requests} = fixture();
  await client.login("local@example.com","123456");
  const image = {type:"image" as const, path:"a.png", name:"a.png", mimeType:"image/png"};
  const send = (count: number) => new HostedChatProvider(client).stream({
    messages:[{role:"user",content:"看图",attachments:Array(count).fill(image)}],
    tools:[], loadImage:async () => null
  })[Symbol.asyncIterator]().next();
  await expect(send(5)).rejects.toThrow("最多");
  await expect(send(1)).rejects.toThrow("无法读取");
  expect(requests.some(r => r.url.endsWith("/chat/completions"))).toBe(false);
});
