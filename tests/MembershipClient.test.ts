// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  ENVIRONMENTS,
  MEMBERSHIP_SECRET,
  MembershipClient,
  origin,
  type MembershipPorts,
} from "../src/membership/MembershipClient";
const TEST_CONFIG={api:"https://api.test.example",website:"https://test.example"};
const pair = {
  userId: "42",
  accessToken: "access-private",
  refreshToken: "refresh-private",
  accessExpiresAtMs: "9999999999999",
  refreshExpiresAtMs: "9999999999999",
};
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
function fixture(request: MembershipPorts["request"]) {
  const secrets = new Map<string, string>();
  const ports: MembershipPorts = {
    secrets: {
      getSecret: (key) => secrets.get(key) ?? null,
      setSecret: (key, value) => {
        secrets.set(key, value);
      },
    },
    request,
    uuid: () => "plugin-test-device",
    now: () => 1000,
  };
  return { client: new MembershipClient(ports), secrets, ports };
}
describe("Deepdian membership", () => {
  it("persists only through SecretStorage and restores identity", async () => {
    const f = fixture(async () => response(pair));
    await f.client.login("user@example.com", "123456");
    expect(f.secrets.get(MEMBERSHIP_SECRET)).toContain(pair.refreshToken);
    const restored = new MembershipClient(f.ports);
    expect(restored.signedIn).toBe(true);
    expect(restored.email).toBe("user@example.com");
  });
  it("coalesces concurrent refresh and sends the rotated access token", async () => {
    let refresh = 0;
    const auth: string[] = [];
    const f = fixture(async (url, init) => {
      if (url.endsWith("/Login"))
        return response({ ...pair, accessExpiresAtMs: "1" });
      if (url.endsWith("/RefreshToken")) {
        refresh++;
        await new Promise((r) => setTimeout(r, 5));
        return response({ ...pair, accessToken: "rotated" });
      }
      auth.push((init.headers as Record<string, string>).Authorization);
      return response({ active: true });
    });
    await f.client.login("test@example.com", "123456");
    await Promise.all([
      f.client.entitlement(),
      f.client.entitlement(),
      f.client.entitlement(),
    ]);
    expect(refresh).toBe(1);
    expect(auth).toEqual([
      "Bearer rotated",
      "Bearer rotated",
      "Bearer rotated",
    ]);
  });
  it("logout invalidates an in-flight refresh without reviving the session", async () => {
    let finish: (v: Response) => void = () => {};
    const f = fixture(async (url) =>
      url.endsWith("/Login")
        ? response({ ...pair, accessExpiresAtMs: "1" })
        : url.endsWith("/RefreshToken")
          ? new Promise((r) => (finish = r))
          : response({}),
    );
    await f.client.login("test@example.com", "123456");
    const pending = f.client.entitlement();
    await f.client.logout();
    finish(response(pair));
    await expect(pending).rejects.toMatchObject({ code: "changed" });
    expect(f.client.signedIn).toBe(false);
    expect(f.secrets.get(MEMBERSHIP_SECRET)).not.toContain(pair.refreshToken);
  });
  it("changing API clears identity and never forwards old credentials", async () => {
    const request = vi.fn(async () => response(pair));
    const f = fixture(request);
    await f.client.login("test@example.com", "123456");
    f.client.configure(TEST_CONFIG);
    await expect(f.client.entitlement()).rejects.toMatchObject({
      code: "auth",
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(f.client.config.api).toBe(TEST_CONFIG.api);
    expect(f.client.signedIn).toBe(false);
  });
  it("changing environment while login is pending rejects late credentials", async () => {
    let finish: (v: Response) => void = () => {};
    const f = fixture(() => new Promise((r) => (finish = r)));
    const pending = f.client.login("test@example.com", "123456");
    f.client.configure(TEST_CONFIG);
    finish(response(pair));
    await expect(pending).rejects.toMatchObject({ code: "changed" });
    expect(f.client.signedIn).toBe(false);
  });
  it("purchase link contains only a short ticket fragment and fixed website route", async () => {
    const ticket = "a".repeat(43);
    const f = fixture(async (url) =>
      response(
        url.endsWith("/Login") ? pair : { ticket, expiresAtMs: "61000" },
      ),
    );
    await f.client.login("test@example.com", "123456");
    const link = await f.client.purchaseLink();
    const url = new URL(link.url);
    expect(url.origin).toBe(ENVIRONMENTS.prod.website);
    expect(url.pathname).toBe("/pricing");
    expect(url.search).toBe("");
    expect(url.hash).toBe("#deepdian_ticket=" + ticket);
    expect(link.url).not.toContain(pair.accessToken);
    expect(link.url).not.toContain(pair.refreshToken);
  });
  it("rejects expired tickets", async () => {
    const f = fixture(async (url) =>
      response(
        url.endsWith("/Login")
          ? pair
          : { ticket: "a".repeat(43), expiresAtMs: "999" },
      ),
    );
    await f.client.login("test@example.com", "123456");
    await expect(f.client.purchaseLink()).rejects.toMatchObject({
      code: "invalid",
    });
  });
  it("drops delayed entitlement after logout", async () => {
    let finish: (v: Response) => void = () => {};
    const f = fixture(async (url) =>
      url.endsWith("/GetEntitlement")
        ? new Promise((r) => (finish = r))
        : response(pair),
    );
    await f.client.login("test@example.com", "123456");
    const pending = f.client.entitlement();
    await f.client.logout();
    finish(response({ active: true }));
    await expect(pending).rejects.toMatchObject({ code: "changed" });
  });
  it("rejects insecure and credential-bearing endpoints", () => {
    for (const value of [
      "http://api.example.com",
      "https://user:secret@example.com",
      "https://example.com/path",
      "https://example.com/?token=x",
      "javascript:alert(1)",
    ])
      expect(() => origin(value)).toThrow();
    expect(origin("http://127.0.0.1:18080")).toBe("http://127.0.0.1:18080");
  });
  it("clears expired credentials on refresh rejection but preserves them on outage", async () => {
    for (const status of [401, 503]) {
      const f = fixture(async (url) =>
        url.endsWith("/Login")
          ? response({ ...pair, accessExpiresAtMs: "1" })
          : response({}, status),
      );
      await f.client.login("test@example.com", "123456");
      await expect(f.client.entitlement()).rejects.toBeInstanceOf(Error);
      expect(f.client.signedIn).toBe(status !== 401);
    }
  });
});

it('selects membership automatically after a fresh account login',async()=>{
 const f=fixture(async()=>response(pair));f.client.setMode('byok');await f.client.login('member@example.com','123456');expect(f.client.mode).toBe('hosted');expect(f.client.useHosted).toBe(true);
});
it('reuses a persisted request after network failure and resumes its order',async()=>{
 const requests:string[]=[];let fail=true;
 const f=fixture(async(url,init)=>{
  if(url.endsWith('/Login'))return response(pair);
  if(url.endsWith('/CreateOrder')){requests.push(JSON.parse(String(init.body)).requestId);if(fail){fail=false;return response({},503);}return response({orderNo:'DDTEST',planId:'plus',channel:'CHANNEL_WECHAT_NATIVE',status:'pending'});}
  return response({orderNo:'DDTEST',planId:'plus',channel:'CHANNEL_WECHAT_NATIVE',status:'pending'});
 });
 await f.client.login('member@example.com','123456');await expect(f.client.createCheckout('plus','CHANNEL_WECHAT_NATIVE')).rejects.toThrow();
 await f.client.createCheckout('plus','CHANNEL_WECHAT_NATIVE');expect(requests).toHaveLength(2);expect(requests[0]).toBe(requests[1]);
 const restored=new MembershipClient(f.ports);expect((await restored.createCheckout('plus','CHANNEL_WECHAT_NATIVE')).orderNo).toBe('DDTEST');expect(requests).toHaveLength(2);
});

it('matches production website to production API despite a stale website setting',async()=>{
 const f=fixture(async url=>response(url.endsWith('/Login')?pair:{ticket:'a'.repeat(43),expiresAtMs:'61000'}));f.client.configure({api:ENVIRONMENTS.prod.api,website:TEST_CONFIG.website});await f.client.login('test@example.com','123456');expect(new URL((await f.client.purchaseLink()).url).origin).toBe(ENVIRONMENTS.prod.website);
});
it("reads and validates current media limits from authenticated capabilities",async()=>{
 let value:unknown={media_download:{mobile_mib:200,desktop_mib:500}};
 const f=fixture(async(url)=>url.endsWith("/capabilities")?response(value):response(pair));
 await f.client.login("user@example.com","123456");
 expect(await f.client.mediaDownloadLimits()).toEqual({mobile_mib:200,desktop_mib:500});
 value={media_download:{mobile_mib:100,desktop_mib:300}};
 expect(await f.client.mediaDownloadLimits()).toEqual({mobile_mib:100,desktop_mib:300});
 for(const mobile of [0,1025,"200",null]){value={media_download:{mobile_mib:mobile,desktop_mib:500}};await expect(f.client.mediaDownloadLimits()).rejects.toThrow("无法读取下载大小设置");}
});

it("recovers a lost refresh response without clearing login", async () => {
 let calls=0;
 const f=fixture(async (url) => {
  if(url.endsWith("/Login")) return response({...pair,accessExpiresAtMs:"1"});
  if(url.endsWith("/RefreshToken")) { if(++calls===1) throw new Error("response lost"); return response({...pair,accessToken:"recovered"}); }
  return response({active:true});
 });
 await f.client.login("test@example.com","123456");
 await f.client.entitlement();
 expect(calls).toBe(2); expect(f.client.signedIn).toBe(true);
});
