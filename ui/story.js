// Scroll plays one sale as a flowchart. p runs 0-5: lock, pay, report, then the Yes branch, then the No branch.
(()=>{
document.documentElement.classList.add('js');
const calmNow=matchMedia('(prefers-reduced-motion:reduce)');
const seen=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');seen.unobserve(e.target)}}),{threshold:.18});
// Headings sharpen letter by letter. Screen readers get the plain sentence.
if(!calmNow.matches)document.querySelectorAll('.hero h1,h2.t').forEach(h=>{
  h.setAttribute('aria-label',h.innerText.replace(/\s+/g,' ').trim());
  const texts=[],w=document.createTreeWalker(h,NodeFilter.SHOW_TEXT);while(w.nextNode())texts.push(w.currentNode);let n=0;
  for(const t of texts){const f=document.createDocumentFragment();for(const bit of t.textContent.split(/(\s+)/)){if(!bit.trim()){f.append(bit);continue}const word=document.createElement('span');word.className='wd';word.ariaHidden='true';for(const ch of bit){const c=document.createElement('span');c.className='ch';c.style.setProperty('--n',n++);c.textContent=ch;word.append(c)}f.append(word)}t.replaceWith(f)}
  h.classList.add('bl');
});
document.querySelectorAll('.rv,.art,.sky,.bl').forEach(x=>seen.observe(x));
const g=id=>document.getElementById(id),clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),two=n=>String(Math.floor(n)).padStart(2,'0');
// When each piece is added, in scroll steps. The question sends you down one branch or the other.
const start=[['st',0],['n1',.3],['n2',1.2],['n3',2.2],['dq',2.6]],yes=[['hold',3.3],['got',3.65]],no=[['frz',4.25],['chk',4.45],['back',4.82]],all=[...start,...yes,...no];
// Chart pieces come into focus. An SVG filter is used because Safari can ignore CSS blur inside drawings.
const NS='http://www.w3.org/2000/svg',defs=document.querySelector('.stage').appendChild(document.createElementNS(NS,'defs'));
function focusIn(el){
  if(calmNow.matches)return;let f=g('fx-'+el.id);
  if(!f){f=document.createElementNS(NS,'filter');for(const [k,v] of Object.entries({id:'fx-'+el.id,x:'-25%',y:'-60%',width:'150%',height:'220%'}))f.setAttribute(k,v);f.append(document.createElementNS(NS,'feGaussianBlur'));defs.append(f)}
  const t0=performance.now(),run=el.run=(el.run||0)+1;f.firstChild.setAttribute('stdDeviation',9);el.setAttribute('filter',`url(#${f.id})`);
  const go=t=>{if(el.run!==run)return;const k=clamp((t-t0)/950);if(k>=1){el.removeAttribute('filter');return}f.firstChild.setAttribute('stdDeviation',(9*(1-k)**1.5).toFixed(2));requestAnimationFrame(go)};requestAnimationFrame(go);
}
const show=(el,on)=>{if(on&&!el.classList.contains('on'))focusIn(el);el.classList.toggle('on',on)};
function draw(p){
  const way=[...start,...(p<4?yes:no)],now=way.filter(([,s])=>p>=s).pop()[0];
  for(const [id,s] of all){const past=yes.some(y=>y[0]===id)&&p>=4,on=p>=s,c=g(id).classList;show(g(id),on);c.toggle('now',id===now);c.toggle('done',on&&id!==now);c.toggle('dim',past);
    const e=g('e-'+id),l=g('l-'+id),v=clamp((p-s+.2)/.2);if(e){e.style.strokeDashoffset=1-v;e.style.opacity=v?past?.4:1:0}if(l){show(l,v>.6);l.classList.toggle('dim',past)}}
  // Keep the chart centred while it grows.
  const low={st:46,n1:123,n2:199,n3:275,dq:324,hold:457}[now]||(p<4?533:640);g('cam').style.transform=`translateY(${(p>=4?0:Math.max(0,(642-low)/2-6))}px)`;
  for(const x of ['lk','l-lk'])show(g(x),p>=4.45);
  const left=86399*(1-clamp((p-4.45)/.36)),t=p>=4.81?'Time is up':`${two(left/3600)}:${two(left/60%60)}:${two(left%60)} left`,sub=g('chk').querySelector('.sub');if(sub.textContent!==t)sub.textContent=t;
}
const story=document.querySelector('.story'),steps=document.querySelector('.steps'),li=[...steps.querySelectorAll('li')];
let cur=0,raf=0;const room=()=>story.offsetHeight-innerHeight,top0=()=>story.getBoundingClientRect().top+scrollY;
const want=()=>clamp((scrollY-top0())/room())*5;
function tick(){raf=0;const w=want();if(calmNow.matches)cur=w>=5?5:Math.floor(w)+.999;else{cur+=(w-cur)*.16;if(Math.abs(w-cur)<.002)cur=w}
  draw(Math.min(cur,4.999));const k=Math.min(4,Math.floor(cur));li.forEach((x,i)=>{x.classList.toggle('on',i===k);i===k?x.setAttribute('aria-current','step'):x.removeAttribute('aria-current')});steps.style.setProperty('--p',cur/5);
  if(!calmNow.matches&&cur!==w)raf=requestAnimationFrame(tick)}
const wake=()=>{raf||=requestAnimationFrame(tick)};addEventListener('scroll',wake,{passive:true});addEventListener('resize',wake);
steps.addEventListener('click',e=>{const i=li.indexOf(e.target.closest('li'));if(i>=0&&e.target.closest('button'))scrollTo({top:top0()+(i+.97)/5*room(),behavior:calmNow.matches?'auto':'smooth'})});
tick();
})();
