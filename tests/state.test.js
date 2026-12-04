const test=require("node:test"), assert=require("node:assert/strict");
const CallState=require("../extension/controller.js");
test("repeated wake rejected; silence expires and then wake can reopen",()=>{
  let t=0; const c=new CallState(60000,()=>t);
  assert(c.start()); assert.equal(c.start(),false);
  t=73000; assert.equal(c.expired(),false); c.opened();
  t+=59999; assert.equal(c.expired(),false);
  t++; assert(c.expired()); c.reset(); assert(c.start());
});
test("speech and audible remote response both extend the idle deadline",()=>{
  let t=0; const c=new CallState(30000,()=>t); c.start(); c.opened();
  t=29500;c.heard(); t=59000;c.heard();
  t=88999;assert.equal(c.expired(),false);t++;assert(c.expired());
});
