#!/usr/bin/env sh
# vc-10: open /ws/events subscriber, observe backfill + 1 live + 0 post-unsubscribe.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s3' EXIT
WSURL=$(printf '%s' "$BASE" | sed 's#^http#ws#')/ws/events
export PROBE_URL=$WSURL PROBE_TOKEN=$TOKEN PROBE_RS=$RUN_START
node -e "
import('ws').then(({default:WS})=>{
  const ws=new WS(process.env.PROBE_URL,{headers:{Authorization:'Bearer '+process.env.PROBE_TOKEN}});
  let liveSent=false,unsubSent=false,postUnsubCount=0;
  ws.on('open',()=>ws.send(JSON.stringify({type:'subscribe',sources:['tasks'],backfill_seconds:60})));
  ws.on('message',(d)=>{
    const f=JSON.parse(String(d));
    const phase=unsubSent?'post-unsub':(f.phase||'live');
    if(phase==='post-unsub')postUnsubCount++;
    console.log('phase='+phase+' type='+(f.type||'frame')+' id='+(f.event?.id||f.id||'-'));
    if(!liveSent&&phase==='backfill'){setTimeout(()=>{import('node:child_process').then(({spawnSync})=>spawnSync('scripts/trial/s0-trigger-todowrite.sh',[],{stdio:'inherit'}));liveSent=true;},800);}
    if(liveSent&&phase==='live'&&!unsubSent){setTimeout(()=>{ws.send(JSON.stringify({type:'unsubscribe'}));unsubSent=true;setTimeout(()=>{console.log('post_unsub_lines='+postUnsubCount);ws.close();process.exit(0);},2000);},200);}
  });
  ws.on('error',(e)=>{console.error('ws_err:',e.message);process.exit(2);});
  setTimeout(()=>{console.error('probe_timeout');process.exit(3);},20000);
});
"
