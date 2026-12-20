import {initializeApp} from "https://www.gstatic.com/firebasejs/12.3.0/firebase-app.js";
import {getDatabase,ref,set,onValue,update,remove,onDisconnect,get,runTransaction} from "https://www.gstatic.com/firebasejs/12.3.0/firebase-database.js";
import {getAuth,signInAnonymously,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/12.3.0/firebase-auth.js";

const firebaseConfig={
 apiKey:"AIzaSyBreTSe1m0-xlbF4aupnU5isRZCihR25IE",
 authDomain:"formwheel.firebaseapp.com",
 databaseURL:"https://formwheel-default-rtdb.firebaseio.com",
 projectId:"formwheel",
 storageBucket:"formwheel.firebasestorage.app",
 messagingSenderId:"431583088241",
 appId:"1:431583088241:web:74e0e34ea1e3e1170c55d0",
 measurementId:"G-T372YXDF8D"
};
const app=initializeApp(firebaseConfig),db=getDatabase(app),auth=getAuth(app);
let uid=null,room="",mode="solo",host=false,playerName="",round=0,score=0,totalRounds=12;
const buttonAwards=[["first","🎮 첫 완주"],["bronze","🥉 800점"],["silver","🥈 1300점"],["gold","🥇 1800점"]];
function setButtonRounds(n){totalRounds=[8,12,20].includes(n)?n:12;document.querySelectorAll("[data-button-rounds]").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.buttonRounds)===totalRounds)));}
window.setButtonRounds=setButtonRounds;
function buttonAwardUpdate(){let owned={};try{owned=JSON.parse(localStorage.getItem("fw_button_awards_v1")||"{}")}catch{};owned.first=true;if(score>=800)owned.bronze=true;if(score>=1300)owned.silver=true;if(score>=1800)owned.gold=true;try{localStorage.setItem("fw_button_awards_v1",JSON.stringify(owned))}catch{};const el=document.getElementById("buttonAwards");if(el)el.textContent=buttonAwards.map(([id,label])=>owned[id]?label+" ✅":label+" 🔒").join(" · ");}
let timerId=null,roundStart=0,answered=false,current=null,roomUnsub=null,gameUnsub=null,lastRoundData=null;
const root="buttonRooms";

const $=id=>document.getElementById(id);
function show(id){document.querySelectorAll(".view").forEach(x=>x.classList.remove("active"));$(id).classList.add("active")}
function toast(t){$("toast").textContent=t;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),1800)}
function setStatus(t,ok=false){$("setupStatus").textContent=t;$("setupStatus").className="status "+(ok?"ok":"")}
function cleanName(){return String($("nickname").value||"Player").trim().replace(/\s+/g," ").slice(0,12)||"Player"}
function randomCode(){return String(1000+crypto.getRandomValues(new Uint32Array(1))[0]%9000)}
function roomRef(){return ref(db,`${root}/${room}`)}
function nowSec(){return (performance.now()-roundStart)/1000}
function rand(a,b){return Math.floor(Math.random()*(b-a+1))+a}
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}

signInAnonymously(auth).catch(e=>setStatus("Firebase 인증 실패: "+e.message));
onAuthStateChanged(auth,u=>{
 uid=u?.uid||null;
 if(uid) setStatus("Firebase 연결 성공 · 익명 인증 완료",true);
 else setStatus("Firebase 인증 실패");
 checkUrlRoom();
});

window.show=show;
window.openSetup=(m)=>{mode=m;$("setupTitle").textContent=m==="solo"?"🎮 솔로 설정":"👥 같이 하기";$("multiSetup").classList.toggle("hidden",m!=="multi");$("soloSetup").classList.toggle("hidden",m!=="solo");show("setup")};

