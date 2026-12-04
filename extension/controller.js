"use strict";
// Independent clock/state machine. Only calls launched and confirmed here are owned.
class CallState {
  constructor(idle=60000, now=()=>Date.now()) {
    this.idle=idle; this.now=now; this.phase="standby"; this.last=0;
  }
  start() {
    if(this.phase!=="standby") return false;
    this.phase="starting"; return true;
  }
  opened() { this.phase="active"; this.heard(); }
  heard() { if(this.phase==="active") this.last=this.now(); }
  expired() { return this.phase==="active" && this.now()-this.last>=this.idle; }
  reset() { this.phase="standby"; }
}
if(typeof module!=="undefined") module.exports=CallState;
