const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000,DATA=process.env.DATA_DIR||path.join(__dirname,'data'),MAXMB=+process.env.MAX_UPLOAD_MB||50;
fs.mkdirSync(path.join(DATA,'media'),{recursive:true});
const rooms={},clients=new Map();let S=null;
const norm=s=>String(s==null?'':s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const Q=()=>S.pack.rounds[S.q.ri].questions[S.q.qi];
const pids=()=>S.order.filter(x=>S.players[x]);
const ansText=q=>q.atype==='choice'?(q.options||[])[q.correct]:q.atype==='bool'?(String(q.answer)==='true'?'Правильно':'Неправильно'):String(q.answer||'').split('|')[0];

function save(){broadcast(S)}
const cleanAv=v=>typeof v==='string'&&v.length<30000&&/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(v)?v:'';
function openBuzz(){S.phase='buzz';S.deadline=Date.now()+S.buzz*1000;S.answerer=null}
function reveal(w){S.phase='reveal';S.winner=w;S.deadline=Date.now()+4500}
function check(v){const q=Q();if(q.atype==='text')return String(q.answer||'').split('|').some(x=>norm(x)&&norm(x)===norm(v));if(q.atype==='choice')return String(v)===String(q.correct);return String(v)===String(q.answer)}
function grade(ok,timeout){const q=Q(),w=S.answerer,P=S.players,m=q.bonus==='mult'?(+q.mult||2):1,pts=q.price*m;
  if(ok){P[w].score+=pts;S.res={ok:true,who:w,pts};reveal(w);return}
  if(q.bonus!=='safe')P[w].score-=pts;S.failed.push(w);S.note=P[w].name+(timeout?': час вийшов':': неправильно');
  const left=pids().filter(x=>!S.failed.includes(x));
  if(q.bonus==='pass'||!left.length){S.res={ok:false,who:w,pts:q.bonus==='safe'?0:-pts};reveal(null)}else{S.answerer=null;S.given=null;openBuzz()}}
function finish(){S.used[S.q.ri+'.'+S.q.qi]=true;const win=S.winner;
  while(S.ri<S.pack.rounds.length&&S.pack.rounds[S.ri].questions.every((_,i)=>S.used[S.ri+'.'+i]))S.ri++;
  S.deadline=null;if(S.ri>=S.pack.rounds.length){S.phase='end';return}
  const o=pids();S.turn=win||o[(o.indexOf(S.turn)+1)%o.length];S.phase='board'}
function act(a){if(!S)return;const P=S.players,ph=S.phase;
  if(a.t==='join'){if(!P[a.uid]&&ph==='lobby')P[a.uid]={name:String(a.name).slice(0,20),score:0,av:cleanAv(a.av)}}
  else if(a.t==='pick'&&ph==='board'&&a.uid===S.turn&&a.ri===S.ri&&!S.used[a.ri+'.'+a.qi]){S.q={ri:a.ri,qi:a.qi};S.failed=[];S.answerer=null;S.given=null;S.res=null;S.note='';if(Q().bonus==='pass')S.phase='passto';else openBuzz()}
  else if(a.t==='to'&&ph==='passto'&&a.uid===S.turn&&P[a.to]&&a.to!==a.uid&&a.to!==S.judge){S.answerer=a.to;S.phase='answer';S.deadline=Date.now()+S.ans*1000}
  else if(a.t==='buzz'&&ph==='buzz'&&P[a.uid]&&a.uid!==S.judge&&!S.failed.includes(a.uid)){S.answerer=a.uid;S.phase='answer';S.deadline=Date.now()+S.ans*1000}
  else if(a.t==='ans'&&ph==='answer'&&a.uid===S.answerer){if(S.auto||Q().atype!=='text')grade(check(a.v));else{S.given=String(a.v).slice(0,200);S.phase='judge';S.deadline=null}}
  else if(a.t==='judge'&&ph==='judge'&&a.uid===S.judge)grade(!!a.ok);
  else return;
  save()}

function view(r,u){const v={...r,now:Date.now()};
  v.pack={name:r.pack.name,rounds:r.pack.rounds.map((rd,ri)=>({name:rd.name,questions:rd.questions.map((q,qi)=>{
    const o={price:q.price,qtype:q.qtype,media:q.media,text:q.text,atype:q.atype,bonus:q.bonus,mult:q.mult,options:q.options,theme:q.theme};
    if(r.q&&r.q.ri===ri&&r.q.qi===qi&&(u===r.judge||r.phase==='reveal'||r.phase==='end'))o.ans=ansText(q);return o})}))};
  if(r.phase!=='judge'&&r.phase!=='reveal')delete v.given;return v}
function broadcast(r){for(const [ws,c] of clients)if(c.code===r.code&&ws.readyState===1)ws.send(JSON.stringify({s:view(r,c.uid)}))}
function validPack(p){return p&&Array.isArray(p.rounds)&&p.rounds.length&&p.rounds.every(r=>Array.isArray(r.questions))&&JSON.stringify(p).length<2e6}
function startGame(){S.order=Object.keys(S.players).filter(x=>x!==S.judge);S.turn=S.order[0];S.ri=0;
  while(S.ri<S.pack.rounds.length&&!S.pack.rounds[S.ri].questions.length)S.ri++;S.phase=S.ri>=S.pack.rounds.length?'end':'board';broadcast(S)}
const wss=new WebSocketServer({noServer:true});
wss.on('connection',ws=>ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch(e){return}
  const nm=String(m.name||'Гравець').slice(0,20);
  if(m.t==='create'){if(!validPack(m.pack))return ws.send(JSON.stringify({err:'Невірний пак'}));
    let code;do code=Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join('');while(rooms[code]);
    S=rooms[code]={code,phase:'lobby',pack:m.pack,players:{[m.uid]:{name:nm,score:0,av:cleanAv(m.av)}},order:[],auto:true,judge:null,buzz:10,ans:20,used:{},ri:0,failed:[],host:m.uid,created:Date.now()};
    clients.set(ws,{uid:String(m.uid),code});return broadcast(S)}
  if(m.t==='join'){const r=rooms[String(m.code||'').toUpperCase()];if(!r)return ws.send(JSON.stringify({err:'Кімнату не знайдено'}));
    S=r;clients.set(ws,{uid:String(m.uid),code:r.code});return act({t:'join',uid:String(m.uid),name:nm,av:m.av})}
  const c=clients.get(ws);if(!c||!rooms[c.code])return;S=rooms[c.code];
  if(m.t==='avatar'&&S.players[c.uid]){S.players[c.uid].av=cleanAv(m.av);return broadcast(S)}
  if(m.t==='set'&&c.uid===S.host&&S.phase==='lobby'){
    if('auto' in m){S.auto=!!m.auto;if(S.auto)S.judge=null}
    if('judge' in m)S.judge=S.players[m.judge]?m.judge:null;
    if(m.buzz)S.buzz=Math.min(120,Math.max(3,+m.buzz));if(m.ans)S.ans=Math.min(300,Math.max(3,+m.ans));return broadcast(S)}
  if(m.t==='start'&&c.uid===S.host&&S.phase==='lobby')return startGame();
  if(['pick','to','buzz','ans','judge'].includes(m.t))act({...m,uid:c.uid,ts:Date.now()})}));
