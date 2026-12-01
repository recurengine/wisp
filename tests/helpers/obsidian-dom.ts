// Obsidian's DOM conveniences on a real happy-dom document.
export function installObsidianDom(): void {
  Object.assign(globalThis, {
    createEl: (tag:string) => document.createElement(tag),
    createDiv: () => document.createElement("div"),
    createSpan: () => document.createElement("span")
  });
  Object.assign(HTMLElement.prototype, {
    empty(this: HTMLElement) { this.replaceChildren(); },
    addClass(this: HTMLElement, ...names: string[]) { this.classList.add(...names); },
    removeClass(this: HTMLElement, ...names: string[]) { this.classList.remove(...names); },
    hasClass(this: HTMLElement, name: string) { return this.classList.contains(name); },
    toggleClass(this: HTMLElement, name: string, force: boolean) { this.classList.toggle(name, force); },
    setText(this: HTMLElement, text: string) { this.textContent = text; },
    appendText(this: HTMLElement, text: string) { this.append(text); },
    setAttr(this: HTMLElement, key: string, value: string) { this.setAttribute(key, value); },
    setCssProps(this: HTMLElement, values: Record<string, string>) { for (const [key, value] of Object.entries(values)) this.style.setProperty(key, value); },
    createEl(this: HTMLElement, tag: string, options: { cls?: string; text?: string; type?: string; value?: string; href?: string; attr?: Record<string, string> } = {}) {
      const element = document.createElement(tag);
      if (options.cls) element.className = options.cls;
      if (options.text) element.textContent = options.text;
      for (const [key, value] of Object.entries(options.attr ?? {})) element.setAttribute(key, value);
      for (const key of ["type", "value", "href"] as const) if (options[key] !== undefined) element.setAttribute(key, options[key]);
      this.append(element);
      return element;
    },
    createDiv(this: HTMLElement, options: object) { return this.createEl("div", options); },
    createSpan(this: HTMLElement, options: object) { return this.createEl("span", options); }
  });
}
