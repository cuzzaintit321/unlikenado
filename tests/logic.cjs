const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
process.env.TZ='America/New_York'
const api=vm.runInNewContext(fs.readFileSync('common.js','utf8')+';({target,profile,matches,day,yesterday,nextRun,distance,fmt})',{URL})
const j={base:'https://www.facebook.com/example/allactivity',from:'2024-03-09',to:'2024-03-10'}
const url=api.target(j)
assert(api.matches(j,url))
for(const u of [url.replace('example','other'),url.replace('LIKEDPOSTS','COMMENTS'),url.replace('start_date','missing'),url+'&end_date=1',url.replace('facebook.com','facebook.com.example.com')]) assert(!api.matches(j,u))
assert.equal(api.yesterday(new Date('2024-03-11T00:15:00')),'2024-03-10')
assert.equal(api.distance(j.from,j.to),1)
assert.equal(api.fmt('2024-11-01'),'Nov 1, 2024')
assert.equal(new Date(api.nextRun('02:00',new Date('2024-03-09T14:00:00'))).getHours(),3)
assert.equal(new Date(api.nextRun('02:00',new Date('2024-11-02T14:00:00'))).getHours(),2)
console.log('Passed profile, range, calendar and daylight saving tests')
