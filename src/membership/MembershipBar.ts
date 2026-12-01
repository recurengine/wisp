import type { I18n } from "../i18n/I18n";
import type { MembershipClient } from "./MembershipClient";

/** Native, theme-aware account actions shared by desktop and mobile chat. */
export function mountMembershipBar(
  parent: HTMLElement,
  client: MembershipClient,
  i18n: I18n,
  open: (purchase: boolean) => void,
): () => void {
  const bar = parent.createDiv({ cls: "wisp-account-bar" });
  const account = bar.createEl("button", { attr: { type: "button" } });
  account.addEventListener("click", () => open(false));
  const hint = bar.createSpan({ cls: "wisp-account-bar-hint" });
  const purchase = bar.createEl("button", {
    text: i18n.t("account.subscribe"),
    cls: "wisp-account-bar-purchase",
    attr: { type: "button" },
  });
  purchase.addEventListener("click", () => open(true));
  const render = (): void => {
    hint.textContent = i18n.t(client.useHosted ? "account.mode.hosted" : "account.byokShort");
    account.textContent = i18n.t(client.signedIn ? "account.open" : "account.login");
    account.title = client.signedIn ? client.email || i18n.t("account.title") : i18n.t("account.login");
  };
  render();
  const unsubscribe = client.subscribe(render);
  return () => { unsubscribe(); bar.remove(); };
}
