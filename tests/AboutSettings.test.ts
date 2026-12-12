// @vitest-environment happy-dom
import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('obsidian',async original=>({...await original<object>(),PluginSettingTab:class{update(){}},Notice:class{}}));
import {WispSettingTab,DEFAULT_WISP_SETTINGS} from '../src/settings/WispSettings';
import type {SettingDefinition,Setting} from 'obsidian';
import {installObsidianDom} from './helpers/obsidian-dom';
beforeEach(installObsidianDom);
it('loads the current remote contact image and allows keyboard navigation to About',()=>{
 const tab=new WispSettingTab({} as never,{manifest:{version:"9.8.7"}} as never,()=>({...DEFAULT_WISP_SETTINGS,language:'zh-CN'}),vi.fn(),{chat:vi.fn(),voice:vi.fn(),web:vi.fn()});
 const container=document.createElement('div');Object.defineProperty(tab,'containerEl',{value:container});
 const nav=tab.getSettingDefinitions()[0] as SettingDefinition;const navigation=container.createDiv();nav.render?.({settingEl:navigation} as Setting,{} as never);
 expect(navigation.querySelectorAll('[role="tab"]')).toHaveLength(4);
 navigation.querySelector('[data-page="byok"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));
 const about=tab.getSettingDefinitions()[1] as SettingDefinition;expect(about.name).toBe('关于');
 const panel=container.createDiv();about.render?.({settingEl:panel} as Setting,{} as never);
 expect(panel.getAttribute('aria-labelledby')).toBe('wisp-settings-about-tab');
 expect(panel.textContent).toContain('版本 9.8.7');
 expect(panel.textContent).toContain('微信扫码添加企业微信');
 const image=panel.querySelector<HTMLImageElement>('.wisp-contact-qr img')!;
 expect(image.getAttribute('src')).toMatch(/^https:\/\/www\.rrecurengine\.com\/images\/deepdian-contact\.jpg\?v=\d+$/);
 expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');
 image.dispatchEvent(new Event('error'));
 expect(panel.querySelector<HTMLElement>('.wisp-contact-quiet-zone')?.hidden).toBe(true);
 expect(panel.textContent).toContain('二维码暂时加载失败');
 expect(panel.querySelector('a[href="https://www.rrecurengine.com/images/deepdian-contact.jpg"]')).not.toBeNull();
 expect(panel.querySelector('details')?.open).toBe(false);
 expect(panel.querySelector('details img')?.getAttribute('src')).toBe(panel.querySelector('.wisp-contact-qr img')?.getAttribute('src'));
});
