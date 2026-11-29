#!/bin/sh
# Dev helper: run a read-only query against the local app. Usage: scripts/q.sh "select 1"
curl -s -X POST "http://localhost:${PORT:-3210}/api/query" -H 'content-type: application/json' --data "$(node -e 'process.stdout.write(JSON.stringify({sql: process.argv[1]}))' "$1")" | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let j;try{j=JSON.parse(s)}catch(e){console.log(s.slice(0,2000));return}
if(j.error){console.log("ERROR:",j.error);return}
const c=j.columns;const w=c.map(k=>Math.min(46,Math.max(k.length,...j.rows.map(r=>String(r[k]??"").length))));
console.log(c.map((k,i)=>k.padEnd(w[i])).join(" | "));
for(const r of j.rows)console.log(c.map((k,i)=>String(r[k]??"").slice(0,46).padEnd(w[i])).join(" | "));
console.log(`(${j.rowCount} rows, ${j.ms} ms)`)})'
