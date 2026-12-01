import type { LiteAgentToolProgress } from "../core/LiteAgentTypes";
import type { I18n } from "../i18n/I18n";
export class DownloadProgress {
 readonly el=createDiv();
 private readonly label=createSpan();
 private readonly amount=createSpan();
 private readonly bar=createEl("progress");
 constructor(private readonly i18n:I18n){
  this.el.className="wisp-download-progress";const heading=createDiv();heading.className="wisp-download-progress-heading";
  this.label.setAttribute("role","status");this.label.setAttribute("aria-live","polite");this.amount.className="wisp-download-progress-amount";heading.append(this.label,this.amount);this.bar.max=100;this.bar.setAttribute("aria-label",i18n.t("download.downloading"));this.el.append(heading,this.bar);
 }
 update(value:LiteAgentToolProgress):void{
  this.label.textContent=this.i18n.t(`download.${value.phase}`);this.el.dataset.phase=value.phase;
  const bytes=Math.max(0,value.bytes);const total=value.total&&value.total>0?value.total:undefined;
  const percent=total?Math.min(value.phase==="completed"?100:99,Math.floor(bytes/total*100)):undefined;
  this.amount.textContent=total?`${percent}% · ${formatBytes(bytes)} / ${formatBytes(total)}`:formatBytes(bytes);
  if(value.phase==="completed")this.bar.value=100;else if(percent!==undefined)this.bar.value=percent;else this.bar.removeAttribute("value");
 }
}
function formatBytes(bytes:number):string{if(bytes<1024)return `${bytes} B`;if(bytes<1024*1024)return `${(bytes/1024).toFixed(1)} KiB`;return `${(bytes/1024/1024).toFixed(1)} MiB`;}

export class DownloadProgressList {
 private readonly calls=new Map<string,string>();
 private readonly cards=new Map<string,{view:DownloadProgress;phase:LiteAgentToolProgress["phase"]}>();
 constructor(private readonly i18n:I18n,private readonly insert:(el:HTMLElement)=>void){}
 register(id:string,args:unknown):void{
  const input=args as {media_id?:unknown;folder?:unknown}|null;
  const key=input&&typeof input.media_id==="string"?JSON.stringify([input.media_id,input.folder??"Attachments/Deepdian"]):id;
  const previous=this.cards.get(key);
  this.calls.set(id,previous?.phase==="failed"||previous?.phase==="cancelled"?key:previous?id:key);
 }
 update(id:string,progress:LiteAgentToolProgress):void{
  const key=this.calls.get(id)??id;
  let card=this.cards.get(key);
  if(!card){card={view:new DownloadProgress(this.i18n),phase:progress.phase};this.cards.set(key,card);this.insert(card.view.el);}
  card.phase=progress.phase;card.view.update(progress);
 }
}
