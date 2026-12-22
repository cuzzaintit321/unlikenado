// Standalone offline integration test. Provide Playwright and optionally CHROME_BIN.
const {chromium}=require('playwright')
const fs=require('node:fs'),assert=require('node:assert/strict')
const src=f=>fs.readFileSync(f,'utf8')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN, args:['--disable-gpu']})
  try {
    const page=await browser.newPage({viewport:{width:370,height:610}})
    page.on('pageerror',error=>console.error(error))
    const base='https://www.facebook.com/example/allactivity'
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
    const range={from:'2024-03-01',to:'2024-03-31'}
    const target=await page.evaluate(src('common.js')+';target('+JSON.stringify({...range,base})+')')
    await page.goto(target)
    await page.evaluate(()=>{
      window.state={}
      const noop=()=>{}
      const event={addListener:noop}
      const store={get:async()=>structuredClone(state),set:async data=>Object.assign(state,structuredClone(data))}
      window.chrome={storage:{local:store,session:store,onChanged:event},
        runtime:{getURL:()=> 'chrome-extension://demo/',onMessage:{addListener:f=>window.dispatch=f},onStartup:event,onInstalled:event},
        action:{setBadgeText:noop,setBadgeBackgroundColor:noop},
        notifications:{create:noop,onClicked:event}, alarms:{onAlarm:event,clear:noop,create:noop},
        tabs:{create:async()=>({id:19}),update:noop,onRemoved:event}}
      window.importScripts=noop
      window.panelSend=m=>new Promise(res=>dispatch(m,{url:'chrome-extension://demo/panel.html'},res))
      window.contentSend=m=>new Promise(res=>dispatch(m,{url:location.href,tab:{id:19},documentId:'sample',frameId:0},res))
      chrome.runtime.sendMessage=contentSend
      window.renderList=()=>{
        document.body.innerHTML='<div>Mar 1, 2024</div><div>Mar 31, 2024</div><div>Likes and reactions</div>'+
          '<div><label><span>All</span></label><span hidden>18</span><button hidden>Deselect</button><button disabled>Remove</button></div>'+
          '<div>March 18, 2024</div><div>Example reacted to a post.</div><div>3:13 PM</div><button>View</button>'+
          '<div hidden role="dialog"><h2>Remove Interaction?</h2><button>Remove</button></div>'
        const [clear,remove,view,confirm]=document.querySelectorAll('button')
        document.querySelector('label').onclick=()=>{clear.hidden=false;clear.previousElementSibling.hidden=false;remove.disabled=false}
        remove.onclick=()=>confirm.parentElement.hidden=false
        confirm.onclick=()=>{
          window.clicks++
          confirm.parentElement.hidden=true
          if(window.timeoutCase) return
          clear.hidden=true;remove.disabled=true
          const pw=document.createElement('input');pw.type='password';document.body.append(pw)
          setTimeout(()=>pw.remove(),70)
        }
      }
      window.clicks=window.reloads=0
    })
    await page.addScriptTag({content:src('common.js')+'\n'+src('worker.js')})
    await page.evaluate(async({base,range})=>{
      await panelSend({type:'start',url:base+'?category_key=LIKEDPOSTS',...range})
      renderList()
    },{base,range})
    const content=src('activity.js').replace('location.reload()', 'window.reloads++')
      .replace('setTimeout(r,ms)','setTimeout(r,Math.min(ms,12))').replace('wait(idle,90)','wait(idle,0.06)')
    await page.evaluate(content)
    let result=await page.evaluate(()=>[state.job.count,clicks,reloads,state.job.state])
    assert.deepEqual(result,[18,1,1,'running'])
    await page.evaluate(content)
    assert.deepEqual(await page.evaluate(()=>[clicks,state.job.state]),[1,'paused'])
    await page.evaluate(async()=>{await panelSend({type:'resume',reviewed:true});renderList();window.timeoutCase=true})
    await page.evaluate(content)
    assert.deepEqual(await page.evaluate(()=>[clicks,reloads,state.job.batches]),[2,2,2])
    await page.evaluate(async()=>{await panelSend({type:'stop'});renderList()})
    await page.evaluate(content)
    assert.equal(await page.evaluate(()=>clicks),2)
    console.log('Passed offline DOM test with simulated Chrome APIs, verification, duplicate, timeout and stop.')
    if(process.env.PREVIEW){
      await page.evaluate(()=>{document.body.innerHTML='';chrome.runtime.sendMessage=panelSend})
      await page.setContent(src('panel.html').replace(/<script.*<\/script>/g,'').replace(/<link.*?>/,'').replace('icon.png','data:image/png;base64,'+fs.readFileSync('icon.png').toString('base64')))
      await page.addStyleTag({content:src('panel.css')})
      await page.addScriptTag({content:src('presets.js')+'\n'+src('panel.js')})
      await page.waitForTimeout(300)
      await page.screenshot({path:process.env.PREVIEW})
    }
  }finally{await browser.close()}
})()