async function checkUrlRoom(){
 const p=new URLSearchParams(location.search),r=p.get("room")||p.get("");
 if(r&&/^\d{4}$/.test(r)){mode="multi";$("roomInput").value=r;openSetup("multi");$("setupStatus").textContent="공유받은 방 코드가 입력되었습니다."}
}
window.startSolo=()=>{playerName=cleanName();if(!playerName)return;mode="solo";round=0;score=0;soloSeen.clear();soloStats={correct:0,total:0,missed:{}};show("game");startRoundLocal()};
window.createRoom=async()=>{
 if(!uid){setStatus("Firebase 인증 중입니다. 잠시 후 다시 눌러주세요.");return}
 playerName=cleanName();if(!playerName){setStatus("닉네임을 입력해주세요.");return}
 host=true;round=0;
 let created=false;
 for(let attempt=0;attempt<8&&!created;attempt++){
  room=randomCode();
  try{
   const result=await runTransaction(roomRef(),existing=>{
    if(existing!==null)return;
    return {status:"lobby",host:uid,createdAt:Date.now(),players:{[uid]:{name:playerName,score:0,joinedAt:Date.now()}}};
   },{applyLocally:false});
   created=result.committed;
  }catch(e){if(/permission.denied/i.test(e.code||e.message)&&attempt<7)continue;setStatus("방 생성 실패: "+e.message);return;}
 }
 if(!created){setStatus("사용 가능한 방 코드를 찾지 못했습니다. 다시 시도해주세요.");return;}
 watchLobby();history.replaceState({}, "", location.pathname+"?room="+room);show("lobby");
};
window.joinRoom=async()=>{
 if(!uid){setStatus("Firebase 인증 중입니다. 잠시 후 다시 눌러주세요.");return}
 playerName=cleanName();let r=($("roomInput").value||"").trim();
 if(!/^\d{4}$/.test(r)){setStatus("4자리 방 코드를 입력해주세요.");return}
 try{await set(ref(db,`${root}/${r}/players/${uid}`),{name:playerName,score:0,joinedAt:Date.now()})}
 catch(e){setStatus("참가 가능한 대기방인지 확인하세요. "+e.message);return}
 room=r;host=false;round=0;
 watchLobby();history.replaceState({}, "", location.pathname+"?room="+room);show("lobby");
};
function watchLobby(){
 if(roomUnsub)roomUnsub();
 roomUnsub=onValue(roomRef(),snap=>{
  const d=snap.val();if(!d)return;
  $("roomCode").textContent=room;
  $("shareUrl").textContent=location.origin+location.pathname+"?room="+room;
  const ps=Object.entries(d.players||{});
  $("lobbyPlayers").innerHTML=ps.map(([id,p])=>`<div class="player">${id===d.host?"👑 ":""}${escapeHtml(p.name||"Player")}</div>`).join("");
  $("hostStart").classList.toggle("hidden",d.host!==uid);
  if(d.status==="playing"&&Number(d.round)>round){
   show("game");if(round===0)score=0;round=Number(d.round)-1;startRoundLocal();
  }
  if(d.status==="playing"&&host&&answered)nextMulti();
  if(d.status==="result")finishMulti(d.results||{});
 });
 onDisconnect(ref(db,`${root}/${room}/players/${uid}`)).remove();
}
window.hostStartGame=async()=>{await update(roomRef(),{status:"playing",round:1,startedAt:Date.now()});};
window.leaveRoom=async()=>{roomUnsub?.();gameUnsub?.();clearInterval(timerId);if(room&&uid)await remove(ref(db,`${root}/${room}/players/${uid}`));room="";show("home");history.replaceState({}, "", location.pathname)};
window.copyRoomLink=async()=>{await navigator.clipboard.writeText(location.origin+location.pathname+"?room="+room);toast("방 주소를 복사했어요!")};

function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}

