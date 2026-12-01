import { renderSubscriptionPeriods } from "./SubscriptionPeriods";
import { PurchaseView } from "./PurchaseView";
import deepdianLogo from "../../assets/deepdian-logo.png";
import { setIcon } from "obsidian";
import { I18n } from "../i18n/I18n";
import {
  MembershipClient,
  MembershipError,
  type Entitlement,
  type Usage,
  type TrialActivation,
} from "./MembershipClient";

export class MembershipPanel {
  private alive = false;
  private busy = false;
  private email = "";
  private code = "";
  private message = "";
  private profile?: {nickname:string;email:string};
  private entitlement?: Entitlement;
  private usage?: Usage;
  private usageFailed = false;
  private checkout?: PurchaseView;
  private checkoutEl?: HTMLElement;
  private sentAt = 0;
  private timer?: ReturnType<typeof setInterval>;
  private unsubscribe?: () => void;
  private identity = "";
  private catalog?: Awaited<ReturnType<MembershipClient["catalog"]>>;
  constructor(
    readonly contentEl: HTMLElement,
    private readonly client: MembershipClient,
    private readonly i18n: I18n,
    private readonly purchaseIntent = false,
    private readonly onTrialActivated?: (trial: TrialActivation) => void,
  ) {}
  mount(): void {
    this.alive = true;
    this.identity = this.currentIdentity();
    this.unsubscribe = this.client.subscribe(() => {
      if (this.currentIdentity() !== this.identity) {
        this.identity = this.currentIdentity();
        this.usageFailed = false;
        this.profile = undefined;
        this.entitlement = undefined;
        this.usage = undefined;
        this.checkout?.destroy();this.checkout=undefined;this.checkoutEl=undefined;
        this.catalog = undefined;
        this.render();
        this.loadCatalog();
      }
    });
    document.addEventListener("visibilitychange", this.onVisible);
    window.addEventListener("focus", this.onVisible);
    this.render();
    this.loadCatalog();
    this.timer = setInterval(() => {
      const send = this.contentEl.querySelector<HTMLButtonElement>(
        '[data-action="send"]',
      );
      if (send) {
        const left = Math.max(
          0,
          Math.ceil((this.sentAt + 60000 - Date.now()) / 1000),
        );
        send.disabled = this.busy || left > 0;
        send.textContent = left ? `${left}s` : this.i18n.t("account.send");
      }
    }, 1000);
    if (this.client.signedIn) void this.run(async () => {
      if (this.purchaseIntent) await this.preparePurchase();
      await this.refresh();
    });
  }
  destroy(): void {
    this.alive = false;
    this.unsubscribe?.();
    clearInterval(this.timer);
    document.removeEventListener("visibilitychange", this.onVisible);
    window.removeEventListener("focus", this.onVisible);
    this.checkout?.destroy();this.checkout=undefined;this.checkoutEl=undefined;
    this.contentEl.empty();
  }
  private currentIdentity(): string {
    return `${this.client.config.api}|${this.client.config.website}|${this.client.userId}`;
  }
  private readonly onVisible = (): void => {
    if (
      document.visibilityState === "visible" &&
      this.client.signedIn &&
      !this.busy &&
      this.alive
    )
      void this.run(() => this.refresh());
  };
  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy || !this.alive) return;
    this.busy = true;
    this.message = "";
    this.render();
    try {
      await action();
    } catch (error) {
      this.message = this.i18n.t(
        `account.${error instanceof MembershipError ? error.code : "network"}`,
      );
    } finally {
      this.busy = false;
      if (this.alive) this.render();
    }
  }
  private async preparePurchase(): Promise<void> {
    this.checkoutEl?.scrollIntoView?.({block:"nearest",behavior:"smooth"});
  }
  private async refresh(): Promise<void> {
    const identity = this.currentIdentity();
    const [member, usage, profile] = await Promise.allSettled([
      this.client.entitlement(),
      this.client.usage(),
      this.client.profile(),
    ]);
    if (
      !this.alive ||
      !this.client.signedIn ||
      identity !== this.currentIdentity()
    )
      return;
    if (member.status === "fulfilled") this.entitlement = member.value;
    else {
      this.entitlement = undefined;
      throw member.reason instanceof Error
        ? member.reason
        : new MembershipError("network");
    }
    this.profile = profile.status === "fulfilled" ? profile.value : undefined;
    this.usage = usage.status === "fulfilled" ? usage.value : undefined;
    this.usageFailed = usage.status === "rejected";
  }
  private input(
    parent: HTMLElement,
    label: string,
    value: string,
    type: string,
    onInput: (value: string) => void,
  ): HTMLInputElement {
    const field = parent.createEl("label", { cls: "wisp-membership-field" });
    field.createSpan({ text: label });
    const input = field.createEl("input", { type, value });
    input.disabled = this.busy;
    input.addEventListener("input", () => onInput(input.value));
    return input;
  }
  private button(
    parent: HTMLElement,
    label: string,
    action: () => Promise<void>,
    id: string,
  ): HTMLButtonElement {
    const button = parent.createEl("button", {
      text: label,
      attr: { "data-action": id },
    });
    button.disabled = this.busy;
    button.addEventListener("click", () => {
      void this.run(action);
    });
    return button;
  }
  private loadCatalog(): void {
    if (this.client.signedIn) return;
    const identity=this.currentIdentity();
    void this.client.catalog().then(catalog=>{
      if(!this.alive||identity!==this.currentIdentity()||this.client.signedIn)return;
      this.catalog=catalog;
      const current=this.contentEl.querySelector(".wisp-intro-actions");
      if(!current)return;
      const holder=this.contentEl.createDiv();holder.remove();this.renderOffers(holder);
      const replacement=holder.querySelector(".wisp-intro-actions");if(replacement)current.replaceWith(replacement);
      const hint=this.contentEl.querySelector<HTMLElement>(".wisp-signin-trial");if(hint)this.renderTrialHint(hint);
    }).catch(()=>{});
  }
  private renderBenefits(root: HTMLElement): void {
    const intro=root.createDiv({cls:"wisp-membership-intro"});
    const features=intro.createDiv({cls:"wisp-membership-features"});
    for (const [icon,title,detail] of [
      ["message-square","account.featureChat","account.featureChatDetail"],
      ["mic","account.featureSpeech","account.featureSpeechDetail"],
      ["search","account.featureSearch","account.featureSearchDetail"],
      ["layers","account.featureCaptureShort","account.featureCaptureDetail"],
    ] as const) {
      const feature=features.createDiv({cls:"wisp-membership-feature"});
      setIcon(feature.createSpan({cls:"wisp-feature-icon",attr:{"aria-hidden":"true"}}),icon);
      const text=feature.createDiv({cls:"wisp-feature-copy"});text.createEl("strong",{text:this.i18n.t(title)});text.createSpan({text:this.i18n.t(detail)});
    }
  }
  private renderTrialHint(hint:HTMLElement):void {
    const days=Number(this.catalog?.trialDays);
    hint.hidden=!(this.catalog?.trialEnabled&&days>0);
    hint.textContent=hint.hidden?"":this.i18n.t("account.registrationTrial",{days:String(days)});
  }
  private renderOffers(root:HTMLElement):void {
    const actions=root.createDiv({cls:"wisp-intro-actions"});
    actions.createEl("a",{text:this.i18n.t("account.viewPlans"),href:new URL("/pricing",this.client.config.website).href,cls:"wisp-plans-link",attr:{target:"_blank",rel:"noopener noreferrer"}});
    const offers:string[]=[];
    const plan=this.catalog?.plans?.filter(p=>p.currency==="CNY"&&Number(p.durationDays)===30&&Number(p.priceCents)>0).sort((a,b)=>Number(a.priceCents)-Number(b.priceCents))[0];
    if(plan) offers.push(this.i18n.t("account.monthlyFrom",{name:plan.name??"",price:(Number(plan.priceCents)/100).toLocaleString(undefined,{maximumFractionDigits:2})}));

    if(offers.length) actions.createSpan({text:offers.join(" · "),cls:"wisp-intro-offer"});
  }
  private render(): void {
    if (!this.alive) return;
    const root = this.contentEl;
    root.empty();
    root.addClass("wisp-membership");
    let feedbackRoot = root;

    if (!this.client.signedIn) {
      const layout = root.createDiv({cls:"wisp-signed-out-layout"});
      const card=layout.createDiv({cls:"wisp-signin-card"});
      const heading = card.createDiv({cls:"wisp-signin-heading"});
      heading.createEl("img",{cls:"wisp-signin-logo",attr:{src:deepdianLogo,alt:"",width:"32",height:"32",decoding:"async"}});
      const brandCopy=heading.createDiv({cls:"wisp-signin-brand-copy"});
      brandCopy.createEl("h3",{text:this.i18n.t("account.cardTitle")});
      brandCopy.createEl("p",{text:this.i18n.t("account.introDescription"),cls:"wisp-intro-description"});
      this.renderBenefits(card);
      const loginColumn = card.createDiv({cls:"wisp-signin-column"});
      this.renderOffers(layout);
      feedbackRoot = loginColumn;
      const form = loginColumn.createEl("form", {cls:"wisp-signin-form"});
      form.setAttribute("aria-label",this.i18n.t("account.loginTitle"));
      const email = this.input(
        form,
        this.i18n.t("account.email"),
        this.email,
        "email",
        (v) => (this.email = v),
      );
      email.autocomplete = "email";
      email.required = true;
      const codeRow = form.createDiv({cls:"wisp-signin-code"});
      const code = this.input(
        codeRow,
        this.i18n.t("account.code"),
        this.code,
        "text",
        (v) => (this.code = v),
      );
      code.inputMode = "numeric";
      code.autocomplete = "one-time-code";
      code.maxLength = 6;
      code.pattern = "[0-9]{6}";
      const hint=form.createDiv({cls:"wisp-signin-trial"});
      this.renderTrialHint(hint);
      const actions = form.createDiv({ cls: "wisp-membership-actions" });
      const send = this.button(
        codeRow,
        this.i18n.t("account.send"),
        async () => {
          if (!email.checkValidity() || !this.email.trim())
            throw new MembershipError("invalid");
          await this.client.sendCode(this.email);
          this.sentAt = Date.now();
          this.message = this.i18n.t("account.sent");
        },
        "send",
      );
      send.type = "button";
      send.disabled ||= Date.now() < this.sentAt + 60000;
      const login = this.button(
        actions,
        this.i18n.t("account.loginStart"),
        async () => {
          if (!email.checkValidity() || !/^[0-9]{6}$/.test(this.code))
            throw new MembershipError("invalid");
          const trial = await this.client.login(this.email, this.code);
          if (trial && this.alive) this.onTrialActivated?.(trial);
          this.code = "";
          if (this.purchaseIntent) await this.preparePurchase();
          await this.refresh();
        },
        "login",
      );
      login.type = "button";
      login.addClass("mod-cta");
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        login.click();
      });
    } else {
      const profile = root.createDiv({ cls: "wisp-account-profile" });
      profile.createSpan({text:"D", cls:"wisp-account-avatar", attr:{"aria-hidden":"true"}});
      const identity = profile.createDiv({cls:"wisp-account-identity"});
      identity.createEl("strong", {text:this.profile?.nickname || this.client.email.split("@")[0] || `ID: ${this.client.userId}`});
      identity.createSpan({text:this.profile?.email || this.client.email,cls:"wisp-account-email"});
      profile.createSpan({text:this.i18n.t(this.entitlement?.active ? "account.active" : this.entitlement ? "account.inactive" : "account.working"), cls: this.entitlement?.active ? "wisp-account-badge is-active" : "wisp-account-badge"});
      const summary = root.createDiv({cls:"wisp-account-summary"});
      const plan = summary.createDiv({cls:"wisp-account-plan"});
      const planInfo = plan.createDiv({cls:"wisp-account-plan-info"});
      planInfo.createEl("h3", {text:this.entitlement?.active ? this.entitlement.currentPlan?.name || this.i18n.t("account.active") : this.i18n.t("account.inactive")});
      if(this.entitlement?.active) planInfo.createEl("p", {text:this.i18n.t("account.until",{time:formatDate(this.entitlement.expiresAtMs)})});
      const planActions = plan.createDiv({cls:"wisp-membership-actions"});

      if(this.usage?.trial_available) this.button(planActions,this.i18n.t("account.startTrial",{days:String(this.usage.trial_days ?? "")}),async()=>{await this.client.hostedRequest("/trial/start",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});await this.refresh();},"trial");
      this.button(planActions,this.i18n.t("account.refresh"),()=>this.refresh(),"refresh");
      const quotas = summary.createDiv({cls:"wisp-quota-grid"});
      for (const kind of [this.usage?.trial ? "trial" : "month"]) {
        const w = this.usage?.windows?.find(window => window.kind === kind);
        const percent = w ? quotaPercentage(w.remaining, w.limit) : null;
        const label = this.i18n.t(kind === "trial" ? "account.trialQuota" : "account.month");
        const card = quotas.createDiv({cls:"wisp-quota-card"});
        card.toggleClass("is-low", percent !== null && percent < 20);
        card.createEl("h4", {text:label});
        card.createSpan({text:this.i18n.t("account.remainingLabel"),cls:"wisp-quota-label"});
        card.createEl("strong", {text:percent === null ? "—" : percent > 0 && percent < 1 ? "<1%" : `${Math.floor(percent)}%`,cls:"wisp-quota-percent"});
        const progress = card.createEl("progress",{attr:{max:"100",value:String(percent ?? 0),"aria-label":label + " · " + this.i18n.t(percent === null ? "account.usageUnavailable" : "account.remainingLabel")}});
        if(percent === null) progress.addClass("is-unavailable");
        card.createEl("p",{text:percent === null ? this.i18n.t("account.usageUnavailable") : this.i18n.t("account.resets",{time:w?.reset_at ? formatDate(w.reset_at) : this.i18n.t("account.notStarted")})});
      }
      renderSubscriptionPeriods(root,this.entitlement?.subscriptionPeriods??[],this.i18n);
      root.createEl("p",{text:this.i18n.t("account.sharedServices"),cls:"wisp-membership-hint"});
      if (this.usageFailed)
        root.createEl("p", { text: this.i18n.t("account.usageUnavailable") });
      const actions = root.createDiv({ cls: "wisp-membership-actions wisp-account-footer" });
      if(!this.client.useHosted){
        const mode=actions.createEl("button",{text:this.i18n.t("account.useHosted"),attr:{"data-action":"hosted"}});
        mode.addEventListener("click",()=>{void this.run(async()=>{this.client.setMode("hosted")})});
      }
      // Logout remains available during a slow refresh; the client rejects late responses.
      const logout = actions.createEl("button", {
        text: this.i18n.t("account.logout"),
        attr: { "data-action": "logout" },
      });
      logout.addEventListener("click", () => {
        void this.client.logout().catch(() => {
          this.message = this.i18n.t(
            this.client.signedIn ? "account.storage" : "account.logoutRemote",
          );
          if (this.alive) this.render();
        });
      });
      root.createEl("h3",{text:this.i18n.t("purchase.plansTitle"),cls:"wisp-subscription-heading"});
      if(!this.checkout){
        this.checkoutEl=root.createDiv();
        this.checkout=new PurchaseView(this.checkoutEl,this.client,this.i18n,async()=>{if(!this.alive)return;await this.refresh();if(this.alive)this.render();});
        this.checkout.mount();
      }
      root.appendChild(this.checkoutEl!);
      root.appendChild(actions);
    }
    if (this.busy)
      feedbackRoot.createEl("p", {
        text: this.i18n.t("account.working"),
        attr: { role: "status" },
      });
    if (this.message)
      feedbackRoot.createEl("p", {
        text: this.message,
        attr: { role: "alert" },
        cls: "wisp-membership-message",
      });
    const links = feedbackRoot.createDiv({ cls: "wisp-membership-actions wisp-membership-legal" });
    for (const [path, label] of [
      ["privacy", "account.privacy"],
      ["terms", "account.terms"],
    ] as const)
      links.createEl("a", {
        text: this.i18n.t(label),
        href: `${this.client.config.website}/${path}`,
        attr: { target: "_blank", rel: "noopener noreferrer" },
      });

  }
}
function formatDate(value?: string | number): string {
  return Number(value) > 0 ? new Date(Number(value)).toLocaleString() : "—";
}

/** API remaining already excludes reservations. No raw quota is put in the DOM. */
export function quotaPercentage(remaining: number, limit: number): number | null {
  if (!Number.isFinite(remaining) || !Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(100, Math.max(0, remaining / limit * 100));
}
