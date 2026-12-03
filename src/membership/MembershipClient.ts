declare const __DEEPDIAN_ENVIRONMENT__: "prod" | "test";
export const BUILD_ENVIRONMENT = typeof __DEEPDIAN_ENVIRONMENT__ === "undefined" ? "prod" : __DEEPDIAN_ENVIRONMENT__;
export const MEMBERSHIP_SECRET = "deepdian-membership-session-v1";
declare const __DEEPDIAN_BUILD_CONFIG__: MembershipConfig;
export const ENVIRONMENTS = {prod:{api:"https://deepdian-api.rrecurengine.com",website:"https://deepdian.rrecurengine.com"}};
export const BUILD_CONFIG: MembershipConfig = typeof __DEEPDIAN_BUILD_CONFIG__ === "undefined" ? ENVIRONMENTS.prod : __DEEPDIAN_BUILD_CONFIG__;
export interface TrialActivation { days: number; startsAtMs: number; endsAtMs: number; }
export interface PurchasePlan { id: string; name: string; priceCents: string; currency: string; durationDays: string; }
export interface PurchaseCatalog { plans?: PurchasePlan[]; channels?: string[]; trialDays?: string; trialEnabled?: boolean; }
export interface PurchaseOrder { orderNo: string; planId: string; channel: string; amount: string; currency: string; durationDays: string; status: string; expiresAtMs: string; paymentUrl?: string; paymentAction?: string; }
interface CheckoutRecord {requestId:string;orderNo?:string;}
const PURCHASE_SECRET="deepdian-purchase-requests-v1";
export interface TokenPair {
  trialActivation?: unknown;
  userId: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAtMs: string;
  refreshExpiresAtMs: string;
}
export interface MembershipConfig {
  api: string;
  website: string;
}
export type ServiceMode = "auto" | "hosted" | "byok";
interface State {
  mode?: ServiceMode;
  hostedPreviously?: boolean;
  config: MembershipConfig;
  device: string;
  pair: TokenPair | null;
  email: string;
}
export interface SecretPort {
  getSecret(id: string): string | null;
  setSecret(id: string, value: string): void;
}
export interface MembershipPorts {
  secrets: SecretPort;
  request(url: string, init: RequestInit): Promise<Response>;
  hostedRequest?(url: string, init: RequestInit): Promise<Response>;
  uuid(): string;
  now(): number;
}
export interface SubscriptionPeriod {
 planId:string;planName:string;startsAtMs:string;endsAtMs:string;status:string;
}
export interface Entitlement {
  subscriptionPeriods?: SubscriptionPeriod[];
  trial?: boolean;
  active?: boolean;
  expiresAtMs?: string;
  currentPlan?: { name?: string };
  currentPeriodEndsAtMs?: string;
}
export interface Usage {
  active?: boolean;
  trial?: boolean;
  trial_available?: boolean;
  trial_days?: number;
  windows?: {
    kind: string;
    used: number;
    reserved: number;
    limit: number;
    remaining: number;
    reset_at: number;
  }[];
}
export class MembershipError extends Error {
  constructor(
    public readonly code:
      "auth" | "network" | "limited" | "invalid" | "changed" | "storage",
    public readonly status = 0,
  ) {
    super(code);
  }
}
export function origin(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new MembershipError("invalid");
  }
  if (
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new MembershipError("invalid");
  return url.origin;
}
function isPair(value: unknown): value is TokenPair {
  if (!value || typeof value !== "object") return false;
  const pair = value as Record<string, unknown>;
  return (
    [
      "userId",
      "accessToken",
      "refreshToken",
      "accessExpiresAtMs",
      "refreshExpiresAtMs",
    ].every((key) => typeof pair[key] === "string") &&
    /^\d+$/.test(String(pair.userId)) &&
    Number(pair.accessExpiresAtMs) > 0
  );
}
export class MembershipClient {
  private state: State;
  private generation = 0;
  private refreshing: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  constructor(private readonly ports: MembershipPorts) {
    this.state = {
      config: { ...BUILD_CONFIG },
      device: ports.uuid(),
      pair: null,
      email: "",
    };
    const saved = ports.secrets.getSecret(MEMBERSHIP_SECRET);
    if (saved) {
      try {
        const value: unknown = JSON.parse(saved);
        if (value && typeof value === "object") {
          const data = value as Partial<State>;
          if (
            data.config &&
            typeof data.device === "string" &&
            data.device.length > 0 &&
            data.device.length <= 128
          )
            this.state = {
              mode: data.mode === "hosted" || data.mode === "byok" ? data.mode : "auto",
              hostedPreviously: data.hostedPreviously === true,
              config: {
                api: origin(data.config.api),
                website: origin(data.config.website),
              },
              device: data.device,
              pair: isPair(data.pair) ? data.pair : null,
              email: typeof data.email === "string" ? data.email : "",
            };
        }
      } catch {
        /* Invalid local state never authorizes a request. */
      }
    }
  }
  get config(): MembershipConfig {
    const matched = [ENVIRONMENTS.prod,BUILD_CONFIG].find(env => env.api === this.state.config.api);
    return { ...this.state.config, website: matched?.website ?? this.state.config.website };
  }
  get signedIn(): boolean {
    return this.state.pair !== null;
  }
  get email(): string {
    return this.state.email;
  }
  get userId(): string {
    return this.state.pair?.userId ?? "";
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private save(state: State): void {
    try {
      this.ports.secrets.setSecret(MEMBERSHIP_SECRET, JSON.stringify(state));
    } catch {
      throw new MembershipError("storage");
    }
    this.state = state;
    this.listeners.forEach((fn) => fn());
  }
  configure(config: MembershipConfig): void {
    const next = { api: origin(config.api), website: origin(config.website) };
    ++this.generation;
    this.save({
      ...this.state,
      config: next,
      ...(next.api !== this.state.config.api
        ? { pair: null, email: "", device: this.ports.uuid() }
        : {}),
    });
  }
  profile(): Promise<{userId:string;nickname:string;email:string}> { return this.authorized("user.UserService", "GetProfile"); }
  public catalog(): Promise<PurchaseCatalog> {
    return this.raw("subscription.MembershipService", "ListPlans", {});
  }
  private checkoutScope(planId:string,channel:string):string{return `${this.config.api}|${this.userId}|${planId}|${channel}`;}
  private checkoutRecords():Record<string,CheckoutRecord>{
    try {const value:unknown=JSON.parse(this.ports.secrets.getSecret(PURCHASE_SECRET)||"{}");if(value&&typeof value==="object"&&!Array.isArray(value))return value as Record<string,CheckoutRecord>;}catch{/* Invalid saved requests are discarded. */}return {};
  }
  async createCheckout(planId:string,channel:string):Promise<PurchaseOrder>{
    if(!this.signedIn)throw new MembershipError("auth");
    const records=this.checkoutRecords(),key=this.checkoutScope(planId,channel);
    let record=records[key];
    if(!record||!record.requestId||!/^[A-Za-z0-9_-]{16,64}$/.test(record.requestId)){
      record={requestId:this.ports.uuid()};records[key]=record;
      this.ports.secrets.setSecret(PURCHASE_SECRET,JSON.stringify(records));
    }
    if(record.orderNo)return this.order(record.orderNo);
    const order=await this.authorized<PurchaseOrder>("subscription.MembershipService","CreateOrder",{planId,channel,requestId:record.requestId});
    if(!order.orderNo||order.planId!==planId||order.channel!==channel)throw new MembershipError("invalid");
    records[key]={...record,orderNo:order.orderNo};this.ports.secrets.setSecret(PURCHASE_SECRET,JSON.stringify(records));return order;
  }
  order(orderNo:string):Promise<PurchaseOrder>{return this.authorized("subscription.MembershipService","GetOrder",{orderNo});}
  resetCheckout(planId:string,channel:string):void{const records=this.checkoutRecords();delete records[this.checkoutScope(planId,channel)];this.ports.secrets.setSecret(PURCHASE_SECRET,JSON.stringify(records));}
  private async raw<T>(
    service: string,
    method: string,
    body: object,
    token?: string,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await this.ports.request(
        `${this.state.config.api}/api/${service}/${method}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );
      if (!response.ok)
        throw new MembershipError(
          response.status === 401
            ? "auth"
            : response.status === 429
              ? "limited"
              : response.status >= 500
                ? "network"
                : "invalid",
          response.status,
        );
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof MembershipError) throw error;
      throw new MembershipError("network");
    } finally {
      window.clearTimeout(timer);
    }
  }
  async sendCode(email: string): Promise<void> {
    await this.raw("user.UserService", "SendCode", { email: email.trim() });
  }
  async login(email: string, code: string): Promise<TrialActivation | undefined> {
    const generation = ++this.generation;
    const pair = await this.raw<unknown>("user.UserService", "Login", {
      email: email.trim(),
      code,
      deviceId: this.state.device,
    });
    if (generation !== this.generation) throw new MembershipError("changed");
    if (!isPair(pair)) throw new MembershipError("invalid");
    const {trialActivation,...tokens}=pair;
    this.save({ ...this.state, pair: tokens, mode: "hosted", hostedPreviously: true, email: email.trim().toLowerCase() });
    return trialActivationInfo(trialActivation);
  }
  private async refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    const pair = this.state.pair,
      generation = this.generation;
    if (!pair) throw new MembershipError("auth");
    this.refreshing = (async () => {
      try {
        const request = () => this.raw<unknown>(
          "user.UserService",
          "RefreshToken",
          {
            userId: pair.userId,
            deviceId: this.state.device,
            refreshToken: pair.refreshToken,
          },
        );
        let next: unknown;
        try { next = await request(); }
        catch (error) {
          if (!(error instanceof MembershipError) || error.code !== "network" || generation !== this.generation) throw error;
          // The server recovers the same rotation result during its short retry window.
          next = await request();
        }
        if (generation !== this.generation)
          throw new MembershipError("changed");
        if (!isPair(next)) throw new MembershipError("invalid");
        this.save({ ...this.state, pair: next });
      } catch (error) {
        if (
          error instanceof MembershipError &&
          error.code === "auth" &&
          generation === this.generation
        )
          this.save({ ...this.state, pair: null, email: "" });
        throw error;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }
  private async authorized<T>(
    service: string,
    method: string,
    body: object = {},
  ): Promise<T> {
    const generation = this.generation;
    if (!this.state.pair) throw new MembershipError("auth");
    if (Number(this.state.pair.accessExpiresAtMs) < this.ports.now() + 15000)
      await this.refresh();
    if (generation !== this.generation || !this.state.pair)
      throw new MembershipError("changed");
    const token = this.state.pair.accessToken;
    try {
      const result = await this.raw<T>(service, method, body, token);
      if (generation !== this.generation) throw new MembershipError("changed");
      return result;
    } catch (error) {
      if (
        !(error instanceof MembershipError) ||
        error.code !== "auth" ||
        generation !== this.generation ||
        !this.state.pair
      )
        throw error;
      if (this.state.pair.accessToken === token) await this.refresh();
      if (generation !== this.generation || !this.state.pair)
        throw new MembershipError("changed");
      const result = await this.raw<T>(
        service,
        method,
        body,
        this.state.pair.accessToken,
      );
      if (generation !== this.generation) throw new MembershipError("changed");
      return result;
    }
  }
  async logout(): Promise<void> {
    const token = this.state.pair?.accessToken;
    ++this.generation;
    this.save({ ...this.state, pair: null, email: "" });
    if (token) await this.raw("user.UserService", "Logout", {}, token);
  }
  entitlement(): Promise<Entitlement> {
    return this.authorized("subscription.MembershipService", "GetEntitlement");
  }
  async usage(): Promise<Usage> {
    const generation = this.generation;
    if (!this.state.pair) throw new MembershipError("auth");
    if (Number(this.state.pair.accessExpiresAtMs) < this.ports.now() + 15000)
      await this.refresh();
    if (generation !== this.generation || !this.state.pair)
      throw new MembershipError("changed");
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await this.ports.request(
        `${this.state.config.api}/api/hosted/usage`,
        {
          headers: { Authorization: `Bearer ${this.state.pair.accessToken}` },
          signal: controller.signal,
        },
      );
      if (!response.ok) throw new MembershipError("network", response.status);
      const usage = (await response.json()) as Usage;
      if (generation !== this.generation) throw new MembershipError("changed");
      return usage;
    } finally {
      window.clearTimeout(timer);
    }
  }
  async mediaDownloadLimits(signal?: AbortSignal): Promise<{mobile_mib:number;desktop_mib:number}> {
    const response=await this.hostedRequest("/capabilities",{method:"GET",signal});
    const body=await response.json() as {media_download?:{mobile_mib?:unknown;desktop_mib?:unknown}};
    const limits=body.media_download;
    if(!limits||!Number.isInteger(limits.mobile_mib)||!Number.isInteger(limits.desktop_mib)||Number(limits.mobile_mib)<1||Number(limits.mobile_mib)>1024||Number(limits.desktop_mib)<1||Number(limits.desktop_mib)>1024)throw new Error("无法读取下载大小设置，请稍后重试。");
    return {mobile_mib:Number(limits.mobile_mib),desktop_mib:Number(limits.desktop_mib)};
  }
  get mode(): ServiceMode { return this.state.mode ?? "auto"; }
  get useHosted(): boolean { return this.mode === "hosted" || (this.mode === "auto" && (this.signedIn || this.state.hostedPreviously === true)); }
  setMode(mode: ServiceMode): void { ++this.generation; this.save({ ...this.state, mode }); }
  async hostedRequest(path: string, init: RequestInit = {}): Promise<Response> {
    if (!/^\/(capabilities|usage|chat\/completions|audio\/transcriptions|search|skills|skills\/execute|media\/download|media\/status|trial\/start)$/.test(path)) throw new MembershipError("invalid");
    const generation = this.generation;
    if (!this.state.pair) throw new MembershipError("auth");
    if (Number(this.state.pair.accessExpiresAtMs) < this.ports.now() + 15000) await this.refresh();
    if (generation !== this.generation || !this.state.pair) throw new MembershipError("changed");
    const controller = new AbortController();
    const abort = () => controller.abort();
    init.signal?.addEventListener("abort", abort, { once: true });
    if (init.signal?.aborted) controller.abort();
    const unsubscribe = this.subscribe(() => { if (generation !== this.generation || !this.state.pair) controller.abort(); });
    const timer = window.setTimeout(abort, path === "/media/download" ? 600000 : 120000);
    const cleanup = () => { window.clearTimeout(timer); unsubscribe(); init.signal?.removeEventListener("abort", abort); };
    const key = this.ports.uuid();
    const send = (token: string) => {
      const headers = new Headers(init.headers); headers.set("Authorization", `Bearer ${token}`);
      if (init.method === "POST") headers.set("X-Request-ID", key);
      return (this.ports.hostedRequest ?? this.ports.request)(`${this.state.config.api}/api/hosted${path}`, { ...init, headers, signal: controller.signal });
    };
    try {
      const token = this.state.pair.accessToken;
      let response = await send(token);
      if (response.status === 401 && generation === this.generation && this.state.pair) {
        await response.body?.cancel();
        if (this.state.pair.accessToken === token) await this.refresh();
        if (generation !== this.generation || !this.state.pair) throw new MembershipError("changed");
        response = await send(this.state.pair.accessToken);
      }
      if (generation !== this.generation || controller.signal.aborted) { await response.body?.cancel(); throw new MembershipError("changed"); }
      if (!response.ok) {
        if (response.status === 429) {
          let body: {error?: string; quota?: {kind?: string; reset_at?: number; reason?: string}} = {};
          try {
            const raw: unknown = await response.json();
            if (raw && typeof raw === "object") {
              if ("error" in raw && typeof raw.error === "string") body.error = raw.error;
              if ("quota" in raw && raw.quota && typeof raw.quota === "object") {
                const q = raw.quota; body.quota = {};
                if ("kind" in q && typeof q.kind === "string") body.quota.kind = q.kind;
                if ("reason" in q && typeof q.reason === "string") body.quota.reason = q.reason;
                if ("reset_at" in q && typeof q.reset_at === "number") body.quota.reset_at = q.reset_at;
              }
            }
          } catch { /* Do not invent a window for an unknown rate limit. */ }
          if (body.error === "quota_exceeded") {
            const scope = body.quota?.kind === "trial" ? "试用额度" : body.quota?.kind === "month" ? "本周期额度" : "会员服务额度";
            const reason = body.quota?.reason === "exhausted" ? "已用完" : body.quota?.reason === "reserved" ? "暂被进行中或待结算的请求占用" : "剩余不足以预留本次请求";
            const at = body.quota?.reset_at;
            const reset = typeof at === "number" && Number.isFinite(at) && at > 0 && at < 8640000000000000 ? `，预计 ${new Date(at).toLocaleString()} 恢复` : "";
            throw Object.assign(new Error(`${scope}${reason}${reset}。可稍后重试，或查看套餐选择更高额度。`), {code:"hosted_quota_exceeded"});
          }
          if (body.error === "concurrency_exceeded" || body.error === "media_concurrency_exceeded") {
            throw Object.assign(new Error("同时进行的请求已达并发上限，请等待当前任务结束后重试；这不代表额度已用完。"), {code:"hosted_concurrency_exceeded"});
          }
          throw new Error("请求过于频繁，请稍后重试；暂时无法确认具体限制原因。");
        }
        await response.body?.cancel();
        throw new Error(path === "/media/download" && response.status === 404 ? "媒体引用已过期，请重新解析作品后再下载。" : path === "/media/download" && response.status === 413 ? "媒体超过服务端配置的下载上限。" : path === "/media/download" && response.status === 422 ? "该媒体格式或来源暂不支持下载。" : path.startsWith("/skills") && response.status === 422 ? "作品不可用，可能已删除、设为私密或链接失效。" : path.startsWith("/skills") && response.status === 404 ? "当前服务未提供该技能。" : path.startsWith("/skills") && response.status === 400 ? "链接或技能参数无效，请提供小红书或抖音的单个作品链接。" : response.status === 413 ? "对话上下文过长，请新建会话或减少附带的笔记内容后重试。" : response.status === 403 ? "会员已到期或尚未开通，请在账户中购买或续费。" : response.status === 429 ? "额度或并发已达上限，请稍后重试。" : response.status === 401 ? "登录已过期，请重新登录。" : "托管服务暂不可用，请稍后重试。");
      }
      const reader = response.body?.getReader();
      if (!reader) { cleanup(); return response; }
      return new Response(new ReadableStream<Uint8Array>({
        async pull(stream) {
          try {
            if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
            const chunk = await reader.read();
            if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
            if (chunk.done) { cleanup(); stream.close(); } else stream.enqueue(chunk.value);
          } catch (e) { cleanup(); await reader.cancel().catch(() => undefined); stream.error(e); }
        },
        async cancel() { cleanup(); try { await reader.cancel(); } finally { abort(); } },
      }), { status: response.status, headers: response.headers });
    } catch (e) { cleanup(); throw e; }
  }
  async purchaseLink(): Promise<{ url: string; expiresAt: number }> {
    const ticket = await this.authorized<{
      ticket: string;
      expiresAtMs: string;
    }>("user.UserService", "CreateWebLoginTicket");
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(ticket.ticket) ||
      Number(ticket.expiresAtMs) <= this.ports.now()
    )
      throw new MembershipError("invalid");
    const url = new URL("/pricing", this.config.website);
    url.hash = new URLSearchParams({
      deepdian_ticket: ticket.ticket,
    }).toString();
    return { url: url.href, expiresAt: Number(ticket.expiresAtMs) };
  }
}

export function trialActivationInfo(value: unknown): TrialActivation | undefined {
 if(!value||typeof value!=="object")return;
 const v=value as Record<string,unknown>;
 const days=Number(v.days),startsAtMs=Number(v.startsAtMs),endsAtMs=Number(v.endsAtMs);
 if(!Number.isSafeInteger(days)||days<=0||!Number.isSafeInteger(startsAtMs)||startsAtMs<=0||!Number.isSafeInteger(endsAtMs)||endsAtMs<=startsAtMs)return;
 return {days,startsAtMs,endsAtMs};
}
