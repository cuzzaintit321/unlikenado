// Facebook's date pickers use local noon for calendar dates.
const day = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
const noon = s => new Date(s+'T12:00:00')
const fmt = s => noon(s).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})
const distance = (a,b) => Math.round((Date.parse(b)-Date.parse(a))/86400000)
function profile(raw) {
  try {
    const u = new URL(raw)
    if (!['https://www.facebook.com','https://facebook.com'].includes(u.origin) ||
        !/^\/[\w.\-]+\/allactivity\/?$/.test(u.pathname) ||
        u.searchParams.get('category_key') !== 'LIKEDPOSTS') return ''
    return u.origin+u.pathname.replace(/\/$/,'')
  } catch { return '' }
}
function target(j) {
  const u = new URL(j.base)
  u.searchParams.set('category_key','LIKEDPOSTS')
  u.searchParams.set('start_date',noon(j.from).getTime()/1000)
  u.searchParams.set('end_date',noon(j.to).getTime()/1000)
  return u.href
}
function matches(j,raw) {
  if(profile(raw)!==j.base) return false
  const q=new URL(raw).searchParams
  return [...new URL(target(j)).searchParams].every(([k,v])=>q.getAll(k).length===1 && q.get(k)===v)
}
function yesterday(now=new Date()) {
  return day(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1,12))
}
function nextRun(time,now=new Date()) {
  const [h,m]=time.split(':').map(Number)
  const when=new Date(now.getFullYear(),now.getMonth(),now.getDate(),h,m)
  if(when<=now) when.setDate(when.getDate()+1)
  return when.getTime()
}
const live = j => j && ['running','auth'].includes(j.state)
const resumable = j => live(j) || j?.state==='paused'
