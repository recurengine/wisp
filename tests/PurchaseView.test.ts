// @vitest-environment happy-dom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('qrcode',()=>({default:{toCanvas:vi.fn().mockResolvedValue(undefined)}}));
import {Platform} from 'obsidian';
import {PurchaseView,checkoutChannels,safePaymentLink} from '../src/membership/PurchaseView';
import {MembershipClient} from '../src/membership/MembershipClient';
import {I18n} from '../src/i18n/I18n';
import {installObsidianDom} from './helpers/obsidian-dom';
const modals:PurchaseView[]=[];
beforeEach(installObsidianDom);afterEach(()=>{modals.splice(0).forEach(m=>m.destroy());document.body.replaceChildren();});
const response=(v:unknown)=>new Response(JSON.stringify(v));
const order={orderNo:'DD123',planId:'plus',channel:'CHANNEL_WECHAT_NATIVE',amount:'990',currency:'CNY',durationDays:'30',status:'pending',expiresAtMs:String(Date.now()+900000),paymentUrl:'weixin://wxpay/bizpayurl?pr=TEST123',paymentAction:'qr_code'};
async function setup(poll:()=>Promise<Response>=async()=>response({...order,status:'paid'})){
 const secrets=new Map<string,string>();const client=new MembershipClient({secrets:{getSecret:k=>secrets.get(k)??null,setSecret:(k,v)=>{secrets.set(k,v)}},uuid:()=>"checkout-request-00001",now:()=>Date.now(),request:async url=>{
  if(url.endsWith('/Login'))return response({userId:'8',accessToken:'session',refreshToken:'refresh',accessExpiresAtMs:String(Date.now()+300000),refreshExpiresAtMs:String(Date.now()+600000)});
  if(url.endsWith('/ListPlans'))return response({plans:[{id:'plus',name:'Plus',priceCents:'990',currency:'CNY',durationDays:'30'}],channels:['CHANNEL_WECHAT_NATIVE']});
  if(url.endsWith('/CreateOrder'))return response(order);
  return poll();
 }});await client.login('member@example.com','123456');const paid=vi.fn().mockResolvedValue(undefined);const modal=new PurchaseView(document.createElement("div"),client,new I18n('zh-CN'),paid);modals.push(modal);document.body.append(modal.contentEl);modal.mount();await vi.waitFor(()=>expect(modal.contentEl.querySelector('select')).toBeTruthy());return {client,modal,paid};
}
it('uses only configured platform channels and refuses unsafe redirects',()=>{
 expect(checkoutChannels(['CHANNEL_ALIPAY_WAP','CHANNEL_WECHAT_NATIVE'],false)).toEqual(['CHANNEL_WECHAT_NATIVE']);expect(checkoutChannels(['CHANNEL_ALIPAY_WAP','CHANNEL_WECHAT_NATIVE'],true)).toEqual(['CHANNEL_ALIPAY_WAP']);
 expect(safePaymentLink({...order,paymentUrl:'javascript:alert(1)'})).toBe('');expect(safePaymentLink({...order,paymentUrl:'https://user:pass@example.com'})).toBe('');
});
it('creates a payment code and refreshes membership only after server confirmation',async()=>{
 const {modal,paid}=await setup();(modal.contentEl.querySelector('.mod-cta') as HTMLButtonElement).click();await vi.waitFor(()=>expect(modal.contentEl.querySelector('canvas')).toBeTruthy());expect(paid).not.toHaveBeenCalled();
 Array.from(modal.contentEl.querySelectorAll('button')).find(b=>b.textContent?.includes('我已支付'))!.click();await vi.waitFor(()=>expect(paid).toHaveBeenCalledTimes(1));expect(modal.contentEl.textContent).toContain('支付成功');
});
it('does not refresh an account after the payment dialog is closed',async()=>{
 let resolve!:(r:Response)=>void;const {modal,paid}=await setup(()=>new Promise(r=>{resolve=r}));
 (modal.contentEl.querySelector('.mod-cta') as HTMLButtonElement).click();await vi.waitFor(()=>expect(modal.contentEl.querySelector('canvas')).toBeTruthy());
 Array.from(modal.contentEl.querySelectorAll('button')).find(b=>b.textContent?.includes('我已支付'))!.click();modal.destroy();resolve(response({...order,status:'paid'}));await new Promise(r=>setTimeout(r,0));expect(paid).not.toHaveBeenCalled();expect(modal.contentEl.childElementCount).toBe(0);
});

