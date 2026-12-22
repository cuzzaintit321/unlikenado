importScripts('common.js')
const db=chrome.storage.local
const read=async()=> (await db.get('job')).job
async function save(j) {
  await db.set({job:j})
  await chrome.action.setBadgeText({text:({running:'ON',auth:'!',paused:'II'})[j.state]||''})
  await chrome.action.setBadgeBackgroundColor({color:j.state==='running'?'#097b65':'#af4c31'})
}
async function notify(message) {
  try { await chrome.notifications.create('status',{type:'basic',iconUrl:'icon.png',title:'UnlikeNado',message}) } catch(e){console.warn(e)}
}
async function finish(j,state,note) {
  if(live(j)) j.elapsed+=Math.max(0,Math.min(Date.now(),j.seen+15000)-j.started)
  j.state=state
  j.note=note
  if(state==='stopped'||state==='done'){
    const {history=[]}=await db.get('history')
    await db.set({history:[{at:Date.now(),from:j.from,to:j.to,batches:j.batches,count:j.count,state},...history].slice(0,30)})
  }
  await save(j)
  if(state!=='stopped') await notify(note+' · '+j.batches+' batches submitted')
}
async function launch(j) {
  // Create a new tab before navigation so the content script can identify its owner.
  const tab=await chrome.tabs.create({url:'about:blank',active:!j.daily})
  j.tab=tab.id
  j.run=crypto.randomUUID()
  j.state='running'
  j.note='Opening Activity Log'
  j.seen=Date.now()
  j.started=Date.now()
  await save(j)
  await chrome.storage.session.set({run:j.run})
  await chrome.tabs.update(tab.id,{url:target(j)})
}
function fresh(base,from,to,daily=false) {
  if(!base || ![from,to].every(v=>/^\d{4}-\d\d-\d\d$/.test(v)&&day(noon(v))===v) ||
     from>to || to>day(new Date())) throw Error('Check the dates and open Likes and reactions.')
  return {base,from,to,daily,batches:0,count:0,unknown:0,elapsed:0}
}
async function schedule(time) {
  await chrome.alarms.clear('daily')
  if(time) await chrome.alarms.create('daily',{when:nextRun(time)})
}
async function handle(m,s) {
  const j=await read()
  if(s.tab && !s.url.startsWith(chrome.runtime.getURL(''))) {
    if(!live(j)||s.tab.id!==j.tab||s.frameId!==0||
       (await chrome.storage.session.get('run')).run!==j.run) return
    if(m.type!=='hello' && m.run!==j.run) return
    if(!matches(j,s.url)) return finish(j,'paused','Profile or date filter changed. Review the tab.')
    j.seen=Date.now()
    if(m.type==='hello') {
      j.doc=s.documentId
      j.note='Checking date filters'
      await save(j)
      return j
    }
    if(j.doc!==s.documentId) return
    if(m.type==='pause') return finish(j,'paused',m.note)
    if(m.type==='done') return finish(j,'done','No reactions shown after two checks.')
    if(m.type==='auth' && j.state!=='auth') {
      j.state='auth'
      j.note='Confirm your identity in Facebook'
      await notify(j.note)
    }
    if(m.type==='back') j.state='running'
    if(m.type==='reserve') {
      if(j.pending) return finish(j,'paused','Previous batch still pending.')
      j.pending=m.key
    }
    if(m.type==='submitted') {
      if(!j.pending) return
      j.previous=j.pending
      delete j.pending
      j.batches++
      if(m.count) j.count+=m.count
      else j.unknown++
    }
    if(m.date) { j.date=m.date; j.firstDate ||= m.date }
    if(m.note) j.note=m.note
    if(m.type!=='check' || j.seen-(j.pulse||0)>15000) {
      j.pulse=j.seen
      await save(j)
    }
    return true
  }
  if(!s.url?.startsWith(chrome.runtime.getURL(''))) return
  if(m.type==='start' && !resumable(j)) {
    await launch(fresh(profile(m.url),m.from,m.to))
  } else if(m.type==='pause' && live(j)) {
    await finish(j,'paused','Paused. Check the last batch before resuming.')
  } else if(m.type==='resume' && j?.state==='paused') {
    if(j.pending){ j.previous=j.pending; delete j.pending }
    if(m.reviewed) delete j.previous
    await launch(j)
  } else if(m.type==='stop' && resumable(j)) {
    await finish(j,'stopped','Stopped. Submitted changes cannot be undone.')
  } else if(m.type==='daily') {
    const base=profile(m.url)
    if(m.time && (!base || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time))) throw Error('Open Likes and reactions and select a time.')
    await db.set({daily:m.time?{base,time:m.time}:null})
    await schedule(m.time)
  } else if(m.type==='focus' && j?.tab) {
    const t=await chrome.tabs.update(j.tab,{active:true})
    await chrome.windows.update(t.windowId,{focused:true})
  }
  return true
}
// Serialize state transitions across the popup, worker tab and alarms.
let queue=Promise.resolve()
function serial(fn) {
  const result=queue.then(fn)
  queue=result.catch(console.error)
  return result
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  serial(()=>handle(m,s)).then(v=>reply(v??false),e=>reply({error:e.message}))
  return true
})
chrome.tabs.onRemoved.addListener(id=>serial(async()=>{
  const j=await read()
  if(live(j)&&j.tab===id) await finish(j,'paused','Activity tab closed. Resume to open a fresh tab.')
}))
chrome.notifications.onClicked.addListener(()=>serial(async()=>{
  const j=await read()
  if(j?.tab && resumable(j)) await chrome.tabs.update(j.tab,{active:true})
}))
async function setup(){
  const {daily,job}=await db.get(['daily','job'])
  if(live(job) && (await chrome.storage.session.get('run')).run!==job.run)
    await finish(job,'paused','Saved after browser restart. Review and resume.')
  await schedule(daily?.time)
  await chrome.alarms.create('watch',{periodInMinutes:1})
}
chrome.runtime.onStartup.addListener(()=>serial(setup))
chrome.runtime.onInstalled.addListener(()=>serial(setup))
chrome.alarms.onAlarm.addListener(a=>serial(async()=>{
  const {daily,job}=await db.get(['daily','job'])
  if(a.name==='watch'){
    if(live(job)&&Date.now()-job.seen>300000)
      await finish(job,'paused','Activity tab stopped responding. Check Facebook.')
    return
  }
  if(!daily || a.name!=='daily') return
  await schedule(daily.time)
  if(resumable(job)) return notify('Daily cleanup skipped while a job is active or paused.')
  const date=yesterday()
  const {lastDaily}=await db.get('lastDaily')
  if(lastDaily===date) return
  await db.set({lastDaily:date})
  await launch(fresh(daily.base,date,date,true))
}))
