// @vitest-environment happy-dom
import {beforeEach,expect,it} from 'vitest';
import type {App} from 'obsidian';
import {TrialWelcomeModal} from '../src/membership/TrialWelcomeModal';
import {I18n} from '../src/i18n/I18n';
import {installObsidianDom} from './helpers/obsidian-dom';
beforeEach(installObsidianDom);
it('shows actual configured trial details and closes without purchasing',()=>{
 const modal=new TrialWelcomeModal({} as App,{days:7,startsAtMs:1000,endsAtMs:604801000},new I18n('zh-CN'),'https://example.com');
 modal.open();expect(modal.modalEl.textContent).toContain('7 天试用已开启');expect(modal.modalEl.textContent).toContain('到期不自动扣款');expect(modal.modalEl.textContent).toContain(new Date(604801000).toLocaleString());
 expect(modal.contentEl.querySelector('a')?.href).toBe('https://example.com/pricing');
 const button=modal.contentEl.querySelector('button')!;expect(document.activeElement).toBe(button);button.click();expect(modal.modalEl.isConnected).toBe(false);
});