it('keeps confirmed payment distinct from a failed entitlement refresh and allows retry',async()=>{
 const {modal,paid}=await setup();paid.mockRejectedValueOnce(new Error('offline'));
 (modal.contentEl.querySelector('.mod-cta') as HTMLButtonElement).click();await vi.waitFor(()=>expect(modal.contentEl.querySelector('canvas')).toBeTruthy());
 Array.from(modal.contentEl.querySelectorAll('button')).find(b=>b.textContent?.includes('我已支付'))!.click();await vi.waitFor(()=>expect(modal.contentEl.textContent).toContain('付款已确认'));
 expect(modal.contentEl.textContent).not.toContain('支付成功');
 (modal.contentEl.querySelector('.mod-cta') as HTMLButtonElement).click();await vi.waitFor(()=>expect(modal.contentEl.textContent).toContain('支付成功'));expect(paid).toHaveBeenCalledTimes(2);
});

it('keeps plans and prices visible when no payment channel is configured',async()=>{
 const {client,modal}=await setup();modal.destroy();vi.spyOn(client,'catalog').mockResolvedValue({plans:[{id:'plus',name:'Plus',priceCents:'990',currency:'CNY',durationDays:'30'}],channels:[]});const view=new PurchaseView(document.createElement('div'),client,new I18n('zh-CN'),async()=>{});modals.push(view);view.mount();await vi.waitFor(()=>expect(view.contentEl.textContent).toContain('9.90'));expect(view.contentEl.querySelector('select')?.value).toBe('plus');expect(view.contentEl.textContent).toContain('支付渠道暂不可用');expect(view.contentEl.querySelector<HTMLButtonElement>('.mod-cta')?.disabled).toBe(true);
});
it('shows mobile WAP payment directly in the embedded view',async()=>{
 Platform.isMobile=true;
 try{const {client,modal}=await setup();modal.destroy();vi.spyOn(client,'catalog').mockResolvedValue({plans:[{id:'plus',name:'Plus',priceCents:'990',currency:'CNY',durationDays:'30'}],channels:['CHANNEL_ALIPAY_WAP']});vi.spyOn(client,'createCheckout').mockResolvedValue({...order,channel:'CHANNEL_ALIPAY_WAP',paymentAction:'redirect',paymentUrl:'https://openapi.alipay.com/gateway.do'});const view=new PurchaseView(document.createElement('div'),client,new I18n('zh-CN'),async()=>{});modals.push(view);view.mount();await vi.waitFor(()=>expect(view.contentEl.querySelector('select')).toBeTruthy());view.contentEl.querySelector<HTMLButtonElement>('.mod-cta')!.click();await vi.waitFor(()=>expect(view.contentEl.querySelector('a[target="_blank"]')?.getAttribute('href')).toContain('alipay.com'));expect(document.querySelector('.modal')).toBeNull();}finally{Platform.isMobile=false;}
});

it('opens the matching website with a freshly minted ticket through the native external-link',async()=>{
 const {client,modal}=await setup();const issue=vi.spyOn(client,'purchaseLink').mockResolvedValue({url:'https://test.example/pricing#deepdian_ticket='+ 'a'.repeat(43),expiresAt:Date.now()+60000});let opened='';const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){opened=this.href;expect(this.className).toBe('external-link');});
 try{modal.contentEl.querySelector<HTMLButtonElement>('.wisp-subscription-website')!.click();await vi.waitFor(()=>expect(issue).toHaveBeenCalledTimes(1));await vi.waitFor(()=>expect(opened).toContain('test.example/pricing#deepdian_ticket='));expect(document.querySelector('a.external-link')).toBeNull();}finally{click.mockRestore();}
});
it('does not open a website when ticket issuance fails',async()=>{
 const {client,modal}=await setup();vi.spyOn(client,'purchaseLink').mockRejectedValue(new Error('offline'));const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});try{modal.contentEl.querySelector<HTMLButtonElement>('.wisp-subscription-website')!.click();await vi.waitFor(()=>expect(modal.contentEl.querySelector('[role="alert"]')).toBeTruthy());expect(click).not.toHaveBeenCalled();}finally{click.mockRestore();}
});
it('does not open a website for a destroyed account view after a delayed ticket',async()=>{
 const {client,modal}=await setup();let resolve!:(v:{url:string;expiresAt:number})=>void;vi.spyOn(client,'purchaseLink').mockImplementation(()=>new Promise(r=>resolve=r));const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});try{modal.contentEl.querySelector<HTMLButtonElement>('.wisp-subscription-website')!.click();modal.destroy();resolve({url:'https://test.example/pricing#deepdian_ticket='+ 'a'.repeat(43),expiresAt:Date.now()+60000});await new Promise(r=>setTimeout(r,0));expect(click).not.toHaveBeenCalled();}finally{click.mockRestore();}
});
