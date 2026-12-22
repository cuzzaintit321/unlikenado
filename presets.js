// Optional local date ranges for the popup. Stored in this folder only.
const presets = [
  {name:'Yesterday',from:yesterday(),to:yesterday()},
  {name:'This year',from:day(new Date(new Date().getFullYear(),0,1,12)),to:day(new Date())}
]
