// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { MembershipClient } from "../src/membership/MembershipClient";
import { HostedChatProvider, HostedTranscriptionProvider, HostedSearchProvider } from "../src/membership/HostedProviders";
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
