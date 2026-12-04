"use strict";
const defaults={enabled:false,url:"",start:"",end:"",idleSeconds:60,temporaryFocus:false};
const call=new CallState();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let settings={...defaults}, tabId=null, native=null, ticking=false, note="Not configured.";
let callSettings=null, micAt=0;
let nextFocusId=0;
const focusPending=new Map();
function focusCommand(focus) {
  if(!native) return Promise.reject(new Error("Start the local wake listener before using temporary focus."));
  return new Promise((resolve,reject)=>{
    const focusId=++nextFocusId;
    const timer=setTimeout(()=>{
      focusPending.delete(focusId);
      reject(new Error("The desktop focus helper did not respond."));
    },5000);
    focusPending.set(focusId,{resolve,reject,timer});
    try { native.postMessage({focus,focusId}); }
    catch(e){clearTimeout(timer);focusPending.delete(focusId);reject(e);}
  });
}
async function waitForDocFocus(ms) {
  for(let left=ms;left>0;left-=100){
    if((await page("state")).focused) return true;
    await delay(100);
  }
  return false;
}
function chat(raw) {
  const u=new URL(raw);
  if(u.origin!=="https://chatgpt.com"||u.username||u.password||u.pathname==="/")
    throw new Error("Use the exact HTTPS address of your Dot conversation.");
  u.searchParams.sort();
  return u.origin+u.pathname.replace(/\/$/,"")+u.search;
}
function status(s,color="#42576b") {
  note=s;
  browser.browserAction.setTitle({title:"Dot Voice Launcher: "+s}).catch(()=>{});
  browser.browserAction.setBadgeBackgroundColor({color}).catch(()=>{});
  browser.browserAction.setBadgeText({text:call.phase==="active"?"ON":call.phase==="starting"?"…":""}).catch(()=>{});
}
function nativeMode() {
  try { native?.postMessage({call:call.phase!=="standby"}); } catch(_) {}
}
function reset(s) { tabId=null; callSettings=null; call.reset(); nativeMode(); status(s); }
async function page(op,cfg=callSettings,id=tabId) {
  const response=await browser.tabs.sendMessage(id,{kind:"dot-page",url:cfg.url,op,start:cfg.start,end:cfg.end,requireFocus:!!cfg.useTemporaryFocus});
  if(!response?.ok) throw new Error(response?.error||"Dot page not ready.");
  return response;
}
async function waitForPage() {
  for(let i=0;i<24;i++){
    const tab=await browser.tabs.get(tabId);
    if(tab.status==="complete") {
      const current=chat(tab.url);
      if(current!==callSettings.url) throw new Error("Firefox opened a different page. Check sign-in and your Dot URL.");
      try { return await page("state"); }
      catch(e) { if(!String(e).includes("Receiving end does not exist")) throw e; }
    }
    await delay(500);
  }
  throw new Error("The Dot tab did not become ready.");
}
async function start(fromWake=false) {
  if(call.phase!=="standby") return "A call is already starting or active.";
  if(!settings.url||!settings.start||!settings.end) return "Configure your Dot URL and both button selectors first.";
  if(!call.start()) return note;
  callSettings={...settings,url:chat(settings.url),useTemporaryFocus:fromWake&&settings.temporaryFocus}; call.idle=callSettings.idleSeconds*1000;
  nativeMode(); status("Opening your Dot chat…");
  let focusLease=false, restoreWarning="";
  try {
    if(callSettings.useTemporaryFocus){
      status("Saving the currently focused window…");
      await focusCommand("begin");
      focusLease=true;
    }
    const matches=(await browser.tabs.query({url:"https://chatgpt.com/*"})).filter(t=>{try{return chat(t.url)===callSettings.url;}catch(_){return false;}});
    const t=matches.find(t=>t.active)||matches[0]||await browser.tabs.create({url:callSettings.url,active:true});
    tabId=t.id;
    await browser.tabs.update(tabId,{active:true});
    await browser.windows.update(t.windowId,{focused:true}).catch(()=>{});
    const initial=await waitForPage();
    if(focusLease) {
      if(!await waitForDocFocus(350)){
        await focusCommand("raise");
        if(!await waitForDocFocus(1800)) throw new Error("Firefox did not receive focus; no call was started.");
      }
      await focusCommand("claim");
    }
    try {
      if(initial.end){ reset("A call is already open. It was not taken over."); return note; }
      if(!initial.start) throw new Error("No visible start button. Check sign-in and the start selector.");
      const result=await page("start");
      if(!result.start||result.end) throw new Error("The page changed before the call could start.");
      if(focusLease) await delay(400);
    } finally {
      if(focusLease){
        focusLease=false;
        try {await focusCommand("restore");}
        catch(_){restoreWarning=" Could not restore the former window.";}
      }
    }
    for(let i=0;i<30;i++){
      await delay(500);
      if((await page("state")).end){call.opened();status("Call active."+restoreWarning); return note;}
    }
    throw new Error("No active call was confirmed. Check the end selector and Firefox microphone permission.");
  } catch(e){
    if(focusLease) await focusCommand("restore").catch(()=>{});
    reset(e.message); return note;
  }
}
async function tick() {
  if(ticking||call.phase!=="active") return;
  ticking=true;
  try {
    const [t,current]=await Promise.all([browser.tabs.get(tabId),page("state")]);
    if(!current.end){reset("Call ended.");return;}
    if(t.audible) call.heard();
    // If the native host disconnected, the local microphone state is unknown.
    if(native && Date.now()-micAt<5000 && callSettings.enabled && call.expired()){
      const result=await page("end");
      if(!result.end) {reset("Call ended.");return;}
      for(let i=0;i<6;i++){
        await delay(400);
        if(!(await page("state")).end) {reset("Call ended after silence.");return;}
      }
      reset("The browser did not confirm hang-up; check the call tab.");
    }
  } catch(e){reset("Stopped tracking the call: "+e.message);}
  finally{ticking=false;}
}
setInterval(tick,1000);
function connect(){
  if(native||!settings.enabled) return;
  const p=browser.runtime.connectNative("dot_voice_launcher");
  native=p;
  p.onMessage.addListener(m=>{
    if(p!==native)return;
    if(m.event==="ready"){if(call.phase==="standby")status("Listening locally for the wake phrase.");nativeMode();}
    if(m.event==="alive")micAt=Date.now();
    if(m.event==="wake")void start(true);
    if(m.event==="focus"){
      const pending=focusPending.get(m.focusId);
      if(!pending)return;
      clearTimeout(pending.timer);
      focusPending.delete(m.focusId);
      if(m.error)pending.reject(new Error(m.error));
      else pending.resolve(m.outcome);
    }
    if(m.event==="speech")call.heard();
    if(m.event==="error")status("Microphone listener: "+m.message,"#a33");
  });
  p.onDisconnect.addListener(()=>{
    if(p!==native)return;
    native=null;
    for(const item of focusPending.values()){
      clearTimeout(item.timer);
      item.reject(new Error("Local focus helper disconnected."));
    }
    focusPending.clear();
    status("Local microphone listener disconnected. See setup in README.","#a33");
  });
  nativeMode();
}
const ready=browser.storage.local.get(defaults).then(s=>{settings=s;connect();});
browser.commands.onCommand.addListener(name=>{if(name==="start-dot") void ready.then(start);});
browser.runtime.onMessage.addListener((m,sender)=>{
  if(sender.id!==browser.runtime.id||sender.url!==browser.runtime.getURL("options.html"))return;
  return ready.then(async()=>{
    if(m.op==="get")return {settings,note,phase:call.phase};
    if(m.op==="start")return {note:await start()};
    if(m.op==="inspect"){
      const [t]=await browser.tabs.query({currentWindow:true,active:true});
      if(!settings.url||!t||chat(t.url)!==chat(settings.url))
        throw new Error("Open the configured Dot conversation in the active tab.");
      return await page("inspect",{...settings,url:chat(settings.url)},t.id);
    }
    if(m.op==="save"){
      const s=m.settings, idleSeconds=Number(s.idleSeconds), url=chat(s.url);
      if(!Number.isInteger(idleSeconds)||idleSeconds<15||idleSeconds>600)throw new Error("Idle timeout must be 15–600 seconds.");
      if(!s.start.trim()||!s.end.trim()||s.start.trim()===s.end.trim())throw new Error("Specify distinct start and end button selectors.");
      settings={enabled:!!s.enabled,url,start:s.start.trim(),end:s.end.trim(),idleSeconds,temporaryFocus:!!s.temporaryFocus};
      await browser.storage.local.set(settings);
      if(!settings.enabled && native){const p=native;native=null;p.disconnect();}
      if(settings.enabled)connect(); else status("Wake listener disabled.");
      return {settings,note};
    }
  }).catch(e=>({error:e.message}));
});
