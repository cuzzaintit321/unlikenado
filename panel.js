const $=id=>document.getElementById(id)
let job,daily,request
const today=day(new Date())
for(const [i,p] of presets.entries()) $('range').add(new Option(p.name,String(i)))
$('from').max=$('to').max=today
$('from').value=yesterday()
$('to').value=today
$('range').onchange=()=>{
  const p=presets[$('range').value]
  if(p){ $('from').value=p.from; $('to').value=p.to }
}
for(const k of ['from','to']) $(k).oninput=()=>{$('range').value=''}
function render(){
  const j=job
  $('setup').hidden=!!resumable(j)
  $('controls').hidden=!resumable(j)
  $('pause').hidden=!live(j)
  $('resume').hidden=j?.state!=='paused'
  $('focus').hidden=!resumable(j)
  $('when').textContent=daily?.time||'Off'
  $('enable').textContent=daily?'Update':'Enable'
  $('disable').hidden=!daily
  if(!j) return
  $('badge').textContent=j.state
  $('heading').textContent=fmt(j.from)+' – '+fmt(j.to)
  $('note').textContent=j.note
  $('batches').textContent=j.batches.toLocaleString()
  $('count').textContent=j.count.toLocaleString()+(j.unknown?'+':'')
  const days=distance(j.from,j.to)+1
  const used=j.date?Math.max(0,distance(j.date,j.to)):0
  const percent=j.state==='done'?100:Math.floor(100*used/days)
  $('progress').value=percent
  $('track').textContent=j.date?percent+'% of date range · Last seen '+fmt(j.date):'Waiting for the first reaction'
  const minutes=(j.elapsed+(live(j)?Date.now()-j.started:0))/60000
  const advanced=j.firstDate?distance(j.date,j.firstDate):0
  const eta=minutes*(days-used)/advanced
  $('eta').textContent=live(j)&&advanced>0&&j.batches>=2?
    (eta>=60?(eta/60).toFixed(1)+'h':Math.ceil(eta)+'m'):'—'
}
async function load(){
  const data=await chrome.storage.local.get(['job','daily','history'])
  job=data.job; daily=data.daily
  $('history').replaceChildren()
  for(const h of data.history||[]){
    const line=document.createElement('p')
    line.textContent=fmt(h.from)+' – '+fmt(h.to)+' · '+h.state+' · '+h.batches+' batches · '+h.count+' submitted · '+new Date(h.at).toLocaleString()
    $('history').append(line)
  }
  if(!data.history?.length) $('history').textContent='No completed runs yet.'
  render()
}
async function send(m){
  $('error').textContent=''
  try{
    const r=await chrome.runtime.sendMessage(m)
    if(r?.error) throw Error(r.error)
    await load()
  }catch(e){$('error').textContent=e.message}
}
async function review(type){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  const base=profile(tab.url)
  if(!base && type!=='resume'){
    $('error').textContent='Open Facebook → Activity Log → Likes and reactions, then reopen this panel.'
    return
  }
  const from=$('from').value,to=$('to').value,time=$('time').value
  if(type==='start' && (!from || !to || from>to || to>today)){
    $('error').textContent='Choose a valid range ending today or earlier.'
    return
  }
  request={type,url:base+'?category_key=LIKEDPOSTS',from,to,time,reviewed:type==='resume'}
  $('title').textContent=type==='daily'?'Enable daily removal?':type==='resume'?'Resume in a fresh tab?':'Remove likes and reactions?'
  $('summary').textContent=(type==='resume'?job.base:base).split('/')[3]+'\n'+
    (type==='daily'?'Every day at '+time+' for the previous calendar day.':
      type==='resume'?fmt(job.from)+' – '+fmt(job.to)+'\nReview the last batch first. This allows a retry.':
      fmt(from)+' – '+fmt(to))+'\n\nFacebook says removal cannot be undone.'
  $('dialog').showModal()
}
$('review').onclick=()=>review('start')
$('enable').onclick=()=>review('daily')
$('disable').onclick=()=>send({type:'daily',time:''})
$('resume').onclick=()=>review('resume')
$('cancel').onclick=()=>$('dialog').close()
$('accept').onclick=()=>{$('dialog').close();send(request)}
for(const type of ['stop','pause','focus']) $(type).onclick=()=>send({type})
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local')load()})
load().then(()=>{if(daily)$('time').value=daily.time})
setInterval(render,3000)