wss.on('close',()=>{});
setInterval(()=>{for(const k in rooms){S=rooms[k];if(Date.now()-S.created>12*3600e3){delete rooms[k];continue}
  if(S.deadline&&Date.now()>=S.deadline){const ph=S.phase;if(ph==='buzz')reveal(null);else if(ph==='answer')grade(false,true);else if(ph==='reveal')finish();save()}}
  for(const [ws] of clients)if(ws.readyState>1)clients.delete(ws)},400);
const T={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav','.m4a':'audio/mp4','.mp4':'video/mp4','.webm':'video/webm'};
function serve(req,res,file,type){fs.stat(file,(e,st)=>{if(e){res.writeHead(404);return res.end()}
  const r=/bytes=(\d*)-(\d*)/.exec(req.headers.range||'');let s=0,en=st.size-1,code=200;if(r){s=r[1]?+r[1]:0;en=r[2]?Math.min(+r[2],en):en;code=206}
  res.writeHead(code,{'Content-Type':type,'Accept-Ranges':'bytes','Content-Length':en-s+1,'X-Content-Type-Options':'nosniff',...(code===206?{'Content-Range':`bytes ${s}-${en}/${st.size}`}:{})});
  fs.createReadStream(file,{start:s,end:en}).pipe(res)})}
const srv=http.createServer((req,res)=>{const u=new URL(req.url,'http://x');
  if(u.pathname==='/rooms'){const l=Object.values(rooms).filter(r=>r.phase!=='end').map(r=>({code:r.code,pack:r.pack.name||'Без назви',host:(r.players[r.host]||{}).name,n:Object.keys(r.players).length,phase:r.phase,q:r.pack.rounds.reduce((a,x)=>a+x.questions.length,0)}));
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify(l))}
  if(req.method==='POST'&&u.pathname==='/upload'){const ext=path.extname(u.searchParams.get('name')||'').toLowerCase();
    if(!T[ext]){res.writeHead(400);return res.end()}
    const ch=[];let n=0,bad=false;req.on('data',d=>{n+=d.length;if(n>MAXMB*1048576){bad=true;res.writeHead(413);res.end();req.destroy()}else ch.push(d)});
    req.on('end',()=>{if(bad)return;const id=crypto.randomBytes(8).toString('hex')+ext;fs.writeFile(path.join(DATA,'media',id),Buffer.concat(ch),e=>{res.writeHead(e?500:200,{'Content-Type':'application/json'});res.end(JSON.stringify({url:'/media/'+id}))})});return}
  if(u.pathname.startsWith('/media/')){const f=path.basename(u.pathname);return serve(req,res,path.join(DATA,'media',f),T[path.extname(f)]||'application/octet-stream')}
  serve(req,res,path.join(__dirname,'public','index.html'),'text/html; charset=utf-8')});
srv.on('upgrade',(req,sock,head)=>wss.handleUpgrade(req,sock,head,ws=>wss.emit('connection',ws,req)));
srv.listen(PORT,()=>console.log('Quiz on :'+PORT));
