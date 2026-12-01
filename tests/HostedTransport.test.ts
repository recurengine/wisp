// @vitest-environment happy-dom
import {afterEach,expect,it,vi} from "vitest";
import {requestUrl} from "obsidian";
import {requestHosted} from "../src/network/HostedTransport";
afterEach(()=>{vi.restoreAllMocks();vi.mocked(requestUrl).mockReset();});
it("uses the native transport for hosted JSON requests",async()=>{
 vi.mocked(requestUrl).mockResolvedValue({status:200,headers:{"content-type":"application/json"},text:'{"active":true}'} as never);
 const browser=vi.spyOn(window,"fetch").mockRejectedValue(new Error("Browser transport must not be used for JSON"));
 const response=await requestHosted("https://api.example.test/api/hosted/usage",{method:"GET"});
 expect(await response.json()).toEqual({active:true});expect(requestUrl).toHaveBeenCalledOnce();expect(browser).not.toHaveBeenCalled();
});
it.each(["/api/hosted/chat/completions","/api/hosted/media/download"])("preserves incremental reads and cancellation for %s",async path=>{
 const abort=new AbortController();let finish!:()=>void;
 const pending=new Promise<void>(resolve=>{finish=resolve;});let pulls=0;
 const stream=new ReadableStream<Uint8Array>({async pull(controller){if(++pulls===1){controller.enqueue(new TextEncoder().encode("first"));return;}await pending;controller.close();}});
 const response=new Response(stream);
 const browser=vi.spyOn(window,"fetch").mockResolvedValue(response);
 const result=await requestHosted("https://api.example.test"+path,{method:"POST",signal:abort.signal});
 const reader=result.body!.getReader();expect(new TextDecoder().decode((await reader.read()).value)).toBe("first");
 expect(requestUrl).not.toHaveBeenCalled();expect(browser).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({signal:abort.signal}));
 abort.abort();expect(browser.mock.calls[0][1]?.signal?.aborted).toBe(true);finish();await reader.cancel();
});
