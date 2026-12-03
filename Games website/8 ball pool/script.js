(() => {
  'use strict';
  const canvas = document.getElementById('table');
  const ctx = canvas.getContext('2d');
  const W = 1000, H = 600, bounds = { left: 100, right: 900, top: 100, bottom: 500 };
  const pockets = [{x:100,y:100},{x:500,y:96},{x:900,y:100},{x:100,y:500},{x:500,y:504},{x:900,y:500}];
  const ballRadius = 12.2;
  let balls = [], current = 0, groups = [null,null], mode = 'cpu', phase = 'intro', cueAim = {x:1,y:0};
  let shotPower = 0, charging = false, chargeStart = 0, lastFrame = 0, toastTimer, shot = null, aiTimer = null, isBreak = true;
  let cloth = '#126b4d', rail = '#583b2b', cueBallColor = '#f4f1df', audioContext = null, volume = 0.65, soundOn = true;
  let vibrationOn = true, lastVibration = 0;
  let pointer = {x:0,y:0,down:false,dragging:false};
  let turnDeadline = 0, gameSpeed = 'medium', shopState = {owned:[], cue:'classic', table:'custom', credits:3500};
  let cheatPowerValue = 5000;
  const shopItems = [
    {id:'gold', name:'Golden cue', type:'cue'},
    {id:'midnight', name:'Midnight cue', type:'cue'},
    {id:'blue', name:'Blue felt', type:'table', cloth:'#1f5c83', rail:'#3b3030'},
    {id:'burgundy', name:'Burgundy felt', type:'table', cloth:'#793b49', rail:'#4b3028'},
    {id:'chat', name:'Club chat pack', type:'chat'},
    {id:'cheats', name:'Cheat pack', type:'cheat', price:3500},
    ...[
      ['ruby','Ruby','#d94751'], ['sapphire','Sapphire','#4d8fe8'],
      ['emerald','Emerald','#43b77a'], ['amethyst','Amethyst','#a574d4'],
      ['pearl','Pearl','#efe9d6'], ['onyx','Onyx','#59616b'],
      ['copper','Copper','#cf8654'], ['silver','Silver','#c3cbd0'],
      ['ivory','Ivory','#e5d5a7'], ['crimson','Crimson','#ae3341'],
      ['ocean','Ocean','#40a8b3'], ['forest','Forest','#4b8055'],
      ['sunset','Sunset','#ed9c57'], ['violet','Violet','#8c69ca'],
      ['rose','Rose','#d7809d'], ['ice','Ice','#a8dbe9'],
      ['bronze','Bronze','#a98152'], ['slate','Slate','#8494a2'],
      ['lime','Lime','#b7dc68'], ['amber','Amber','#e4b348']
    ].map(([id,name,color])=>({id:'cue-'+id,name:name+' cue',type:'cue',color}))
  ];
  const $ = id => document.getElementById(id);
  let miniState = {scratchActive:false,scratchValues:[],scratchRevealed:0};

  function renderFeedbackSettings() {
    $('volume').value = Math.round(volume * 100);
    $('volumeValue').textContent = Math.round(volume * 100) + '%';
    $('volume').disabled = !soundOn;
    $('soundToggle').textContent = soundOn && volume > 0 ? '🔊' : '🔇';
    $('soundToggle').setAttribute('aria-pressed', String(soundOn));
    $('soundToggle').setAttribute('aria-label', soundOn ? 'Mute sound' : 'Unmute sound');
    $('soundToggle').title = soundOn ? 'Mute sound' : 'Unmute sound';
    const supported = typeof navigator.vibrate === 'function';
    $('vibrationToggle').disabled = !supported;
    $('vibrationToggle').setAttribute('aria-pressed', String(supported && vibrationOn));
    $('vibrationToggle').setAttribute('aria-label', supported ? (vibrationOn ? 'Turn vibration off' : 'Turn vibration on') : 'Vibration unavailable on this device');
    $('vibrationToggle').title = supported ? (vibrationOn ? 'Turn vibration off' : 'Turn vibration on') : 'Vibration unavailable on this device';
  }
  function saveFeedbackSettings() {
    try { localStorage.setItem('breakline-feedback', JSON.stringify({volume, soundOn, vibrationOn})); } catch (_) {}
    renderFeedbackSettings();
  }
  function loadFeedbackSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem('breakline-feedback') || '{}');
      if (typeof saved.volume === 'number' && Number.isFinite(saved.volume)) volume = Math.max(0, Math.min(1, saved.volume));
      if (typeof saved.soundOn === 'boolean') soundOn = saved.soundOn;
      if (typeof saved.vibrationOn === 'boolean') vibrationOn = saved.vibrationOn;
    } catch (_) {}
    renderFeedbackSettings();
  }
  function vibrate(kind) {
    if (!vibrationOn || typeof navigator.vibrate !== 'function' || document.hidden) return;
    const now = performance.now();
    if (kind === 'hit' && now - lastVibration < 120) return;
    lastVibration = now;
    const pattern = kind === 'hit' ? 12 : kind === 'pocket' ? [20, 35, 25] : kind === 'win' ? [35, 50, 35, 50, 70] : [50, 40, 50];
    try { navigator.vibrate(pattern); } catch (_) {}
  }
  function loadLook() {
    try {
      const saved = JSON.parse(localStorage.getItem('breakline-look') || '{}');
      if (saved.cloth) cloth = saved.cloth;
      if (saved.rail) rail = saved.rail;
      if (saved.cueBallColor) cueBallColor = saved.cueBallColor;
    } catch (_) {}
    document.documentElement.style.setProperty('--cloth', cloth);
    document.documentElement.style.setProperty('--rail', rail);
    $('clothColor').value = cloth; $('railColor').value = rail; $('cueBallColor').value = cueBallColor;
  }
  function resetClock() { turnDeadline = performance.now() + 20000; $('turnClock').textContent = '20s'; }
  function updateClock(now) {
    if (phase !== 'playing' && phase !== 'placing' && phase !== 'ai') {
      $('turnClock').textContent = phase === 'intro' ? '20s' : '—'; return;
    }
    const left = Math.max(0, Math.ceil((turnDeadline - now) / 1000));
    $('turnClock').textContent = left + 's';
    if (!left) {
      clearTimeout(aiTimer); charging = false; pointer.down = false; setPower(0);
      foul('time expired'); updateScore();
    }
  }
  function saveShop() {
    try { localStorage.setItem('breakline-shop', JSON.stringify(shopState)); } catch (_) {}
    renderShop();
  }
  function loadCheatSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem('breakline-cheats') || '{}');
      $('cheatPowerEnabled').checked = saved.enabled === true;
      const power = Number(saved.power);
      cheatPowerValue = Number.isFinite(power) && power >= 0 && power <= 10000 ? Math.round(power) : 5000;
      $('cheatPower').value = cheatPowerValue;
    } catch (_) {}
  }
  function saveCheatSettings() {
    const input = $('cheatPower');
    if (input.value !== '' && input.validity.valid) cheatPowerValue = Number(input.value);
    try {
      localStorage.setItem('breakline-cheats', JSON.stringify({enabled:$('cheatPowerEnabled').checked, power:cheatPowerValue}));
    } catch (_) {}
  }
  function renderShop() {
    const container = $('shopItems'); container.replaceChildren();
    $('shopCredits').textContent = shopState.credits.toLocaleString();
    $('cheatToggle').hidden = !shopState.owned.includes('cheats');
    shopItems.forEach(item => {
      const row = document.createElement('div'); row.className = 'shop-item';
      const label = document.createElement('span'); label.textContent = item.name + (item.price ? ' · ' + item.price.toLocaleString() + ' CREDITS' : ' · FREE');
      const button = document.createElement('button'); button.type = 'button';
      const owned = shopState.owned.includes(item.id);
      button.textContent = !owned ? (item.price ? 'BUY' : 'UNLOCK') : item.type === 'chat' ? 'USE' : item.type === 'cheat' ? 'OWNED' : shopState[item.type] === item.id ? 'EQUIPPED' : 'EQUIP';
      button.disabled = (owned && (item.type === 'cheat' || (item.type !== 'chat' && shopState[item.type] === item.id))) || (!owned && (item.price || 0) > shopState.credits);
      button.addEventListener('click', () => {
        if (!shopState.owned.includes(item.id)) {
          if ((item.price || 0) > shopState.credits) return;
          shopState.credits -= item.price || 0;
          shopState.owned.push(item.id);
        }
        if (item.type === 'cheat') { $('shopFeedback').textContent = 'Cheat pack unlocked. Open Cheats from the top bar.'; }
        else if (item.type === 'chat') { $('shopFeedback').textContent = 'Club chat: Nice shot! (Local message only.)'; notify('NICE SHOT!'); }
        else {
          shopState[item.type] = item.id;
          if (item.type === 'table') { cloth = item.cloth; rail = item.rail; $('clothColor').value = cloth; $('railColor').value = rail; try { localStorage.setItem('breakline-look', JSON.stringify({cloth,rail,cueBallColor})); } catch (_) {} }
          $('shopFeedback').textContent = item.name + ' equipped.';
        }
        saveShop(); draw();
      });
      row.append(label, button); container.append(row);
    });
  }
  function loadMiniGames() {
    try {
      const saved = JSON.parse(localStorage.getItem('breakline-minigames') || 'null');
      if (saved && typeof saved === 'object' && Array.isArray(saved.scratchValues)) {
        miniState.scratchActive = !!saved.scratchActive;
        miniState.scratchValues = saved.scratchValues;
        miniState.scratchRevealed = saved.scratchRevealed || 0;
      }
    } catch (_) {}
    try {
      const savedShop = JSON.parse(localStorage.getItem('breakline-shop') || 'null');
      if (savedShop && Array.isArray(savedShop.owned)) shopState = {...shopState, ...savedShop};
      if (!Number.isFinite(shopState.credits) || shopState.credits < 0) shopState.credits = 3500;
      const savedSpeed = localStorage.getItem('breakline-speed');
      if (['medium','quick','fast'].includes(savedSpeed)) gameSpeed = savedSpeed;
    } catch (_) {}
    $('gameSpeed').value = gameSpeed;
    renderMiniGames(); renderShop();
  }
  function saveMiniGames() {
    try { localStorage.setItem('breakline-minigames',JSON.stringify(miniState)); } catch (_) {}
    renderMiniGames(); renderShop();
  }
  function renderMiniGames() {
    $('scratchButton').disabled=miniState.scratchActive;
    $('scratchButton').textContent=miniState.scratchActive?'REVEAL YOUR CARDS':'PLAY FREE';
    document.querySelectorAll('#scratchCards button').forEach((card,i)=>{
      const revealed=i<miniState.scratchRevealed && miniState.scratchValues[i] != null;
      card.textContent=revealed?miniState.scratchValues[i].toLocaleString():'?';
      card.classList.toggle('revealed',revealed);
      card.disabled=!miniState.scratchActive||i!==miniState.scratchRevealed;
    });
  }
  function switchMiniGame(name) {
    document.querySelectorAll('.mini-tab').forEach(tab=>{
      const selected=tab.dataset.mini===name;
      tab.classList.toggle('selected',selected);tab.setAttribute('aria-selected',String(selected));
    });
    document.querySelectorAll('.mini-view').forEach(view=>view.hidden=view.id!==name+'View');
  }
  function startScratch() {
    if(miniState.scratchActive)return;
    miniState.scratchActive=true;miniState.scratchRevealed=0;
    const symbols=['8','★','♣'];
    miniState.scratchValues=Array.from({length:3},()=>symbols[Math.floor(Math.random()*symbols.length)]);
    $('scratchResult').textContent='Tap each card to reveal it.';saveMiniGames();
  }
  function revealScratch(index) {
    if(!miniState.scratchActive||index!==miniState.scratchRevealed)return;
    miniState.scratchRevealed++;
    if(miniState.scratchRevealed===3){
      const values=miniState.scratchValues;
      if(values[0]===values[1]&&values[1]===values[2]){
        $('scratchResult').textContent='Triple match! Nice reveal.';
      } else $('scratchResult').textContent='No match this time — better luck next time!';
      miniState.scratchActive=false;
    }
    saveMiniGames();
  }
  function makeRack() {
    balls = [{id:0,n:0,type:'cue',x:280,y:300,vx:0,vy:0,alive:true}];
    const order = [1,9,2,10,8,3,11,4,12,5,13,6,14,7,15];
    let index = 0;
    for (let row=0; row<5; row++) for (let col=0; col<=row; col++) {
      const n = order[index++], type = n===8 ? 'eight' : n<8 ? 'solid' : 'stripe';
      balls.push({id:n,n,type,x:700+row*22.2,y:300-row*12.8+col*25.6,vx:0,vy:0,alive:true});
    }
  }
  function newGame(showIntro=false) {
    clearTimeout(aiTimer); makeRack(); current=0; groups=[null,null]; shot=null; shotPower=0; charging=false; isBreak=true; setPower(0);
    phase=showIntro?'intro':'playing'; resetClock();
    $('introCard').style.display=showIntro?'flex':'none';
    $('ballHandHint').classList.remove('visible');
    $('statusText').textContent='READY TO BREAK'; $('subStatus').textContent= mode==='cpu'?'Your opening shot':'Player 1 breaks';
    updateScore(); draw();
  }
  function updateScore() {
    $('playerOne').classList.toggle('active',current===0 && phase!=='over');
    $('playerTwo').classList.toggle('active',current===1 && phase!=='over');
    $('nameTwo').textContent=mode==='cpu'?'CPU':'Player 2';
    $('playerTwoLabel').textContent=mode==='cpu'?'COMPUTER':'PLAYER 2';
    $('groupOne').textContent=groups[0]?(groups[0]==='solid'?'SOLIDS':'STRIPES'):'';
    $('groupTwo').textContent=groups[1]?(groups[1]==='solid'?'SOLIDS':'STRIPES'):'';
    $('difficultyBlock').style.opacity=mode==='cpu'?'1':'.45';
  }
  function notify(text) {
    const el=$('toast'); el.textContent=text; el.classList.add('show'); clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>el.classList.remove('show'),2100);
  }
  function activeBalls(){return balls.filter(b=>b.alive)}
  function moving(){return balls.some(b=>b.alive && Math.hypot(b.vx,b.vy)>.055)}
  function canAim(){return phase==='playing' && !(mode==='cpu'&&current===1) && !moving()}
  function updateAim(x,y) {
    const cue=balls[0]; if(!cue || !cue.alive || phase!=='playing') return;
    const dx=x-cue.x,dy=y-cue.y,len=Math.hypot(dx,dy);
    if(len>3) cueAim={x:dx/len,y:dy/len};
  }
  function pointerPoint(event) {
    const rect=canvas.getBoundingClientRect();
    return {x:(event.clientX-rect.left)/rect.width*W,y:(event.clientY-rect.top)/rect.height*H};
  }
  canvas.addEventListener('pointerdown',e=>{
    e.preventDefault(); const p=pointerPoint(e); pointer=p;
    if(phase==='placing' && mode!=='cpu' || phase==='placing' && current===0){
      const cue=balls[0]; if(p.x>bounds.left+ballRadius&&p.x<bounds.right-ballRadius&&p.y>bounds.top+ballRadius&&p.y<bounds.bottom-ballRadius&&!nearAnyBall(p.x,p.y,ballRadius*2.1)){
        cue.x=p.x;cue.y=p.y;cue.alive=true;phase='playing';$('ballHandHint').classList.remove('visible');$('statusText').textContent='BALL IN HAND';$('subStatus').textContent='Cue ball placed — take your shot';draw();
      } else notify('Place the cue ball in open table space');
      return;
    }
    if(!canAim()) return;
    canvas.setPointerCapture(e.pointerId); pointer.down=true; pointer.dragging=true;
    if(balls[0].alive){ updateAim(p.x,p.y); charging=true; chargeStart=performance.now(); }
  });
  canvas.addEventListener('pointermove',e=>{
    const p=pointerPoint(e);pointer=p;
    if(phase==='placing') { draw(p); return; }
    if(canAim()&&balls[0].alive) updateAim(p.x,p.y);
    if(charging){shotPower=Math.min(100,(performance.now()-chargeStart)/15);setPower(humanShotPower(shotPower));}
    draw(p);
  });
  function releaseShot(e) {
    if(!charging) {pointer.down=false;return;}
    const p=pointerPoint(e); updateAim(p.x,p.y);
    shotPower=Math.max(10,Math.min(100,(performance.now()-chargeStart)/15));
    charging=false; pointer.down=false; pointer.dragging=false;
    launchShot(shotPower); setPower(0);
  }
  canvas.addEventListener('pointerup',releaseShot);
  canvas.addEventListener('pointercancel',()=>{charging=false;pointer.down=false;pointer.dragging=false;shotPower=0;setPower(0);});
  function nearAnyBall(x,y,dist){return balls.some(b=>b.alive&&b.type!=='cue'&&Math.hypot(b.x-x,b.y-y)<dist)}
  function setPower(v){$('powerFill').style.width=v+'%';$('powerValue').textContent=Math.round(v)+'%';}
  function humanShotPower(power) {
    if (!$('cheatPowerEnabled').checked || !shopState.owned.includes('cheats')) return power;
    const input = $('cheatPower');
    const value = input.value !== '' && input.validity.valid ? Number(input.value) : cheatPowerValue;
    return value / 10000 * 100;
  }
  function launchShot(power, computer=false) {
    if(phase!=='playing'||moving()||!balls[0].alive||(!computer&&mode==='cpu'&&current===1)) return;
    const cue=balls[0];
    shot={firstHit:null,pocketed:[],scratch:false,railAfterHit:false,breakShot:isBreak,eligibleEight:!!groups[current]&&remaining(groups[current])===0,calledPocket:computer?'auto':$('targetPocket').value,eightPocket:null,spin:computer?0:Number($('spinSlider').value)/100};
    isBreak=false;
    if (!computer) power = humanShotPower(power);
    const force=3.1+power*.105;
    cue.vx=cueAim.x*force;cue.vy=cueAim.y*force;
    phase='moving';playSound('hit');
    $('statusText').textContent='SHOT IN PLAY';$('subStatus').textContent='Watch the table';
  }
  function foul(reason) {
    clearTimeout(aiTimer); shot=null; charging=false; pointer.down=false; pointer.dragging=false; shotPower=0; setPower(0);
    balls.forEach(ball=>{ball.vx=0;ball.vy=0;});
    notify('FOUL — '+reason+' · ball-in-hand'); current=1-current;
    const cue=balls[0];cue.alive=false;cue.vx=cue.vy=0;
    phase='placing'; resetClock(); playSound('foul'); $('ballHandHint').classList.add('visible');
    $('statusText').textContent='BALL IN HAND';$('subStatus').textContent=(current===0?'You':mode==='cpu'?'CPU':'Player 2')+' may place the cue ball';
    if(mode==='cpu'&&current===1){
      for(let y=130;y<=470;y+=30){
        for(let x=130;x<=870;x+=30){
          if(!nearAnyBall(x,y,ballRadius*2.1)){cue.x=x;cue.y=y;cue.alive=true;break;}
        }
        if(cue.alive)break;
      }
      if(cue.alive){$('ballHandHint').classList.remove('visible');scheduleAI();}
    }
  }
  function remaining(group){return balls.filter(b=>b.alive&&b.type===group).length}
  function finishShot() {
    if(!shot)return;
    const s=shot; shot=null;
    if(s.pocketed.includes(8)){
      const legal=s.eligibleEight&&!s.scratch&&s.firstHit===8&&(s.calledPocket==='auto'||Number(s.calledPocket)===s.eightPocket);
      const winner=legal?current:1-current;
      phase='over';$('statusText').textContent='GAME OVER';
      $('subStatus').textContent=(winner===0?(mode==='cpu'?'You win':'Player 1 wins'):(mode==='cpu'?'CPU wins':'Player 2 wins'))+(legal?' — legal 8-ball.':' — illegal 8-ball.');
      notify(legal?'RACK WON — BEAUTIFULLY PLAYED':'ILLEGAL 8-BALL — GAME OVER');playSound(legal?'win':'lose');updateScore();return;
    }
    if(s.scratch){foul('cue ball pocketed');updateScore();return;}
    const group=groups[current];
    const wrongFirst=s.firstHit===null || (!s.breakShot && ((group && (s.eligibleEight?s.firstHit!==8:balls.find(b=>b.n===s.firstHit)?.type!==group)) || (!group&&s.firstHit===8)));
    if(wrongFirst){foul(s.firstHit===null?'no contact':group?'wrong ball first':'8-ball hit first');updateScore();return;}
    if(!s.pocketed.length&&!s.railAfterHit){foul('no rail after contact');updateScore();return;}
    if(!s.pocketed.length){
      current=1-current;$('statusText').textContent='NO BALLS POCKETED';$('subStatus').textContent='Turn passed — aim carefully';
    } else {
      if(!groups[current]&&!s.breakShot){
        const first=s.pocketed.find(n=>n!==8); if(first){groups[current]=first<8?'solid':'stripe';groups[1-current]=groups[current]==='solid'?'stripe':'solid';}
      }
      const ownPocket=s.breakShot?s.pocketed.length>0:s.pocketed.some(n=>{const b=balls.find(x=>x.n===n);return b&&b.type===groups[current]});
      if(!ownPocket){current=1-current;$('statusText').textContent='NICE POT';$('subStatus').textContent='Turn passes to your opponent';}
      else {$('statusText').textContent='BALL DOWN';$('subStatus').textContent='You pocketed your group — shoot again';}
    }
    updateScore(); resetClock();
    if(mode==='cpu'&&current===1&&phase!=='over') scheduleAI();
    else phase='playing';
  }
  function scheduleAI(){phase='ai';$('statusText').textContent='CPU IS AIMING';$('subStatus').textContent='The computer is lining up a shot';updateScore();aiTimer=setTimeout(aiShot,800+Math.random()*700)}
  function aiShot(){
    if(phase!=='ai')return;
    const cue=balls[0]; if(!cue.alive){cue.x=280;cue.y=300;cue.alive=true;}
    let targets=balls.filter(b=>b.alive&&b.type!=='cue'&&b.type!=='eight'&&(!groups[1]||b.type===groups[1]));
    if(groups[1]&&remaining(groups[1])===0)targets=balls.filter(b=>b.alive&&b.type==='eight');
    if(!targets.length)targets=balls.filter(b=>b.alive&&b.type!=='cue'&&b.type!=='eight');
    if(!targets.length){phase='playing';return;}
    const difficulty=$('difficulty').value, accuracy={easy:.23,medium:.11,hard:.045}[difficulty];
    let best=null,bestScore=Infinity;
    for(const b of targets){for(const pocket of pockets){const tx=pocket.x-b.x,ty=pocket.y-b.y,dist=Math.hypot(tx,ty);if(dist<1)continue;
      const ux=tx/dist,uy=ty/dist,aimX=b.x-ux*(ballRadius*2.1),aimY=b.y-uy*(ballRadius*2.1);
      const pathClear=(x1,y1,x2,y2,ignored)=>{
        const dx=x2-x1,dy=y2-y1,l2=dx*dx+dy*dy;
        return balls.every(other=>{if(!other.alive||ignored.includes(other.id))return true;const t=Math.max(0,Math.min(1,((other.x-x1)*dx+(other.y-y1)*dy)/l2));return Math.hypot(other.x-(x1+t*dx),other.y-(y1+t*dy))>ballRadius*2.05;});
      };
      const blocked=!pathClear(cue.x,cue.y,aimX,aimY,[0,b.id])||!pathClear(b.x,b.y,pocket.x,pocket.y,[0,b.id]);
      const score=Math.hypot(aimX-cue.x,aimY-cue.y)+dist*.35+(blocked?1200:0)+(Math.random()*accuracy*70);
      if(score<bestScore){bestScore=score;best={x:aimX-cue.x,y:aimY-cue.y,target:b};}
    }}
    if(!best){phase='playing';return;}
    let len=Math.hypot(best.x,best.y);if(len<.01){phase='playing';foul('no clear shot');updateScore();return;} cueAim={x:best.x/len,y:best.y/len};
    const jitter=(Math.random()-.5)*accuracy*1.7, c=Math.cos(jitter),s=Math.sin(jitter);
    cueAim={x:cueAim.x*c-cueAim.y*s,y:cueAim.x*s+cueAim.y*c};
    shotPower=difficulty==='easy'?55:difficulty==='medium'?70:82;
    phase='playing';launchShot(shotPower,true);
  }
  function playSound(kind){
    vibrate(kind);
    if(!soundOn||volume<=0)return;
    try{
      audioContext=audioContext||new (window.AudioContext||window.webkitAudioContext)();
      if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});
      const now=audioContext.currentTime, osc=audioContext.createOscillator(),gain=audioContext.createGain();
      const settings=kind==='hit'?[190,.045,'triangle']:kind==='pocket'?[95,.12,'sine']:kind==='win'?[520,.2,'sine']:[120,.18,'triangle'];
      osc.type=settings[2];osc.frequency.setValueAtTime(settings[0],now);osc.frequency.exponentialRampToValueAtTime(Math.max(40,settings[0]*.52),now+settings[1]);
      gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(Math.max(.0002,volume*.28),now+.008);gain.gain.exponentialRampToValueAtTime(.0001,now+settings[1]);
      osc.connect(gain);gain.connect(audioContext.destination);osc.start(now);osc.stop(now+settings[1]+.02);
    }catch(_){/* Audio is optional when browser audio is unavailable. */}
  }
  function updatePhysics(dt){
    if(phase!=='moving')return;
    const step=Math.min(dt,32)/16.67, friction=Math.pow(.986,step);
    if (shot && shot.spin && balls[0].alive) {
      const cue=balls[0], speed=Math.hypot(cue.vx,cue.vy), angle=shot.spin*.0015*step;
      if(speed>.12){const x=cue.vx,y=cue.vy;cue.vx=x*Math.cos(angle)-y*Math.sin(angle);cue.vy=x*Math.sin(angle)+y*Math.cos(angle);}
      shot.spin*=Math.pow(.99,step);
    }
    for(const b of balls){if(!b.alive)continue;b.x+=b.vx*step;b.y+=b.vy*step;b.vx*=friction;b.vy*=friction;
      if(Math.hypot(b.vx,b.vy)<.055)b.vx=b.vy=0;
      const pocket=pockets.find(p=>Math.hypot(b.x-p.x,b.y-p.y)<23);
      if(pocket){b.alive=false;b.vx=b.vy=0;playSound('pocket');if(b.type==='cue')shot.scratch=true;else {shot.pocketed.push(b.n);if(b.n===8)shot.eightPocket=pockets.indexOf(pocket);}continue;}
      if(shot.firstHit!==null&&(b.x<bounds.left+ballRadius||b.x>bounds.right-ballRadius||b.y<bounds.top+ballRadius||b.y>bounds.bottom-ballRadius))shot.railAfterHit=true;
      if(b.x<bounds.left+ballRadius){b.x=bounds.left+ballRadius;b.vx=Math.abs(b.vx)*.78;}
      if(b.x>bounds.right-ballRadius){b.x=bounds.right-ballRadius;b.vx=-Math.abs(b.vx)*.78;}
      if(b.y<bounds.top+ballRadius){b.y=bounds.top+ballRadius;b.vy=Math.abs(b.vy)*.78;}
      if(b.y>bounds.bottom-ballRadius){b.y=bounds.bottom-ballRadius;b.vy=-Math.abs(b.vy)*.78;}
    }
    const alive=activeBalls();
    for(let i=0;i<alive.length;i++)for(let j=i+1;j<alive.length;j++){
      const a=alive[i],b=alive[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),min=ballRadius*2;
      if(d>=min||d===0)continue;
      const nx=dx/d,ny=dy/d,overlap=(min-d)/2;a.x-=nx*overlap;a.y-=ny*overlap;b.x+=nx*overlap;b.y+=ny*overlap;
      const relative=(a.vx-b.vx)*nx+(a.vy-b.vy)*ny;
      if(relative>0){const impulse=relative*.94;a.vx-=impulse*nx;a.vy-=impulse*ny;b.vx+=impulse*nx;b.vy+=impulse*ny;
        if(shot&&a.type==='cue'&&shot.firstHit===null)shot.firstHit=b.n;
        if(shot&&b.type==='cue'&&shot.firstHit===null)shot.firstHit=a.n;
        playSound('hit');
      }
    }
    if(!moving())finishShot();
  }
  function roundedRect(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r)}
  function drawBall(b){
    const r=ballRadius;
    ctx.save();ctx.translate(b.x,b.y);
    ctx.fillStyle='#0008';ctx.beginPath();ctx.ellipse(1,4,r*1.07,r*.87,0,0,Math.PI*2);ctx.fill();
    const grad=ctx.createRadialGradient(-r*.4,-r*.48,r*.05,0,0,r*1.25);
    if(b.type==='cue'){grad.addColorStop(0,lighten(cueBallColor,24));grad.addColorStop(.65,cueBallColor);grad.addColorStop(1,darken(cueBallColor,90));}
    else if(b.type==='eight'){grad.addColorStop(0,'#555');grad.addColorStop(.3,'#191919');grad.addColorStop(1,'#030303');}
    else {grad.addColorStop(0,'#fff');grad.addColorStop(.17,b.type==='solid'?(b.n===1||b.n===9?'#ffe65c':b.n===2||b.n===10?'#3988e2':b.n===3||b.n===11?'#e74745':b.n===4||b.n===12?'#6d4dab':b.n===5||b.n===13?'#ed8b36':b.n===6||b.n===14?'#39a66b':'#882a39'):'#f6f5ed');grad.addColorStop(.62,b.type==='solid'?(b.n===1||b.n===9?'#d3aa18':b.n===2||b.n===10?'#1457a6':b.n===3||b.n===11?'#ad2429':b.n===4||b.n===12?'#493174':b.n===5||b.n===13?'#ba5e1e':b.n===6||b.n===14?'#1e7344':'#591726'):'#e5e2d5');grad.addColorStop(1,'#292c29');}
    ctx.fillStyle=grad;ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.fill();
    if(b.type==='stripe'){ctx.save();ctx.beginPath();ctx.arc(0,0,r*.83,0,Math.PI*2);ctx.clip();ctx.fillStyle=b.n===9?'#dfbd28':b.n===10?'#286ac1':b.n===11?'#d33839':b.n===12?'#60449a':b.n===13?'#db792a':b.n===14?'#2a874f':'#76243a';ctx.fillRect(-r,-r*.55,r*2,r*1.1);ctx.restore();}
    if(b.type!=='cue'){
      ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(0,0,r*.38,0,Math.PI*2);ctx.fill();ctx.fillStyle='#171a17';ctx.font='bold 8px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(b.n),0,.5);
    }
    ctx.restore();
  }
  function draw(pointerPos){
    ctx.clearRect(0,0,W,H);
    const bg=ctx.createLinearGradient(0,0,1000,600);bg.addColorStop(0,'#292117');bg.addColorStop(.5,rail);bg.addColorStop(1,'#21180f');ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
    ctx.save();ctx.shadowColor='#000b';ctx.shadowBlur=24;ctx.shadowOffsetY=13;roundedRect(ctx,29,29,942,542,32);ctx.fillStyle='#201a14';ctx.fill();ctx.restore();
    const rg=ctx.createLinearGradient(0,28,0,570);rg.addColorStop(0,'#876448');rg.addColorStop(.2,rail);rg.addColorStop(.55,'#38291f');rg.addColorStop(1,'#1e1813');roundedRect(ctx,34,34,932,532,28);ctx.fillStyle=rg;ctx.fill();
    ctx.strokeStyle='#d0ad7a44';ctx.lineWidth=2;roundedRect(ctx,42,42,916,516,22);ctx.stroke();
    const cg=ctx.createLinearGradient(0,90,0,510);cg.addColorStop(0,lighten(cloth,12));cg.addColorStop(.5,cloth);cg.addColorStop(1,darken(cloth,17));
    roundedRect(ctx,76,76,848,448,20);ctx.fillStyle=cg;ctx.fill();
    ctx.save();roundedRect(ctx,88,88,824,424,14);ctx.clip();
    const texture=ctx.createRadialGradient(500,300,40,500,300,500);texture.addColorStop(0,'#ffffff0a');texture.addColorStop(1,'#00000021');ctx.fillStyle=texture;ctx.fillRect(88,88,824,424);
    ctx.strokeStyle='#dce4dc15';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(500,90);ctx.lineTo(500,510);ctx.stroke();ctx.restore();
    for(let i=0;i<6;i++){const x=154+i*138.4;ctx.fillStyle='#d2c7a1';ctx.beginPath();ctx.arc(x,82,3.3,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(x,518,3.3,0,Math.PI*2);ctx.fill();}
    for(const p of pockets){const g=ctx.createRadialGradient(p.x-3,p.y-4,2,p.x,p.y,27);g.addColorStop(0,'#050706');g.addColorStop(.72,'#090b09');g.addColorStop(.85,'#171611');g.addColorStop(1,'#987150');ctx.fillStyle=g;ctx.beginPath();ctx.arc(p.x,p.y,27,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#d3b48766';ctx.lineWidth=1.5;ctx.stroke();}
    if(phase==='playing'&&canAim()&&balls[0].alive){
      const cue=balls[0],len=88+(charging?shotPower*.8:0),back=cueAim;
      ctx.save();ctx.translate(cue.x,cue.y);ctx.rotate(Math.atan2(back.y,back.x));
      ctx.setLineDash([5,7]);ctx.strokeStyle='#f4f3df80';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(ballRadius+4,0);ctx.lineTo(230,0);ctx.stroke();ctx.setLineDash([]);
      ctx.shadowColor='#0009';ctx.shadowBlur=5;ctx.fillStyle=shopItems.find(item=>item.type==='cue'&&item.id===shopState.cue)?.color || (shopState.cue==='gold'?'#e8c05c':shopState.cue==='midnight'?'#6b86a6':'#d9b888');ctx.beginPath();ctx.moveTo(-len,0);ctx.lineTo(-len+8,-3.7);ctx.lineTo(4,-2.1);ctx.lineTo(8,0);ctx.lineTo(4,2.1);ctx.lineTo(-len+8,3.7);ctx.closePath();ctx.fill();
      ctx.fillStyle='#f5ead1';ctx.fillRect(-len+8,-3.1,8,6.2);ctx.fillStyle='#795238';ctx.fillRect(-len*.72,-2.5,len*.55,5);ctx.restore();
    }
    for(const b of balls)if(b.alive)drawBall(b);
    if(phase==='placing'&&pointerPos){ctx.globalAlpha=.7;drawBall({type:'cue',x:pointerPos.x,y:pointerPos.y});ctx.globalAlpha=1;}
  }
  function lighten(hex,amount){return alter(hex,amount)}function darken(hex,amount){return alter(hex,-amount)}
  function alter(hex,amt){const n=parseInt(hex.slice(1),16),r=Math.max(0,Math.min(255,(n>>16)+amt)),g=Math.max(0,Math.min(255,((n>>8)&255)+amt)),b=Math.max(0,Math.min(255,(n&255)+amt));return `rgb(${r},${g},${b})`}
  function frame(time){
    const dt=Math.min(lastFrame?time-lastFrame:16.67,32);lastFrame=time;
    const multiplier={medium:1,quick:1.5,fast:2}[gameSpeed];
    // Small physics steps keep high-power shots from passing through balls.
    const elapsed=dt*multiplier, steps=Math.ceil(elapsed/8);
    for(let i=0;i<steps;i++)updatePhysics(elapsed/steps);
    updateClock(time);
    if(charging){shotPower=Math.min(100,(time-chargeStart)/15);setPower(humanShotPower(shotPower));}
    draw(pointer);requestAnimationFrame(frame);
  }

  $('startButton').addEventListener('click',()=>{if(audioContext&&audioContext.state==='suspended')audioContext.resume();newGame(false);notify(mode==='cpu'?'BREAK SHOT — YOU’RE UP':'PLAYER 1 BREAKS');});
  $('newGameButton').addEventListener('click',()=>newGame(true));
  document.querySelectorAll('.mode-tab').forEach(btn=>btn.addEventListener('click',()=>{
    document.querySelectorAll('.mode-tab').forEach(b=>b.classList.remove('selected'));btn.classList.add('selected');mode=btn.dataset.mode;updateScore();newGame(true);
  }));
  $('volume').addEventListener('input',e=>{volume=Number(e.target.value)/100;saveFeedbackSettings();});
  $('volume').addEventListener('change',()=>playSound('hit'));
  $('soundToggle').addEventListener('click',()=>{soundOn=!soundOn;saveFeedbackSettings();if(soundOn)playSound('hit');});
  $('vibrationToggle').addEventListener('click',()=>{vibrationOn=!vibrationOn;if(!vibrationOn)navigator.vibrate(0);saveFeedbackSettings();if(vibrationOn)vibrate('pocket');});
  $('creatorToggle').addEventListener('click',()=>{$('creatorModal').hidden=false;});
  $('closeCreator').addEventListener('click',()=>$('creatorModal').hidden=true);
  $('tablePalette').addEventListener('change',e=>{
    if(e.target.value==='snooker'){
      $('clothColor').value='#176b3a';$('railColor').value='#5b3c2a';
    }
  });
  $('saveCreator').addEventListener('click',()=>{
    cloth=$('clothColor').value;rail=$('railColor').value;cueBallColor=$('cueBallColor').value;shopState.table='custom';saveShop();document.documentElement.style.setProperty('--cloth',cloth);document.documentElement.style.setProperty('--rail',rail);
    try{localStorage.setItem('breakline-look',JSON.stringify({cloth,rail,cueBallColor}));}catch(_){}$('creatorModal').hidden=true;draw();notify('YOUR TABLE LOOK IS SAVED');
  });
  $('rulesButton').addEventListener('click',()=>$('rulesModal').hidden=false);
  $('closeRules').addEventListener('click',()=>$('rulesModal').hidden=true);
  $('doneRules').addEventListener('click',()=>$('rulesModal').hidden=true);
  [$('rulesModal'),$('creatorModal')].forEach(m=>m.addEventListener('click',e=>{if(e.target===m)m.hidden=true;}));
  $('powerSlider').addEventListener('input',e=>{$('mobilePower').textContent=e.target.value+'%';});
  $('spinSlider').addEventListener('input',e=>{const n=Number(e.target.value);$('spinValue').textContent=n===0?'CENTER':(n<0?'LEFT ':'RIGHT ')+Math.abs(n)+'%';});
  $('settingsToggle').addEventListener('click',()=>{$('gameSpeed').value=gameSpeed;$('settingsModal').hidden=false;});
  $('closeSettings').addEventListener('click',()=>$('settingsModal').hidden=true);
  $('saveSettings').addEventListener('click',()=>{gameSpeed=$('gameSpeed').value;try{localStorage.setItem('breakline-speed',gameSpeed);}catch(_){}$('settingsModal').hidden=true;});
  $('cheatPowerEnabled').addEventListener('change', saveCheatSettings);
  $('cheatPower').addEventListener('input', saveCheatSettings);
  $('cheatPower').addEventListener('change',()=>{
    const input = $('cheatPower');
    input.value = input.value !== '' ? Math.max(0, Math.min(10000, Math.round(Number(input.value) || 0))) : cheatPowerValue;
    saveCheatSettings();
  });
  window.addEventListener('storage', e=>{
    if (e.key === 'breakline-cheats') loadCheatSettings();
    if (e.key === 'breakline-shop') {
      try {
        const saved = JSON.parse(e.newValue || 'null');
        if (saved && Array.isArray(saved.owned)) {
          shopState = {...shopState, ...saved};
          if (!Number.isFinite(shopState.credits) || shopState.credits < 0) shopState.credits = 3500;
          if (!shopState.owned.includes('cheats')) $('cheatModal').hidden = true;
          renderShop();
        }
      } catch (_) {}
    }
  });
  $('cheatToggle').addEventListener('click',()=>{if(shopState.owned.includes('cheats')) $('cheatModal').hidden=false;});
  $('closeCheats').addEventListener('click',()=>$('cheatModal').hidden=true);
  $('cheatModal').addEventListener('click',e=>{if(e.target===$('cheatModal')) $('cheatModal').hidden=true;});
  $('cheatNextTurn').addEventListener('click',()=>{
    if(!['playing','placing','ai','moving'].includes(phase)) { $('cheatModal').hidden=true; notify('START A GAME OR WAIT FOR THE SHOT TO FINISH'); return; }
    clearTimeout(aiTimer); charging=false; pointer.down=false; setPower(0);
    $('cheatModal').hidden=true; foul('turn skipped'); updateScore();
  });
  function cheatEnd(winner) {
    if(phase==='intro'||phase==='over') { $('cheatModal').hidden=true; notify('START A GAME FIRST'); return; }
    clearTimeout(aiTimer); charging=false; pointer.down=false; shot=null; setPower(0);
    balls.forEach(ball=>{ball.vx=0;ball.vy=0;});
    phase='over'; $('cheatModal').hidden=true; $('ballHandHint').classList.remove('visible');
    $('statusText').textContent='GAME OVER';
    $('subStatus').textContent=(winner===0?(mode==='cpu'?'You win':'Player 1 wins'):(mode==='cpu'?'CPU wins':'Player 2 wins'))+' — cheat control.';
    updateScore(); notify(winner===0?'PLAYER 1 WINS':'PLAYER 1 LOSES'); playSound(winner===0?'win':'lose');
  }
  $('cheatWin').addEventListener('click',()=>cheatEnd(0));
  $('cheatLose').addEventListener('click',()=>cheatEnd(1));
  $('openShop').addEventListener('click',()=>{renderShop();$('shopModal').hidden=false;});
  $('closeShop').addEventListener('click',()=>$('shopModal').hidden=true);
  [$('settingsModal'),$('shopModal')].forEach(m=>m.addEventListener('click',e=>{if(e.target===m)m.hidden=true;}));
  $('openMiniGames').addEventListener('click',()=>{$('miniGamesModal').hidden=false;renderMiniGames();});
  $('closeMiniGames').addEventListener('click',()=>$('miniGamesModal').hidden=true);
  $('miniGamesModal').addEventListener('click',e=>{if(e.target===$('miniGamesModal'))$('miniGamesModal').hidden=true;});
  document.querySelectorAll('.mini-tab').forEach(tab=>tab.addEventListener('click',()=>switchMiniGame(tab.dataset.mini)));
  $('spinButton').addEventListener('click',()=>{
    const button=$('spinButton'), wheel=$('prizeWheel');
    button.disabled=true;
    wheel.classList.remove('spinning');void wheel.offsetWidth;wheel.classList.add('spinning');
    $('spinResult').textContent='The wheel is spinning…';
    setTimeout(()=>{$('spinResult').textContent='Nice spin! Play again whenever you like.';button.disabled=false;},1900);
  });
  $('scratchButton').addEventListener('click',startScratch);
  document.querySelectorAll('#scratchCards button').forEach((card,i)=>card.addEventListener('click',()=>revealScratch(i)));
  $('luckyPower').addEventListener('input',e=>{$('luckyPowerValue').textContent=e.target.value+'%';});
  $('luckyShotButton').addEventListener('click',()=>{
    const button=$('luckyShotButton'),ball=$('luckyBall');button.disabled=true;
    ball.classList.remove('shooting');void ball.offsetWidth;ball.classList.add('shooting');
    const power=Number($('luckyPower').value),roll=Math.random(),goldChance=.08+power*.0012,redChance=.18+power*.001,blueChance=.32;
    const result=roll<goldChance?'gold':roll<goldChance+redChance?'red':roll<goldChance+redChance+blueChance?'blue':'gray';
    setTimeout(()=>{
      const messages={gold:'Gold! Great shot.',red:'Red zone! Nice shot.',blue:'Blue zone! Good shot.',gray:'Gray zone! Try again.'};
      ball.classList.remove('shooting');button.disabled=false;$('luckyResult').textContent=messages[result];
    },800);
  });
  loadLook();loadFeedbackSettings();loadMiniGames();loadCheatSettings();makeRack();updateScore();requestAnimationFrame(frame);
})();