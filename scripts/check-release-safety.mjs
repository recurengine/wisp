import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";

const tracked=execFileSync("git",["ls-files","-z"],{encoding:"utf8"}).split("\0").filter(Boolean);
const findings=[];
const credentials=/(?:sk-[a-f0-9]{32,}\b|tvly-[A-Za-z0-9_-]{32,}|open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/(?!00000000-0000-0000-0000-000000000000)[a-f0-9-]{36})/i;
function inspect(file,raw){
 if(credentials.test(raw))findings.push(`${file}: credential-like literal`);
 for(const value of raw.match(/https?:\/\/[^\s"'<>`\\]+/g)||[]){
  let host;try{host=new URL(value).hostname}catch{continue}
  if(!host.endsWith(".example")&&!host.endsWith(".invalid")&&!host.endsWith(".test")&&/(?:^|[.-])(?:test|staging)(?:[.-]|$)/i.test(host))findings.push(`${file}: test origin`);
 }
}
for(const file of tracked){
 if(/(?:^|\/)(?:\.env(?:\..*)?|data\.json|id_rsa|id_ed25519)$/.test(file)&&!file.endsWith(".example"))findings.push(`${file}: private file tracked`);
 if(/\.(?:ts|js|mjs|json|md|sh|yaml|yml)$/.test(file)){
  try{inspect(file,readFileSync(file,"utf8"))}catch(error){if(error.code!=="ENOENT")throw error}
 }
}
inspect("main.js",readFileSync("main.js","utf8"));
if(findings.length){process.stderr.write([...new Set(findings)].join("\n")+"\n");process.exit(1)}
process.stdout.write("Release safety check passed: no test origins, private files or credential-like literals.\n");
