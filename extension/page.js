"use strict";
function visible(node) {
  return node instanceof HTMLElement && node.getClientRects().length>0 &&
    getComputedStyle(node).visibility==="visible";
}
function control(selector) {
  const items=Array.from(document.querySelectorAll(selector)).filter(visible);
  if(items.length>1) throw new Error("Selector matches multiple visible controls.");
  if(!items.length) return null;
  const node=items[0];
  if(!(node instanceof HTMLButtonElement) && node.getAttribute("role")!=="button")
    throw new Error("The selector must target a button.");
  if(node.disabled || node.getAttribute("aria-disabled")==="true") return null;
  return node;
}
browser.runtime.onMessage.addListener((msg,sender)=>{
  if(sender.id!==browser.runtime.id || msg?.kind!=="dot-page") return;
  try {
    // Guard again in the tab: the SPA could have navigated since the background check.
    const u=new URL(location.href); u.searchParams.sort();
    if(u.origin+u.pathname.replace(/\/$/,"")+u.search!==msg.url)
      return Promise.resolve({ok:false,error:"This tab is no longer on the configured chat."});
    if(msg.op==="inspect") return Promise.resolve({ok:true,buttons:Array.from(
      document.querySelectorAll("button[aria-label],button[title],[role=button][aria-label]")
    ).filter(visible).map(n=>({label:n.getAttribute("aria-label"),title:n.getAttribute("title"),testId:n.getAttribute("data-testid")}))});
    const start=control(msg.start), end=control(msg.end);
    if(start && start===end) throw new Error("Start and end selectors identify the same button.");
    const focused=document.hasFocus();
    if(msg.op==="start" && msg.requireFocus && !focused)
      return Promise.resolve({ok:false,error:"Firefox lost focus before start; no call was started."});
    if(msg.op==="start" && start && !end) start.click();
    if(msg.op==="end" && end) end.click();
    return Promise.resolve({ok:true,start:!!start,end:!!end,focused});
  } catch(e) { return Promise.resolve({ok:false,error:e.message}); }
});
