// @vitest-environment happy-dom
import {beforeEach,it,expect} from "vitest";
import {installObsidianDom} from "./helpers/obsidian-dom";
beforeEach(installObsidianDom);
import {DownloadProgress} from "../src/views/DownloadProgress";
import {I18n} from "../src/i18n/I18n";
it("shows known size, indeterminate size and distinct terminal states",()=>{
 const view=new DownloadProgress(new I18n("zh-CN"));const bar=view.el.querySelector("progress")!;
 view.update({phase:"downloading",bytes:1024});expect(bar.hasAttribute("value")).toBe(false);expect(view.el.textContent).toContain("1.0 KiB");
 view.update({phase:"downloading",bytes:1024,total:2048});expect(bar.value).toBe(50);expect(view.el.textContent).toContain("50%");
 view.update({phase:"verifying",bytes:2048,total:2048});expect(bar.value).toBe(99);expect(view.el.textContent).toContain("校验");
 view.update({phase:"completed",bytes:2048,total:2048});expect(bar.value).toBe(100);expect(view.el.textContent).toContain("已保存");
 view.update({phase:"cancelled",bytes:1024});expect(view.el.textContent).toContain("取消");
 expect(view.el.textContent).not.toContain("https://");
});
it("reuses a failed card for the same media retry without hiding unrelated failures",async()=>{
 const {DownloadProgressList}=await import("../src/views/DownloadProgress");
 const host=document.createElement("div");const list=new DownloadProgressList(new I18n("zh-CN"),el=>host.append(el));
 list.register("first",{media_id:"video"});list.update("first",{phase:"failed",bytes:0,total:100});
 list.register("other",{media_id:"photo"});list.update("other",{phase:"failed",bytes:0});
 list.register("retry",{media_id:"video",max_size_mib:200});list.update("retry",{phase:"completed",bytes:100,total:100});
 expect(host.children).toHaveLength(2);
 expect(host.querySelectorAll('[data-phase="failed"]')).toHaveLength(1);
 expect(host.querySelectorAll('[data-phase="completed"]')).toHaveLength(1);
});