const rules=[
 {id:"late",text:"타이머가 정확히 2.50초를 지난 뒤에만 버튼을 누르세요.",kind:"press",min:2.50,max:5},
 {id:"micro",text:"3.70초와 4.10초 사이의 단 0.40초 동안만 버튼을 누르세요.",kind:"press",min:3.70,max:4.10},
 {id:"micro2",text:"4.45초와 4.80초 사이의 단 0.35초 동안만 버튼을 누르세요.",kind:"press",min:4.45,max:4.80},
 {id:"last",text:"마지막 0.20초 안에서만 버튼을 누르세요.",kind:"press",min:4.80,max:5},
 {id:"wait",text:"처음 3초 동안은 누르지 말고, 3초가 지난 뒤 누르세요.",kind:"press",min:3,max:5},
 {id:"exact",text:"가능한 한 정확하게 3.33초에 버튼을 누르세요.",kind:"press",min:3.23,max:3.43},
 {id:"dont",text:"이번 라운드에서는 버튼을 절대로 누르지 마세요.",kind:"dont"},
 {id:"dontLate",text:"마지막 1초에 버튼이 보여도 누르지 마세요. 끝까지 기다리세요.",kind:"dont"},
 {id:"dontMiddle",text:"이번 라운드에서는 누르지 말고 끝까지 기다리세요.",kind:"dont"},
 {id:"memoryPosition",text:"버튼이 잠시 이동했다가 원래 위치로 돌아오면 누르세요.",kind:"memoryPosition"},
 {id:"twoStep",text:"버튼이 처음 나타난 위치에서는 누르지 말고, 두 번째 위치에서만 누르세요.",kind:"twoStep",min:3,max:5},
 {id:"disappear",text:"버튼이 깜빡여도 바로 누르지 마세요. 마지막에 다시 나타났을 때 누르세요.",kind:"disappear",min:4,max:5},
 {id:"moving",text:"움직이는 버튼이 멈춘 뒤 정확히 0.50초 안에 누르세요.",kind:"moving",min:3.8,max:4.3},
 {id:"sequence",text:"버튼이 두 번 나타납니다. 첫 번째는 무시하고 두 번째만 누르세요.",kind:"sequence"},
 {id:"count",text:"버튼이 두 번째 위치로 이동한 뒤에 누르세요.",kind:"count"},
 {id:"center",text:"버튼이 중앙 근처에 있을 때 누르세요. 위치가 다르면 기다리세요.",kind:"center"},
 {id:"edge",text:"버튼이 영역 가장자리 근처에 있을 때 누르세요. 아니라면 기다리세요.",kind:"edge"},
 {id:"delay",text:"버튼이 나타난 후 최소 2초가 지나야 누를 수 있습니다.",kind:"delay",min:2,max:5},
 {id:"randomWait",text:"버튼이 나타난 순간을 무시하고, 타이머가 4초를 넘긴 뒤 누르세요.",kind:"press",min:4,max:5},
 {id:"notHalf",text:"절반이 되자마자 누르지 마세요. 절반을 지난 뒤 1초 이상 기다리세요.",kind:"press",min:3.5,max:5},
 {id:"nearEnd",text:"5초가 끝나기 직전, 가능한 한 늦게 버튼을 누르세요.",kind:"press",min:4.90,max:5}
];

