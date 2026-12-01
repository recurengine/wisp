// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { mountMembershipBar } from "../src/membership/MembershipBar";
import { MembershipClient } from "../src/membership/MembershipClient";
import { I18n } from "../src/i18n/I18n";
import { installObsidianDom } from "./helpers/obsidian-dom";
it("chat entry follows real login/logout, forwards purchase intent, and cleans up", async () => {
  installObsidianDom();
  const secrets = new Map<string, string>();
  const client = new MembershipClient({
    secrets: { getSecret: k => secrets.get(k) ?? null, setSecret: (k,v) => { secrets.set(k,v); } },
    uuid: () => "device", now: () => Date.now(),
    request: async url => new Response(JSON.stringify(url.endsWith('/Login') ? {
      userId: '42', accessToken: 'private', refreshToken: 'refresh',
      accessExpiresAtMs: String(Date.now()+300000), refreshExpiresAtMs: String(Date.now()+86400000),
    } : {})),
  });
  const root = document.createElement('div');
  const intents: boolean[] = [];
  const unmount = mountMembershipBar(root,client,new I18n('zh-CN'),v=>intents.push(v));
  const buttons = root.querySelectorAll('button');
  expect(buttons[0].textContent).toBe('登录');
  buttons[0].click(); buttons[1].click();
  expect(intents).toEqual([false,true]);
  await client.login('test@example.com','123456');
  expect(buttons[0].textContent).toBe('管理账户');
  expect(root.innerHTML).not.toContain('private');
  await client.logout();
  expect(buttons[0].textContent).toBe('登录');
  unmount();
  await client.login('other@example.com','123456');
  expect(root.childElementCount).toBe(0);
  expect(buttons[0].textContent).toBe('登录');
});
