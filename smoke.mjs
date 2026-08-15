import { chromium } from 'playwright';
const BASE='http://localhost:4173';
const errors=[];
const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});
const p=await b.newPage({viewport:{width:1440,height:900}});
p.on('pageerror',e=>errors.push('pageerror: '+e.message));
await p.goto(BASE,{waitUntil:'networkidle'});
const hub=await p.evaluate(()=>document.body.innerText.slice(0,80));
// unconfigured env: game routes must show the setup notice, not a blank page
await p.goto(BASE+'/seen-jeem/setup',{waitUntil:'networkidle'});
await p.waitForTimeout(400);
const guarded=await p.evaluate(()=>document.body.innerText.trim().slice(0,120));
await p.screenshot({path:'/tmp/guard.png'});
await p.goto(BASE+'/signin',{waitUntil:'networkidle'});
await p.waitForTimeout(300);
const signin=await p.evaluate(()=>document.body.innerText.trim().slice(0,80));
await b.close();
console.log(JSON.stringify({hubRenders:hub.length>0,guarded,signin,errors},null,2));
