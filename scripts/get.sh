#!/bin/sh
# Dev helper: GET a local API path and print JSON (or a short error). Usage: scripts/get.sh /api/plan [node-expression using j]
OUT=$(curl -s -w '\n%{http_code}' "http://localhost:${PORT:-3210}$1")
CODE=$(printf '%s' "$OUT" | tail -1)
BODY=$(printf '%s' "$OUT" | sed '$d')
case "$BODY" in
  "{"*|"["*) printf '%s' "$BODY" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const e=process.argv[1];console.log(e?eval(e):JSON.stringify(j,null,1).slice(0,4000))})' "$2" ;;
  *) echo "HTTP $CODE (non-JSON, ${#BODY} bytes)" ;;
esac
