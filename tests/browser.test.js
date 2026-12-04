const test=require("node:test"),assert=require("node:assert/strict");
const vm=require("node:vm"),fs=require("node:fs"),CallState=require("../extension/controller.js");
function fixture({already=false, offTarget=false, temporaryFocus=false, denyFocus=false}={}) {
  const fake={id:111,windowId:1,active:true,audible:false,status:"complete",
    url:"https://chatgpt.com/dots?id=target"};
  const wrong={...fake,id:222,url:"https://chatgpt.com/dots?id=other"};
  const values={url:fake.url,enabled:true,start:"#phone",end:"#hangup",idleSeconds:60,temporaryFocus};
  let active=already,starts=0,stops=0,created=0,clock=10000,focused=!temporaryFocus;
  const events=[];
  const listeners={};
  const unsub=()=>({addListener:()=>{}});
  const context=vm.createContext({URL,CallState, Date:{now:()=>clock},
    // The controller's clock and app clock both use the fixture.
    setTimeout:(f,ms)=>ms<5000?f():0,clearTimeout:()=>{},setInterval:f=>{listeners.tick=f;},
    browser:{
      runtime:{
        connectNative:()=>({postMessage:m=>{
          if(!m.focus)return;
          events.push(m.focus);
          if(m.focus==="raise"&&!denyFocus) focused=true;
          if(m.focus==="restore") focused=false;
          queueMicrotask(()=>listeners.native({event:"focus",focusId:m.focusId,outcome:"ok"}));
        },onMessage:{addListener:f=>listeners.native=f},onDisconnect:unsub()}),
        onMessage:unsub(),
      },
      storage:{local:{get:async()=>values}},
      browserAction:{setTitle:async()=>{},setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
      commands:{onCommand:unsub()},
      windows:{update:async()=>{}},
      tabs:{query:async()=>offTarget?[wrong]:[wrong,fake],
        get:async id=>id===111?fake:wrong,
        create:async({url})=>{assert.equal(url,fake.url);created++;return fake;},
        update:async id=>assert.equal(id,111),
        sendMessage:async(id,m)=>{
          assert.equal(id,111);assert.equal(m.url,fake.url);
          const was=active;
          if(m.op==="start"&&!active){if(m.requireFocus)assert(focused);events.push("click");active=true;starts++;}
          if(m.op==="end"&&active){active=false;stops++;}
          return {ok:true,start:!was,end:was,focused};
        },
      },
    },
  });
  context.CallState=class extends CallState{constructor(){super(60000,()=>clock);}};
  vm.runInContext(fs.readFileSync(require.resolve("../extension/background.js"),"utf8"),context);
  return {events,start:async(wake=false)=>vm.runInContext(wake?"ready.then(()=>start(true))":"ready.then(start)",context),
    tick:async(dt,event)=>{
      clock+=dt;
      listeners.native({event:"alive"});
      if(event==="speech")listeners.native({event});
      if(event==="no-heartbeat")clock+=5001;
      return listeners.tick();
    },audible:v=>fake.audible=v,counts:()=>[starts,stops,created]};
}
test("wakes configured chat, not another Dot sharing the path",async()=>{
  const f=fixture({offTarget:true});
  assert.equal(await f.start(),"Call active.");
  assert.equal(await f.start(),"A call is already starting or active.");
  assert.deepEqual(f.counts(),[1,0,1]);
  f.audible(true);await f.tick(59000);
  f.audible(false);await f.tick(59000,"speech");
  await f.tick(59999);
  assert.deepEqual(f.counts(),[1,0,1]);
  await f.tick(1);
  assert.deepEqual(f.counts(),[1,1,1]);
  assert.equal(await f.start(),"Call active.");
});
test("does not end a preexisting manual call",async()=>{
  const f=fixture({already:true});
  assert.match(await f.start(),/not taken over/);
  await f.tick(120000);
  assert.deepEqual(f.counts(),[0,0,0]);
});
test("does not hang up on stale or failed mic",async()=>{
  const f=fixture();
  await f.start(); await f.tick(60000,"no-heartbeat");
  assert.deepEqual(f.counts(),[1,0,0]);
});
test("wake borrows focus before click and restores it before waiting for call",async()=>{
  const f=fixture({temporaryFocus:true});
  assert.equal(await f.start(true),"Call active.");
  assert.deepEqual(f.events,["begin","raise","claim","click","restore"]);
});
test("does not ring if the compositor will not focus Firefox",async()=>{
  const f=fixture({temporaryFocus:true,denyFocus:true});
  assert.match(await f.start(true),/no call was started/);
  assert.deepEqual(f.events,["begin","raise","restore"]);
  assert.deepEqual(f.counts(),[0,0,0]);
});
test("manual Test start keeps current behavior",async()=>{
  const f=fixture({temporaryFocus:true});
  assert.equal(await f.start(),"Call active.");
  assert.deepEqual(f.events,["click"]);
});
