import {Platform} from "obsidian";
import QRCode from "qrcode";
import {I18n,type TranslationKey} from "../i18n/I18n";
import {MembershipClient,type PurchaseCatalog,type PurchaseOrder,type PurchasePlan} from "./MembershipClient";

export const desktopChannels=["CHANNEL_WECHAT_NATIVE","CHANNEL_ALIPAY_WAP_QR_CODE"];
export const mobileChannels=["CHANNEL_ALIPAY_WAP","CHANNEL_WECHAT_H5"];
export function checkoutChannels(channels:string[],mobile:boolean):string[]{return (mobile?mobileChannels:[...desktopChannels,...(channels.includes("CHANNEL_ALIPAY_WAP_QR_CODE")?[]:["CHANNEL_ALIPAY_PAGE"])]).filter(c=>channels.includes(c));}
export function safePaymentLink(order:PurchaseOrder):string {
 if(order.status!=="pending"||Number(order.expiresAtMs)<=Date.now())return "";
 try{const url=new URL(order.paymentUrl||"");return url.protocol==="https:"&&!url.username&&!url.password?url.href:"";}catch{return "";}
}
export class PurchaseView {
 private alive=false;
 private busy=false;
 private polling=false;
 private notified=false;
 private catalog?:PurchaseCatalog;
 private planId="";
 private channel="";
 private orderValue?:PurchaseOrder;
 private error="";
 private timer?:number;
 private pollTimer?:number;
 private unsubscribe?:()=>void;
 private identity="";
 constructor(readonly contentEl:HTMLElement,private readonly client:MembershipClient,private readonly i18n:I18n,private readonly onPaid:()=>Promise<void>){}
 private t(key:TranslationKey,values?:Record<string,string>):string{return this.i18n.t(key,values);}
 mount():void{
  this.alive=true;this.identity=this.client.config.api+"|"+this.client.userId;
  this.contentEl.addClass("wisp-subscription-card");
  this.unsubscribe=this.client.subscribe(()=>{if(!this.client.signedIn||this.identity!==this.client.config.api+"|"+this.client.userId)this.destroy();});
  window.addEventListener("focus",this.onFocus);document.addEventListener("visibilitychange",this.onFocus);
  void this.run(async()=>{this.catalog=await this.client.catalog();this.planId=this.catalog.plans?.[0]?.id||"";this.channel=checkoutChannels(this.catalog.channels||[],Platform.isMobile)[0]||"";});
 }
 destroy():void{this.alive=false;window.clearInterval(this.timer);window.clearInterval(this.pollTimer);this.unsubscribe?.();window.removeEventListener("focus",this.onFocus);document.removeEventListener("visibilitychange",this.onFocus);this.contentEl.empty();}
 private readonly onFocus=():void=>{if(this.alive&&document.visibilityState==="visible")void this.poll();};
 private async run(fn:()=>Promise<void>):Promise<void>{if(this.busy||!this.alive)return;this.busy=true;this.error="";this.render();try{await fn();}catch{if(this.alive)this.error=this.t("purchase.error");}finally{this.busy=false;if(this.alive)this.render();}}
 private button(parent:HTMLElement,text:string,fn:()=>void,primary=false):HTMLButtonElement{const b=parent.createEl("button",{text});if(primary)b.addClass("mod-cta");b.disabled=this.busy;b.addEventListener("click",fn);return b;}
 private select(parent:HTMLElement,label:string,items:{value:string;label:string}[],value:string,onChange:(v:string)=>void):void{
  const row=parent.createEl("label",{cls:"wisp-subscription-row"});row.createSpan({text:label});const select=row.createEl("select");select.disabled=this.busy;
  items.forEach(item=>select.createEl("option",{text:item.label,value:item.value}));select.value=value;select.addEventListener("change",()=>{onChange(select.value);this.render();});
 }
 private channelName(c:string):string{return this.t(c.includes("WECHAT")?"purchase.wechat":"purchase.alipay");}
 private plan():PurchasePlan|undefined{return this.catalog?.plans?.find(p=>p.id===this.planId);}
 private money(value:string,currency:string):string{return new Intl.NumberFormat(undefined,{style:"currency",currency:currency||"CNY"}).format(Number(value)/100);}
 private async create():Promise<void>{await this.run(async()=>{
  const order=await this.client.createCheckout(this.planId,this.channel);if(!this.alive)return;
  this.orderValue=order;await this.accept(order);if(!this.alive)return;this.startTimers();
 });}
 private startTimers():void{
  window.clearInterval(this.timer);window.clearInterval(this.pollTimer);
  if(this.orderValue?.status!=="pending")return;
  this.timer=window.setInterval(()=>{if(!this.alive||!this.orderValue)return;const left=Math.max(0,Math.ceil((Number(this.orderValue.expiresAtMs)-Date.now())/1000));const node=this.contentEl.querySelector(".wisp-payment-countdown");if(node)node.textContent=this.t("purchase.remaining",{time:`${Math.floor(left/60)}:${String(left%60).padStart(2,"0")}`});if(left===0){window.clearInterval(this.timer);window.clearInterval(this.pollTimer);this.render();}},1000);
  this.pollTimer=window.setInterval(()=>{if(document.visibilityState==="visible")void this.poll();},5000);
 }
 private async accept(order:PurchaseOrder):Promise<void>{
  if(!this.alive)return;this.orderValue=order;
  if(order.status!=="pending"){window.clearInterval(this.timer);window.clearInterval(this.pollTimer);}
  if(order.status==="paid"&&!this.notified){await this.onPaid();if(!this.alive)return;this.notified=true;try{this.client.resetCheckout(order.planId,order.channel);}catch{/* Confirmed access is retained if local request cleanup fails. */}}
 }
 private async poll():Promise<void>{
  if(!this.alive||this.busy||this.polling||!this.orderValue||this.orderValue.status!=="pending")return;
  this.polling=true;const no=this.orderValue.orderNo;
  try{const order=await this.client.order(no);if(!this.alive||this.orderValue?.orderNo!==no)return;await this.accept(order);if(this.alive){this.error="";this.render();}}
  catch{if(this.alive){this.error=this.t("purchase.queryError");this.render();}}finally{this.polling=false;}
 }
 private render():void{
  if(!this.alive)return;const root=this.contentEl;root.empty();
  const order=this.orderValue;
  if(order){
   const paid=order.status==="paid",expired=order.status==="expired"||order.status==="closed"||Number(order.expiresAtMs)<=Date.now();
   root.createEl("p",{text:this.plan()?.name||order.planId,cls:"wisp-payment-summary"});root.createEl("strong",{text:this.money(order.amount,order.currency),cls:"wisp-payment-amount"});
   if(paid){root.createEl("p",{text:this.t(this.notified?"purchase.paid":"purchase.refreshPending"),cls:"wisp-payment-success",attr:{role:"status"}});if(this.notified)this.button(root,this.t("account.trialBegin"),()=>{this.orderValue=undefined;this.render();},true);else this.button(root,this.t("account.refresh"),()=>{void this.run(()=>this.accept(order));},true);}
   else if(order.status==="review"){root.createEl("p",{text:this.t("purchase.review"),attr:{role:"status"}});}
   else if(expired){root.createEl("p",{text:this.t("purchase.expired")});this.button(root,this.t("purchase.again"),()=>{this.client.resetCheckout(order.planId,order.channel);this.orderValue=undefined;this.notified=false;this.render();});}
   else if(order.status==="pending"){
    const paymentUrl=order.paymentUrl||"";
    if(order.paymentAction==="qr_code"&&this.validQR(order)){
     const canvas=root.createEl("canvas",{cls:"wisp-payment-qr",attr:{"aria-label":this.t("purchase.qrLabel",{channel:this.channelName(order.channel)})}});
     void QRCode.toCanvas(canvas,paymentUrl,{width:220,margin:3,errorCorrectionLevel:"M"}).catch(()=>{if(this.alive&&canvas.isConnected){canvas.remove();root.createEl("p",{text:this.t("purchase.error"),attr:{role:"alert"}});}});
     root.createEl("p",{text:this.t("purchase.scan",{channel:this.channelName(order.channel)})});
    }else if(order.paymentAction==="redirect"&&safePaymentLink(order)){
     root.createEl("a",{text:this.t("purchase.openPay"),href:safePaymentLink(order),cls:"wisp-plans-link",attr:{target:"_blank",rel:"noopener noreferrer"}});
     root.createEl("p",{text:this.t("purchase.return")});
    }else root.createEl("p",{text:this.t("purchase.invalidPay")});
    root.createEl("p",{cls:"wisp-payment-countdown",text:this.t("purchase.remaining",{time:this.countdown(order)})});
    this.button(root,this.t("purchase.check"),()=>{void this.poll();});
   }else root.createEl("p",{text:this.t("purchase.unavailable")});
  }else if(this.catalog){
   const plans=this.catalog.plans||[],channels=checkoutChannels(this.catalog.channels||[],Platform.isMobile);
   const website=root.createDiv({cls:"wisp-subscription-row"});const info=website.createDiv();info.createSpan({text:this.t("purchase.pricing")});info.createEl("p",{text:this.t("purchase.pricingDetail")});const visit=this.button(website,this.t("purchase.website"),()=>{void this.run(async()=>{const identity=this.identity;const link=await this.client.purchaseLink();if(!this.alive||identity!==this.identity)return;const anchor=document.body.createEl("a",{href:link.url,cls:"external-link",attr:{target:"_blank",rel:"noopener noreferrer",hidden:""}});try{anchor.click();}finally{anchor.remove();}});});visit.addClass("wisp-subscription-website");
   if(!plans.length)root.createEl("p",{text:this.t("purchase.noPlans"),attr:{role:"status"}});
   else{
    const plan=this.plan();if(plan){const quote=root.createDiv({cls:"wisp-subscription-quote"});quote.createEl("strong",{text:`${plan.name} · ${this.money(plan.priceCents,plan.currency)} / ${this.t("purchase.days",{days:plan.durationDays})}`});}
    this.select(root,this.t("purchase.plan"),plans.map(p=>({value:p.id,label:p.name})),this.planId,v=>this.planId=v);
    if(channels.length)this.select(root,this.t("purchase.channel"),channels.map(c=>({value:c,label:this.channelName(c)})),this.channel,v=>this.channel=v);
    else root.createEl("p",{text:this.t("purchase.noChannels"),cls:"wisp-membership-message",attr:{role:"status"}});
    const pay=root.createDiv({cls:"wisp-subscription-row"});const details=pay.createDiv();details.createSpan({text:this.t(Platform.isMobile||this.channel==="CHANNEL_ALIPAY_PAGE"?"purchase.payment":"purchase.scanTitle")});details.createEl("p",{text:this.t("purchase.paymentDetail")});const buy=this.button(pay,this.t("purchase.buy"),()=>{void this.create();},true);buy.disabled=this.busy||!channels.length;
   }
  }else root.createEl("p",{text:this.t("account.working")});
  if(order&&!paidOrder(order)){this.button(root,this.t("purchase.back"),()=>{window.clearInterval(this.timer);window.clearInterval(this.pollTimer);this.orderValue=undefined;this.error="";this.render();});}
  if(this.error){root.createEl("p",{text:this.error,cls:"wisp-membership-message",attr:{role:"alert"}});if(!this.catalog)this.button(root,this.t("account.refresh"),()=>{void this.run(async()=>{this.catalog=await this.client.catalog();this.planId=this.catalog.plans?.[0]?.id||"";this.channel=checkoutChannels(this.catalog.channels||[],Platform.isMobile)[0]||"";});});}
  root.createEl("p",{text:this.t("purchase.confirmedOnly"),cls:"wisp-payment-note"});
 }
 private countdown(order:PurchaseOrder):string{const left=Math.max(0,Math.ceil((Number(order.expiresAtMs)-Date.now())/1000));return `${Math.floor(left/60)}:${String(left%60).padStart(2,"0")}`;}
 private validQR(order:PurchaseOrder):boolean{
  if(order.channel==="CHANNEL_WECHAT_NATIVE")return /^weixin:\/\/wxpay\/bizpayurl\?pr=[A-Za-z0-9_-]+$/.test(order.paymentUrl||"");
  try{const u=new URL(order.paymentUrl||"");return u.origin===this.client.config.api&&u.pathname==="/payment/alipay/wap/checkout"&&!!u.searchParams.get("sig");}catch{return false;}
 }
}

function paidOrder(order:PurchaseOrder):boolean{return order.status==="paid";}
