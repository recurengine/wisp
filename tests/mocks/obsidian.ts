import { vi } from "vitest";

export class TFile {
  path = "";
}

export function normalizePath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\.\//, "");
}

export const requestUrl = vi.fn();

export function setIcon(element: HTMLElement, icon: string): void { element.dataset.icon = icon; }

export class Modal {
 modalEl: HTMLElement;
 contentEl: HTMLElement;
 constructor(_app: unknown){this.modalEl=document.createElement('section');this.contentEl=document.createElement('div');this.modalEl.append(this.contentEl);}
 setTitle(title:string):void{const heading=document.createElement('h2');heading.textContent=title;this.modalEl.prepend(heading);}
 open():void{document.body.append(this.modalEl);this.onOpen();}
 close():void{this.onClose();this.modalEl.remove();}
 onOpen():void{}
 onClose():void{}
}

export const Platform = {isMobile: false};

export class Setting {
 settingEl: HTMLElement;
 private nameEl: HTMLElement;
 constructor(container: HTMLElement) {
  this.settingEl=document.createElement("div");this.settingEl.className="setting-item";
  const info=document.createElement("div");info.className="setting-item-info";
  this.nameEl=document.createElement("div");this.nameEl.className="setting-item-name";
  info.append(this.nameEl);this.settingEl.append(info);container.append(this.settingEl);
 }
 setName(name:string):this {this.nameEl.textContent=name;return this;}
 setHeading():this {this.settingEl.classList.add("setting-item-heading");return this;}
}
