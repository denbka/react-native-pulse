// Optional desktop-side CDP client for Metro targets exposing Profiler.
import { writeFile } from "node:fs/promises";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
const [id,seconds="10",file="pulse.cpuprofile"]=process.argv.slice(2);
const port=Number(process.env.METRO_PORT||8081);
const url=new URL("http://127.0.0.1:"+port+"/json/list");
const targets=await (await fetch(url,{redirect:"error",signal:AbortSignal.timeout(3000)})).json();
if(!id){console.table(targets.map(({id,title})=>({id,title})));process.exit(0);}
const target=targets.find(t=>String(t.id)===id);
if(!target||!(Number(seconds)>0&&Number(seconds)<=120))throw Error("Expected target ID and duration in (0,120] seconds");
const address=new URL(target.webSocketDebuggerUrl);
if(!["127.0.0.1","localhost","[::1]"].includes(address.hostname)||!["ws:","wss:"].includes(address.protocol))throw Error("Expected loopback target");
const ws=new WebSocket(address);
let seq=0;
function send(method){
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>end(Error("Timed out: "+method)),10000);
    function end(err,v){clearTimeout(timer);ws.removeEventListener("message",read);err?reject(err):resolve(v);}
    function read(event){
      const response=JSON.parse(event.data);
      if(response.id===id)end(response.error?Error(method+" · "+response.error.message):null,response.result);
    }
    ws.addEventListener("message",read);
    ws.send(JSON.stringify({id,method}));
  });
}
try{
  await once(ws,"open",{signal:AbortSignal.timeout(5000)});
  await send("Profiler.enable");
  await send("Profiler.start");
  await sleep(Number(seconds)*1000);
  const {profile}=await send("Profiler.stop");
  await writeFile(file,JSON.stringify(profile),{flag:"wx",mode:0o600});
  console.log("Saved "+file);
}finally{ws.close();}
