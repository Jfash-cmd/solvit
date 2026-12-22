// Shared by Solvit and the Demo Bank. Sample data lives in this browser only. In live mode it all comes from the local service.
const MIN=6e4,HR=36e5,KEY='solvit-demo-2';
const seed=()=>{const now=Date.now(),trades=[
{id:'S-104',noid:100,ngn:17000,buyer:'o1q7m…4xke',s:'hold',end:now+18*MIN+42e3,dur:30*MIN},
{id:'S-105',noid:250,ngn:42500,buyer:'o1zt2…9dfa',s:'wait',end:now+52*MIN,dur:HR},
{id:'S-106',noid:40,ngn:6800,buyer:'o1h8c…t3wn',s:'wait',end:now+95*MIN,dur:2*HR},
{id:'S-102',noid:600,ngn:102000,buyer:'o1k4e…m7rs',s:'recheck',end:now+21*HR+7*MIN,dur:24*HR},
{id:'S-101',noid:80,ngn:13600,buyer:'o1p9x…c2vj',s:'done',end:0},
{id:'S-099',noid:150,ngn:25500,buyer:'o1d3n…y8ua',s:'back',end:0}];
return {at:now,trades,log:[{id:2,code:'S-104',amt:17000,at:now-11*MIN,real:true,seen:'ok'},{id:1,code:'S-101',amt:13600,at:now-26*HR,real:true,seen:'ok'}]}};
// Sample timers go stale, so a demo left alone for six hours starts fresh.
function readDb(){if(LIVE)return liveDb;try{const d=JSON.parse(localStorage.getItem(KEY));if(d?.trades&&d.log&&Date.now()-d.at<6*HR)return d}catch{}const d=seed();writeDb(d);return d}
function writeDb(d){if(LIVE)return;d.at=Date.now();try{localStorage.setItem(KEY,JSON.stringify(d))}catch{}}
// The pretend watcher. It reads what the bank reports, matches code and amount, then moves the sale.
function watch(){if(LIVE)return false;const d=readDb(),now=Date.now();let hit=false;const go=(t,s,ms)=>{t.s=s;t.end=ms?now+ms:0;t.dur=ms||1;hit=true};
for(const p of d.log)if(!p.seen&&now-p.at>1800){const t=d.trades.find(t=>t.id===p.code);hit=true;
if(!t||!['wait','recheck'].includes(t.s))p.seen='closed';else if(p.amt!==t.ngn)p.seen='amount';else{p.seen='ok';if(t.s==='wait'){go(t,'hold',Math.max(0,t.end-now)+(t.hold||30)*MIN);t.fake=!p.real}}}
for(const t of d.trades){if(t.s==='recheck'&&now-(t.end-t.dur)>5000&&d.log.some(p=>p.code===t.id&&p.real&&p.seen==='ok')){go(t,'done');t.fake=false}
else if(t.end&&t.end<=now)go(t,t.s==='hold'?'done':'take')}
if(hit)writeDb(d);return hit}
// Live mode: ask the local service every two seconds and tell the page when something is new.
let liveDb={trades:[],log:[],ready:false};
async function sync(){let bad='';try{const r=await fetch('/api/state',{cache:'no-store'}),d=await r.json();if(!r.ok)throw new Error(d.error);liveDb={...d,ready:true}}catch(e){bad=e instanceof TypeError?'Solvit’s local service isn’t running.':e.message}
let x=document.querySelector('#down');if(bad){if(!x){x=document.createElement('div');x.id='down';x.className='demo';x.setAttribute('role','alert');document.body.append(x)}if(x.textContent!==bad)x.textContent=bad}else x?.remove();
if(!bad)dispatchEvent(new Event('solvit'))}
async function post(path,body){let r,d;try{r=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});d=await r.json()}catch{throw new Error('No answer from the local service. Check the sale before trying again.')}if(!r.ok)throw new Error(d.error);await sync();return d}
if(LIVE&&document.body.classList.contains('dash')){(async function again(){await sync();setTimeout(again,2000)})()}