const soloExtraRules=[{"id":"frTiming0","text":"0.60초부터 1.25초 사이에 버튼을 누르세요.","kind":"press","min":0.6,"max":1.25},{"id":"frTiming1","text":"0.79초부터 1.44초 사이에 버튼을 누르세요.","kind":"press","min":0.79,"max":1.44},{"id":"frTiming2","text":"0.98초부터 1.63초 사이에 버튼을 누르세요.","kind":"press","min":0.98,"max":1.63},{"id":"frTiming3","text":"1.17초부터 1.82초 사이에 버튼을 누르세요.","kind":"press","min":1.17,"max":1.82},{"id":"frTiming4","text":"1.36초부터 2.01초 사이에 버튼을 누르세요.","kind":"press","min":1.36,"max":2.01},{"id":"frTiming5","text":"1.55초부터 2.20초 사이에 버튼을 누르세요.","kind":"press","min":1.55,"max":2.2},{"id":"frTiming6","text":"1.74초부터 2.39초 사이에 버튼을 누르세요.","kind":"press","min":1.74,"max":2.39},{"id":"frTiming7","text":"1.93초부터 2.58초 사이에 버튼을 누르세요.","kind":"press","min":1.93,"max":2.58},{"id":"frTiming8","text":"2.12초부터 2.77초 사이에 버튼을 누르세요.","kind":"press","min":2.12,"max":2.77},{"id":"frTiming9","text":"2.31초부터 2.96초 사이에 버튼을 누르세요.","kind":"press","min":2.31,"max":2.96},{"id":"frTiming10","text":"2.50초부터 3.15초 사이에 버튼을 누르세요.","kind":"press","min":2.5,"max":3.15},{"id":"frTiming11","text":"2.69초부터 3.34초 사이에 버튼을 누르세요.","kind":"press","min":2.69,"max":3.34},{"id":"frTiming12","text":"2.88초부터 3.53초 사이에 버튼을 누르세요.","kind":"press","min":2.88,"max":3.53},{"id":"frTiming13","text":"3.07초부터 3.72초 사이에 버튼을 누르세요.","kind":"press","min":3.07,"max":3.72},{"id":"frTiming14","text":"3.26초부터 3.91초 사이에 버튼을 누르세요.","kind":"press","min":3.26,"max":3.91},{"id":"frTiming15","text":"3.45초부터 4.10초 사이에 버튼을 누르세요.","kind":"press","min":3.45,"max":4.1},{"id":"frTiming16","text":"3.64초부터 4.29초 사이에 버튼을 누르세요.","kind":"press","min":3.64,"max":4.29},{"id":"frTiming17","text":"3.83초부터 4.48초 사이에 버튼을 누르세요.","kind":"press","min":3.83,"max":4.48},{"id":"frTiming18","text":"4.02초부터 4.67초 사이에 버튼을 누르세요.","kind":"press","min":4.02,"max":4.67}];let soloSeen=new Set(),soloStats={correct:0,total:0,missed:{}};
function makeRound(){
 let pool=shuffle(mode==="solo"?[...rules,...soloExtraRules]:[...rules]);
 if(mode==="solo"){if(soloSeen.size>=pool.length)soloSeen.clear();pool=pool.filter(x=>!soloSeen.has(x.id));}
 let r=pool.find(x=>!lastRoundData||x.id!==lastRoundData.id)||pool[0];
 if(mode==="solo")soloSeen.add(r.id);
 return {...r,buttonText:r.kind==="dont"||r.id==="dontLate"||r.id==="dontMiddle"?"DON'T PRESS":"PRESS",
         spawnX:rand(5,70),spawnY:rand(5,70),secondX:rand(5,70),secondY:rand(5,70)};
}
function startRoundLocal(){
 clearInterval(timerId);
 round++;
 if(round>totalRounds){finishSolo();return}
 answered=false;current=makeRound();roundStart=performance.now();
 $("roundLabel").textContent=`ROUND ${round} / ${totalRounds}`;
 $("scoreLabel").textContent=`점수 ${score}`;
 $("modeBadge").textContent=mode==="solo"?"SOLO":"MULTI";
 $("feedback").textContent="";$("feedback").className="feedback";
 $("buttonZone").innerHTML=`<button class="chaos-button red" id="chaosBtn">${current.buttonText}</button>`;
 $("extraInfo").textContent="";
 positionButton();
 $("ruleText").textContent=current.text;
 $("gameHint").textContent=mode==="multi"?"모두 같은 라운드":"정확한 순간을 노리세요";
 $("chaosBtn").onclick=()=>answer(true);
 $("chaosBtn").disabled=mode==="multi";
 if(mode==="multi") syncMultiRound();
 else timerId=setInterval(tick,50);
}
function positionButton(useSecond=false){
 const b=$("chaosBtn"),z=$("buttonZone");
 if(!b||!z)return;
 const maxX=Math.max(5,z.clientWidth-155),maxY=Math.max(5,z.clientHeight-95);
 if(current?.spawnX!=null){
   const px=useSecond?current.secondX:current.spawnX;
   const py=useSecond?current.secondY:current.spawnY;
   b.style.left=Math.min(maxX,Math.max(5,px/100*z.clientWidth))+"px";
   b.style.top=Math.min(maxY,Math.max(5,py/100*z.clientHeight))+"px";
 }else{
   b.style.left=rand(5,maxX)+"px"; b.style.top=rand(5,maxY)+"px";
 }
}
function tick(){
 let elapsed=nowSec(),remain=Math.max(0,5-elapsed);
 $("timer").textContent=remain.toFixed(1);
 $("timer").className="timer "+(remain<=1?"danger":remain<=2.5?"warn":"");
 if(current?.kind==="moving" && elapsed<3.8){
   const phase=Math.floor(elapsed*2);
   if(phase!==Math.floor(Math.max(0,elapsed-.05)*2)){
     current.spawnX=rand(5,70);current.spawnY=rand(5,70);positionButton();
   }
 }
 if(current?.kind==="memoryPosition"){
   if(elapsed>=1.5&&!current._memoryMoved){
     current._memoryMoved=true;positionButton(true);
   }
   if(elapsed>=3&&!current._secondMoved){
     current._secondMoved=true;positionButton(false);
   }
 }
 if(current?.kind==="twoStep"&&elapsed>=3.0&&!current._secondMoved){
   current._secondMoved=true;positionButton(true);
 }
 if(current?.kind==="sequence"&&elapsed>=2.5&&!current._secondMoved){
   current._secondMoved=true;positionButton(true);
 }
 if(current?.kind==="count"&&elapsed>=3.2&&!current._secondMoved){
   current._secondMoved=true;positionButton(true);
 }
 if(current?.kind==="disappear"&&elapsed>=2.8&&!current._secondMoved){
   current._secondMoved=true;
   const b=$("chaosBtn"); if(b){b.classList.add("hidden");setTimeout(()=>{b.classList.remove("hidden");positionButton(true)},500)}
 }
 if(remain<=0){clearInterval(timerId);if(!answered)answer(false,true)}
}
async function answer(pressed,timedOut=false){
 if(answered)return;answered=true;clearInterval(timerId);
 let t=Math.min(5,nowSec()),correct=false,points=0;
 const k=current.kind;
 if(k==="dont") correct=!pressed;
 else if(k==="delay"||k==="press"||k==="moving") correct=pressed&&t>=current.min&&t<=current.max;
 else if(k==="dontLate") correct=!pressed;
 else if(k==="dontMiddle") correct=!pressed || t<2 || t>4;
 else if(k==="twoStep"||k==="sequence"||k==="count") correct=pressed&&current._secondMoved===true;
 else if(k==="disappear") correct=pressed&&current._secondMoved===true&&t>=4;
 else if(k==="memoryPosition") correct=pressed&&current._secondMoved===true;
 else if(k==="center"){
   const b=$("chaosBtn"),z=$("buttonZone");
   const bx=parseFloat(b?.style.left||0)+65,by=parseFloat(b?.style.top||0)+38;
   correct=pressed&&Math.abs(bx-z.clientWidth/2)<100&&Math.abs(by-z.clientHeight/2)<80;
 }
 else if(k==="edge"){
   const b=$("chaosBtn"),z=$("buttonZone");
   const bx=parseFloat(b?.style.left||0),by=parseFloat(b?.style.top||0);
   correct=pressed&&(bx<90||by<70||bx>z.clientWidth-245||by>z.clientHeight-165);
 }
 if(mode==="solo"){soloStats.total++;if(correct)soloStats.correct++;else soloStats.missed[k]=(soloStats.missed[k]||0)+1;}
 if(correct){
   points=100+Math.max(0,Math.round((5-Math.abs(4.5-t))*20));
   score+=points;
   $("feedback").textContent=`✅ 성공! +${points}점`;
   $("feedback").className="feedback good";
 }else{
   $("feedback").textContent=timedOut?"⏰ 시간 초과!":"❌ 실패!";
   $("feedback").className="feedback bad";
   score=Math.max(0,score-50);
 }
 $("scoreLabel").textContent=`점수 ${score}`;
 if(mode==="multi"){await submitMultiAnswer(pressed,t,correct,points);setTimeout(()=>nextMulti(),1100)}
 else setTimeout(()=>{lastRoundData={...current,pressed};startRoundLocal()},1100);
}
async function syncMultiRound(){
 let appliedRound = null;
 if(gameUnsub)gameUnsub();
 gameUnsub=onValue(ref(db,`${root}/${room}/roundData`),snap=>{
  const d=snap.val();if(!d||d.round!==round||appliedRound===d.round)return;
  appliedRound=d.round;
  const base=rules.find(x=>x.id===d.rule);if(!base)return;
  current={...base,buttonText:base.kind==="dont"||base.id==="dontLate"||base.id==="dontMiddle"?"DON'T PRESS":"PRESS",spawnX:d.spawnX,spawnY:d.spawnY,secondX:d.secondX,secondY:d.secondY};
  $("ruleText").textContent=current.text;
  $("extraInfo").textContent="";

  if(!answered){
   roundStart=performance.now();
   clearInterval(timerId);timerId=setInterval(tick,50);
   const btn=$("chaosBtn");
   if(btn){btn.disabled=false;btn.textContent=current.buttonText||"PRESS";btn.classList.remove("hidden");positionButton();}
  }
 });
 if(host){
  await update(ref(db,`${root}/${room}/roundData`),{
   round,rule:current.id,text:current.text,startedAt:Date.now(),
   spawnX:current.spawnX,spawnY:current.spawnY,secondX:current.secondX,secondY:current.secondY
  });
 }
}
async function submitMultiAnswer(pressed,t,correct=false,points=0){
 if(!room||!uid)return;
 await update(ref(db,`${root}/${room}/answers/${round}/${uid}`),{name:playerName,pressed,time:t,correct,points,at:Date.now()});
}
function calculateResults(players, answers){
 const out={};
 Object.entries(players||{}).forEach(([id,p])=>out[id]={name:p.name,score:0});
 Object.entries(answers||{}).sort(([a],[b])=>Number(a)-Number(b)).forEach(([,rd])=>{
  Object.entries(rd||{}).forEach(([id,a])=>{if(out[id])out[id].score=Math.max(0,out[id].score+(a.correct?Number(a.points)||0:-50));});
 });
 return out;
}
async function nextMulti(){
 if(!host||!room)return;
 const expectedRound=round;
 try{const target=roomRef(),d=(await get(target)).val();
  if(!d||d.status!=="playing"||Number(d.round)!==expectedRound)return;
  const ids=Object.keys(d.players||{}),answers=d.answers?.[expectedRound]||{};
  if(!ids.length||!ids.every(id=>answers[id]))return;
  if(roomRef().toString()!==target.toString())return;
  await update(target,expectedRound>=totalRounds?{status:"result",results:calculateResults(d.players,d.answers)}:{round:expectedRound+1,roundData:null});}catch(e){toast("라운드 진행 실패: "+e.message);}
}
async function getResults(){
 const d=(await get(roomRef())).val()||{};
 return calculateResults(d.players,d.answers);
}
async function finishSolo(){
 buttonAwardUpdate();
 let oldBest=0;try{oldBest=Number(localStorage.getItem("formwheel_button_solo_best")||0)}catch{}
 const newBest=score>oldBest;
 if(newBest)try{localStorage.setItem("formwheel_button_solo_best",String(score))}catch{}
 show("result");$("resultSummary").textContent=`총 ${totalRounds}라운드 · 최종 ${score}점 · 최고 ${Math.max(score,oldBest)}점${newBest?" 🏆 신기록!":""}`;
 $("resultList").innerHTML=`<div class="result-row"><b>🏆</b><b>${escapeHtml(playerName)}</b><strong>${score}점</strong></div>`;
 const report=document.createElement('p');report.textContent='정확도 '+Math.round(100*soloStats.correct/Math.max(1,soloStats.total))+'% · '+soloStats.correct+'/'+soloStats.total+' 성공 · 솔로 규칙 '+(rules.length+soloExtraRules.length)+'종';$("resultList").append(report);const categories={press:'타이밍',dont:'누르지 않기',delay:'대기',moving:'이동',center:'중앙',edge:'가장자리',memoryPosition:'기억',twoStep:'두 번째 위치',sequence:'순서',count:'횟수',disappear:'재등장'};if(Object.keys(soloStats.missed).length){const misses=document.createElement('p');misses.textContent='연습 추천: '+Object.entries(soloStats.missed).sort((a,b)=>b[1]-a[1]).map(([k,v])=>(categories[k]||k)+' '+v+'회').join(' · ');$("resultList").append(misses);}
}
function finishMulti(results){
 clearInterval(timerId);show("result");let arr=Object.values(results||{}).sort((a,b)=>(b.score||0)-(a.score||0));
 $("resultSummary").textContent=`${arr.length}명 · ${totalRounds}라운드`;
 $("resultList").innerHTML=arr.map((p,i)=>`<div class="result-row"><b>${i+1}</b><b>${escapeHtml(p.name||"Player")}</b><strong>${p.score||0}점</strong></div>`).join("");
}
window.restartSame=()=>{location.href=location.pathname+(mode==="multi"&&room?`?room=${room}`:"")};

window.addEventListener("beforeunload",()=>{if(room&&uid)remove(ref(db,`${root}/${room}/players/${uid}`))});
