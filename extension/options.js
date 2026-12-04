"use strict";
const $=id=>document.getElementById(id);
const fields=["url","start","end","idleSeconds"];
async function run(op,settings){
  try{
    const r=await browser.runtime.sendMessage({op,settings});
    $("status").textContent=r.error||r.note||"Done.";
    if(r.settings){
      for(const k of fields)$(k).value=r.settings[k];
      $("enabled").checked=r.settings.enabled;
      $("temporaryFocus").checked=r.settings.temporaryFocus;
    }
    if(r.buttons)$("buttons").textContent=r.buttons.map(b=>JSON.stringify(b)).join("\n");
  }catch(e){$("status").textContent=e.message;}
}
$("settings").addEventListener("submit",e=>{
  e.preventDefault();
  const values=Object.fromEntries(fields.map(k=>[k,$(k).value]));
  void run("save",{...values,enabled:$("enabled").checked,temporaryFocus:$("temporaryFocus").checked});
});
$("test").onclick=()=>void run("start");
$("inspect").onclick=()=>void run("inspect");
void run("get");
