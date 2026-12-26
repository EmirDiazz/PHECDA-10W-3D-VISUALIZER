'use strict';
(()=>{
  const dialog=$('station'),{request,remote}=Taller;
  const checks=[...$('safetyList').querySelectorAll('input')],trials=[...document.querySelectorAll('[name=trial]')];
  const panes=[...document.querySelectorAll('[data-pane]')];
  let job=null,proof=null,running=false,waiting=false,starting=false,stopping=false,moving=false;
  let timer,expires,laserExpire,laserCountdown,refreshTimer,armed=null,laserOn=false,last=null,wake=null;
  $('privacy').textContent='El diseño se prepara en la PC conectada a la Phecda.';
  $('physical').className='go';

  const area=()=>last?.area,rows=()=>valid?steps():0;
  let values=[],engraved=null;
  function message(text,warn=false){$('stationMsg').textContent=text;$('stationMsg').classList.toggle('warning',warn)}
  function pane(name){
    for(const b of panes){const on=b.dataset.pane===name;b.setAttribute('aria-pressed',String(on));$(b.dataset.pane).hidden=!on}
    dialog.scrollTop=0;
  }
  for(const b of panes)b.onclick=()=>{pane(b.dataset.pane);if(b.dataset.pane==='jobPane')setup()};
  function section(name){
    for(const id of ['chooseTest','reviewJob','monitor','afterTest'])$(id).hidden=id!==name;
    $('keepValues').hidden=name!=='chooseTest'||!engraved;
    const step=name==='afterTest'||job?.plan.mode==='grabado'?'engrave':name==='chooseTest'?'choose':'test';
    for(const li of $('jobSteps').children)if(li.dataset.step===step)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');
    const free=name==='chooseTest';
    $('stationTabs').hidden=!free;$('where').hidden=!free;
    pane('jobPane');controls();
  }
  /** Un trabajo iniciado en esta pestaña: solo ese depende de que siga abierta. */
  const mine=()=>running&&!!job;
  /** Habilita solo lo que se puede hacer en este momento. */
  function controls(){
    const blocked=!!last?.blocked,ok=!!last&&!last.reason&&!waiting;
    $('exitStation').disabled=mine()||moving;
    $('stopBar').hidden=!running&&!moving;
    $('recover').hidden=!blocked||running;dialog.classList.toggle('blocked',blocked&&!running);
    $('stationTitle').textContent=Taller.state?.practica?'Phecda simulada':'Phecda';$('fakeRestart').hidden=!Taller.state?.practica;
    $('stationTabs').inert=$('jobPane').inert=$('jogPane').inert=waiting;
    $('machinePane').inert=$('recover').inert=$('where').inert=waiting;$('laserPane').inert=waiting;
    for(const el of $('jogPane').querySelectorAll('button,input'))el.disabled=!ok;
    for(const el of document.querySelectorAll('[data-laser]'))el.disabled=!ok;
    $('hardHome').disabled=!ok||!last.homing;
    $('unlockMachine').disabled=waiting||!String(last?.state).startsWith('Alarm');
    $('prepareTest').disabled=!ok||(!onTable()&&blockers().length>0);
    $('goPoint').disabled=!ok||!last?.punto;$('areaMap').inert=!ok;
    const canFix=!waiting&&!running&&!blocked&&last?.state==='Idle'&&!last.homing;
    $('originFixBar').hidden=!canFix||!/origen/i.test(last?.reason||'');
    $('setOriginBtn').disabled=!canFix;$('fixOriginNow').disabled=!canFix;
    const hasCoords=!!last?.work&&!waiting;
    for(const id of ['capX0','capX1','capY0','capY1'])$(id).disabled=!hasCoords;
    $('applyWorkArea').disabled=!workAreaReady()||!valid||waiting;
    $('clearWorkArea').disabled=!hasWorkArea()||waiting;
  }
  async function pending(label,fn){
    if(waiting||running)return;
    waiting=true;controls();message(label);
    try{await fn()}
    catch(e){message(e.message,true)}
    finally{waiting=false;controls()}
  }
  const pos=p=>p?`X ${fmt(p[0])} · Y ${fmt(p[1])} · Z ${fmt(p[2])} mm`:'sin datos';

  /* Estado */
  function showStatus(data){
    last=data;
    ['posX','posY','posZ'].forEach((id,i)=>{$(id).textContent=data.work?fmt(data.work[i]):'–'});
    $('telemetry').textContent=`Posición de trabajo: ${pos(data.work)}\nPosición de máquina: ${pos(data.machine)}\nEstado: ${data.state||'sin datos'} · Láser: ${data.laser||'sin datos'} · Potencia S ${fmt(data.spindle||0)}\nLímites por software: ${data.limits?'sí':'no'}${data.pins?.length?' · Entradas: '+data.pins.join(', '):''}`;
    $('homeInfo').textContent=data.homing?'El retorno por fines de carrera está habilitado. Usalo solo con la máquina despejada.':'Esta Phecda no tiene habilitado el retorno por fines de carrera ($22=0). El origen es donde estaba el cabezal al encenderla.';
    $('markInfo').textContent=data.punto?`Guardado: ${pos(data.punto)}. Se pierde si apagás la máquina.`:'Guardá la posición del cabezal para volver después, por ejemplo la esquina del marco.';
    const cut=data.corte,partial=!!cut&&trial()==='barrido';
    $('cutInfo').hidden=!partial;
    if(partial)$('cutInfo').textContent=`«${cut.name}» se cortó cerca ${cut.trazos?'del trazo':'de la fila'} ${cut.fila} de ${cut.filas}${cut.pasadas>1?`, pasada ${cut.pasada}`:''}. Para completarlo, volvé a poner el cabezal en la misma esquina y empezá desde ${cut.trazos?'ese trazo':'esa fila'}.${cut.grabado?' Lo que se repite queda más marcado.':''}`;
    laserLive(data.laserActive,data.laserUntil);areaInfo();map();controls();
  }
  function areaInfo(){
    const a=area(),margin=$('areaMargin').valueAsNumber;
    $('areaInfo').textContent=a&&margin>=0?`Va a ir de X ${fmt(a.min[0]+margin)} a ${fmt(a.max[0]-margin)} y de Y ${fmt(a.min[1]+margin)} a ${fmt(a.max[1]-margin)} mm.`:'';
  }
  async function readStatus(quiet=false){
    const data=await request('estado',{}, {quiet});
    if(data.running){
      if(!running){running=true;job=null;section('monitor');$('runningName').textContent=data.name;message('Hay un trabajo iniciado desde otra ventana. Podés pararlo desde acá.',true);watch()}
      return null;
    }
    showStatus(data);return data;
  }
  function report(data,text=''){
    if(!data)return;
    const safe=data.laser==='M5'&&data.spindle===0;
    if(data.reason)message(`${text} ${data.reason}`.trim(),true);
    else message(text||(safe?'Lista. En reposo y con el láser apagado.':'El láser figura encendido o sin confirmar.'),!safe);
  }
  function status(discard=false){return pending('Consultando la Phecda…',async()=>{
    if(discard)await request('descartar');
    try{report(await readStatus())}
    catch(e){last=null;['posX','posY','posZ'].forEach(id=>{$(id).textContent='–'});throw e}
  })}
  async function refresh(){
    clearTimeout(refreshTimer);
    if(!dialog.open)return;
    if(!waiting&&!running&&!document.hidden&&!$('chooseTest').hidden)try{
      const before=last?.reason,data=await readStatus(true);
      if(data&&!waiting&&data.reason!==before)report(data);
    }catch(e){if(!waiting&&!running){last=null;message(e.message,true);controls()}}
    refreshTimer=setTimeout(refresh,!$('jogPane').hidden?1000:2500);
  }

  /* Elegir la prueba */
  const trial=()=>trials.find(r=>r.checked).value,onTable=()=>['vacio','area'].includes(trial());
  /** Lo que impide usar el rodillo con este diseño y dónde se corrige. */
  function blockers(){
    const out=[],add=(text,where,id)=>out.push({text,where,id});
    if(!valid){add($('reason').textContent||'El diseño tiene un error.','','fix');return out}
    if(s.clearance===null)add('Falta la luz del pórtico.','rigSettings','clearance');
    if(!s.gap)add('Falta la distancia de la lente a la pieza.','rigSettings','gap');
    if(s.dia!==s.base&&!s.step)add('El termo es cónico. Se graban cilindros, o termos parejos arriba que se angostan cerca de la base.','pieceSettings','base');
    if(Medidas.tips(s))add('La parte pareja es muy corta: el termo puede volcar sobre los rodillos.','pieceSettings','straight');
    if(m.turn.hit)out.push({text:`La manija choca con ${clashNames[m.turn.hit]} en este recorrido.`,where:'pieceSettings',id:'handleAngle',fix:m.turn.free.length?()=>{$('clashFix').click();setup()}:null});
    if(m.orders>30000)add(m.lines?'El diseño necesita demasiadas órdenes. Achicá el marco.':'El diseño necesita demasiadas órdenes. Achicá el marco o aumentá el paso de fila.',m.lines?'artSettings':'pathSettings',m.lines?'arc':'pitch');
    if(zones.some(z=>z.kind!=='avoid'))add('Hay relieves en la superficie. Solo se admiten zonas «No grabar».','pieceSettings','height');
    if(s.height>s.length&&!s.step)add('El cuerpo es más largo que los rodillos.','rigSettings','length');
    if(s.clearance!==null&&s.gap&&m.top+s.gap>=s.clearance)add('La lente no entra entre la pieza y el pórtico.','rigSettings','clearance');
    if(masked)add('Las exclusiones tapan todo el diseño.','artSettings','offset');
    return out;
  }
  function stored(){try{return Number(localStorage.getItem('phecda-avance'))||0}catch{return 0}}
  function setup(){
    const mode=trial(),empty=onTable(),list=empty?[]:blockers();
    $('rollerSetup').hidden=empty;$('speedField').hidden=mode==='vacio';$('areaSetup').hidden=mode!=='area';$('rowField').hidden=mode!=='barrido';
    for(const id of ['rowFrom','rowTo'])$(id).max=rows();
    $('someRowsText').textContent=valid&&m.lines?'Hacer solo algunos trazos':'Hacer solo algunas filas';
    if(!$('someRows').checked){$('rowFrom').value=1;$('rowTo').value=rows()}
    if(last)$('cutInfo').hidden=mode!=='barrido'||!last.corte;
    areaInfo();
    $('blockers').hidden=!list.length;
    const notes=[];
    if(!empty&&valid&&m.drop>0)notes.push(`En el extremo del diseño, la lente queda ${fmt(m.drop)} mm más lejos que en la parte pareja. Medí el avance en la parte pareja. El eje Z no se ajusta solo.`);
    if(!empty&&valid&&s.handle&&s.band)notes.push('Giralo a mano. Si la abrazadera toca los rodillos, el cabezal o la zona a grabar, no inicies la prueba.');
    $('mountNotice').hidden=!notes.length;$('mountNotice').textContent=notes.join(' ');
    $('blockerList').replaceChildren(...list.map(b=>{
      const li=document.createElement('li'),go=document.createElement('button');li.append(b.text,go);
      go.textContent=b.fix?'Acomodar':'Corregir';go.setAttribute('aria-label',go.textContent+': '+b.text);
      go.onclick=b.fix||(()=>{dialog.close();if(b.id==='fix')$('fix').click();else{expand(false);chooseSection(b.where);$(b.id).focus()}});
      return li;
    }));
    $('placement').textContent=!empty&&valid?`Poné el cabezal sobre la esquina del marco: a ${fmt(s.offset)} mm de la boca y a ${fmt(Medidas.normalize(s.shift-s.arc/2))}° del frente. X + va hacia la base. Y + tiene que hacer avanzar el dibujo de izquierda a derecha.`:'';
    const known=stored();$('lastCalibration').hidden=!known||$('calibration').value!=='';
    $('lastCalibration').textContent=`Usar el último medido: ${fmt(known)} mm`;
    controls();
  }
  for(const r of trials)r.onchange=setup;
  $('areaMargin').oninput=areaInfo;
  $('someRows').onchange=()=>{
    const on=$('someRows').checked;$('rowRange').hidden=!on;
    $('rowTo').value=rows();$('rowFrom').value=on&&last?.corte?.filas===rows()&&!!last.corte.trazos===!!m.lines?Math.max(1,last.corte.fila):1;
  };
  $('calibration').oninput=()=>{$('lastCalibration').hidden=!stored()||$('calibration').value!==''};
  $('lastCalibration').onclick=()=>{$('calibration').value=stored();$('lastCalibration').hidden=true};
  function choose(){
    const discard=!!(job||proof);
    clearTimeout(expires);disarm();job=null;proof=null;section('chooseTest');setup();return status(discard);
  }
  $('physical').onclick=async()=>{
    if(busy)return;
    stop();if(valid)paint();
    if(!dialog.open)dialog.showModal();
    last=null;engraved=null;$('calibration').value='';$('someRows').checked=false;$('rowRange').hidden=true;await choose();refresh();
    request('valores',{},{quiet:true}).then(d=>presets(d.valores)).catch(()=>{});
  };
  $('refreshMachine').onclick=()=>status();
  $('exitStation').onclick=()=>{if(!mine()&&!moving)dialog.close()};
  dialog.addEventListener('cancel',e=>{if(e.target===dialog&&(waiting||mine()||moving))e.preventDefault()});
  dialog.addEventListener('close',()=>{
    clearTimeout(expires);clearTimeout(refreshTimer);clearInterval(laserCountdown);
    if(mine()||moving)halt();
    else if(running){running=false;clearTimeout(timer)}
    else{leaveLaser();if(job||proof)request('descartar',{},{quiet:true}).catch(()=>{})}
    job=null;proof=null;disarm();
  });

  /* Preparar, revisar e iniciar */
  function payload(){
    const mode=trial();
    if(mode==='vacio')return {mode};
    const speed=Number($('testSpeed').value);
    if(mode==='area'){
      if(!$('areaMargin').reportValidity())throw Error('Usá un margen de 0 a 50 mm.');
      return {mode,speed,margen:$('areaMargin').valueAsNumber,relleno:$('areaFill').checked};
    }
    if($('someRows').checked&&mode==='barrido'&&(!$('rowFrom').reportValidity()||!$('rowTo').reportValidity()||$('rowFrom').valueAsNumber>$('rowTo').valueAsNumber))throw Error(`Elegí ${m.lines?'trazos':'filas'} entre 1 y ${rows()}, en orden.`);
    if(!$('calibration').reportValidity())throw Error('Falta el avance medido de la superficie.');
    const scale=$('calibration').valueAsNumber;
    try{localStorage.setItem('phecda-avance',scale)}catch{}
    return {...drawing(mode,scale),speed,...(mode==='barrido'&&$('someRows').checked?{filas:[$('rowFrom').valueAsNumber,$('rowTo').valueAsNumber]}:{})};
  }
  /** El dibujo listo para enviar: blanco y negro con un bit por punto, o tonos con cuatro. */
  function drawing(mode,scale){
    if(!valid||masked||busy)throw Error('Corregí el diseño o las medidas antes de preparar la prueba.');
    const settings={};
    for(const key of ['dia','base','height','lid','arc','mark','pitch','offset','shift','roller','spacing','axis','length','clearance','gap','passes','safety','handle','reverse','oneWay','material',...(s.step?['step','straight','narrow']:[])])settings[key]=s[key];
    if(s.handle)for(const key of ['handleTop','handleHeight','handleAngle','handleOut','handleWidth','handleThick','handleGap','head','band'])settings[key]=s[key];
    if(m.lines)return {mode,settings,zones,scale,lineas:m.units};
    const count=ink.width*m.rows;
    if(count*s.passes>6000000||m.rows*s.passes>4000)throw Error('El recorrido es demasiado largo. Reducí el marco o las pasadas, o aumentá el paso de fila.');
    const tones=Trazos.conTonos(s),data=new Uint8Array(Math.ceil(count/(tones?2:8)));
    if(tones&&count>1500000)throw Error('El diseño con tonos es demasiado grande. Reducí el marco o aumentá el paso de fila.');
    for(let row=0;row<m.rows;row++){
      const y=Math.floor((row+.5)*ink.height/m.rows);
      for(let x=0;x<ink.width;x++){
        const i=row*ink.width+x;
        const alpha=ink.data[(y*ink.width+x)*4+3];
        if(tones)data[i>>1]|=Trazos.nivel(alpha,true)<<(i%2*4);else if(alpha)data[i>>3]|=1<<(i%8);
      }
    }
    let binary='';
    for(let i=0;i<data.length;i+=8192)binary+=String.fromCharCode(...data.subarray(i,i+8192));
    return {mode,settings,zones,scale,[tones?'tonos':'bits']:btoa(binary),...(s.kind==='table'?{tabla:Trazos.tabla(s)}:{})};
  }
  function duration(seconds){
    if(seconds<90)return `${Math.max(1,Math.round(seconds))} segundos`;
    const min=Math.round(seconds/60);
    return min<60?`${min} minutos`:`${Math.floor(min/60)} h ${min%60} min`;
  }
  function review(result){
    job=result;section('reviewJob');
    const {summary:q,plan:r,origin:o}=job,emit=r.mode==='grabado',empty=['vacio','area'].includes(r.mode);
    const bounds=point=>`X ${fmt(point[0]+r.min[0])} a ${fmt(point[0]+r.max[0])} · Y ${fmt(point[1]+r.min[1])} a ${fmt(point[1]+r.max[1])} mm`;
    $('reviewName').textContent=job.name;
    $('powerSummary').textContent=`${emit?r.tabla?`Láser del ${r.minPower/10} al ${r.power/10} %, con Y de ${fmt(Math.min(...r.tabla.avances))} a ${fmt(r.feed)} mm/min.`:r.trazos?`Láser al ${r.minPower<r.power?`${r.minPower/10} a ${r.power/10}`:r.power/10} %, a ${fmt(r.superficie)} mm/min sobre la superficie.`:`Láser al ${r.minPower<r.power?`${r.minPower/10} a ${r.power/10}`:r.power/10} %, con Y a ${fmt(r.feed)} mm/min (unos ${fmt(r.feed*r.scale/10)} mm/min sobre la superficie).`:`Láser apagado, a ${fmt(r.feed)} mm/min.`} Dura al menos ${duration(job.segundos)}.`;
    $('travelSummary').textContent=`Zona de trabajo: ${bounds(o.work)}\nZona de máquina: ${bounds(o.machine)}\n${fmt(q.motionLines)} movimientos${emit?`, ${fmt(q.emittingLines)} con láser`:''}. Vuelve al punto de inicio.`;
    $('proofImage').hidden=!r.preview;
    if(r.trazos){
      const canvas=$('proofImage'),k=Math.min(8,1600/r.arc);canvas.width=Math.round(r.arc*k);canvas.height=Math.max(1,Math.round(s.mark*k));
      const c=canvas.getContext('2d');c.lineWidth=Math.max(1.5,canvas.width/260);c.lineJoin=c.lineCap='round';
      JSON.parse(r.preview).slice(r.filas[0]-1,r.filas[1]).forEach(([level,...pts])=>{
        c.globalAlpha=.35+.65*level/15;c.beginPath();for(let i=0;i<pts.length;i+=2)c.lineTo(pts[i]*k/100,pts[i+1]*k/100);c.stroke();
      });
    }else if(r.preview){
      const mask=atob(r.preview),sample=document.createElement('canvas');sample.width=r.columns;sample.height=r.rows;
      const pixels=new ImageData(r.columns,r.rows);
      for(let i=0;i<r.columns*r.rows;i++)if(mask.charCodeAt(i>>3)&(1<<(i%8)))pixels.data[i*4+3]=255;
      sample.getContext('2d').putImageData(pixels,0,0);
      const canvas=$('proofImage');canvas.width=r.columns;canvas.height=Math.round(r.dx*8);
      canvas.getContext('2d').drawImage(sample,0,0,canvas.width,canvas.height);
    }
    $('partSummary').textContent=empty?'Retirá el rodillo y cualquier pieza antes de confirmar.':`${r.material}. Marco de ${fmt(r.arc)} × ${fmt(r.dx)} mm, desde ${fmt(r.offset)} mm de la boca y ${fmt(r.angle)}°. Avance medido: ${fmt(r.scale)} mm cada 10 de Y.${r.rows?` ${r.filas[0]>1||r.filas[1]<r.rows?`${r.trazos?'Trazos':'Filas'} ${r.filas[0]} a ${r.filas[1]} de ${r.rows}`:`${r.rows} ${r.trazos?r.rows===1?'trazo':'trazos':'filas'}`}, ${r.passes===1?'1 pasada':r.passes+' pasadas'}.`:''}`;
    $('mountCheck').textContent=r.mode==='area'?'La mesa está vacía y el cabezal estaba en la esquina de X 0, Y 0 cuando encendí la máquina.':empty?'La mesa está vacía y los ejes X e Y son los de la máquina.':r.handle?'Retiré la tapa. Giré el termo a mano por todo el recorrido y la manija no toca rodillos, soportes, mesa ni cabezal.':'Retiré la tapa. Verifiqué apoyo, sujeción, giro libre, avance medido y sentido del rodillo en Y.';
    $('phoneWarning').hidden=!remote;
    $('bandCheck').hidden=!r.band;$('profileCheck').hidden=!(r.drop>0);
    $('profileText').textContent=`Medí el avance en la parte pareja y comprobé el espacio y el foco en todo el diseño. La separación aumenta hasta ${fmt(r.drop)} mm respecto de la parte pareja.`;
    $('laserChecks').hidden=!emit;for(const el of checks)el.checked=false;
    $('challenge').textContent=job.phrase;$('answer').value='';
    $('begin').textContent=emit?'Grabar con láser':'Iniciar sin láser';
    $('begin').className=emit?'danger':'primary';$('begin').disabled=true;
    message(emit?'Al confirmar, el láser se enciende.':'Al confirmar, la máquina se mueve con el láser apagado.',true);
    clearTimeout(expires);expires=setTimeout(()=>{
      if(!running&&job===result){$('begin').disabled=true;message('La revisión venció. Volvé y prepará el trabajo de nuevo.',true)}
    },Math.max(0,job.until-Date.now()));
  }
  $('prepareTest').onclick=()=>pending('Revisando límites, posición y montaje. La máquina no se mueve…',async()=>review(await request('preparar',payload())));
  $('reviewLaser').onclick=()=>pending('Comparando con la prueba. El láser sigue apagado…',async()=>{
    const table=s.kind==='table',gray=Trazos.conTonos(s)&&!table;
    if(!table&&(!$('realPower').reportValidity()||!$('realFeed').reportValidity()))throw Error('Ingresá la potencia y el avance que ya probaste.');
    if(gray&&(!$('realMin').reportValidity()||$('realMin').valueAsNumber>$('realPower').valueAsNumber))throw Error('La potencia del gris más claro no puede superar a la otra.');
    if($('restOn').checked&&(!$('restEvery').reportValidity()||!$('restFor').reportValidity()))throw Error('Revisá los minutos de trabajo y de descanso.');
    review(await request('revisar',{id:proof,...(table?{}:{power:$('realPower').valueAsNumber,feed:$('realFeed').valueAsNumber}),...(gray?{min:$('realMin').valueAsNumber}:{}),
      ...($('restOn').checked?{descanso:{cada:$('restEvery').valueAsNumber,durante:$('restFor').valueAsNumber}}:{})}));
  });
  $('repeatTest').onclick=$('cancelReview').onclick=()=>{choose()};
  const typed=id=>$(id).value.trim().toUpperCase();
  function ready(){return job&&job.until>Date.now()&&checks.every(el=>el.closest('[hidden]')||el.checked)&&typed('answer')===job.phrase}
  $('reviewJob').oninput=()=>{$('begin').disabled=!ready()};
  function end(data){
    clearTimeout(timer);running=false;Taller.poll();starting=false;stopping=false;$('hold').disabled=false;
    wake?.release().catch(()=>{});wake=null;
    const done=job?.plan.mode==='grabado',plan=job?.plan;beep(!!data.done);
    if(data.done&&data.canEngrave&&job?.id===data.id){
      proof=data.id;$('realPower').value=$('realFeed').value='';$('preset').value='';
      const table=s.kind==='table',t=table&&Trazos.tabla(s);
      $('powerFields').hidden=table;$('presetField').hidden=table||!values.length;$('tableInfo').hidden=!table;$('minField').hidden=table||!Trazos.conTonos(s);
      if(table)$('tableInfo').textContent=`La tabla ya define los valores. Potencias: ${t.potencias.join(', ')} %. Velocidades: ${t.avances.join(', ')} mm/min.`;
      section('afterTest');
      message('Prueba terminada. La máquina volvió al inicio con el láser apagado.');return;
    }
    // En práctica no hubo material: esos valores no están probados.
    engraved=done&&data.done&&!plan.tabla&&!Taller.state?.practica?{material:s.material,potencia:plan.power/10,minima:plan.minPower/10,avance:plan.feed,paso:s.pitch,pasadas:s.passes}:null;
    if(engraved){$('keepInfo').textContent=`${engraved.material}: ${engraved.potencia} % a ${fmt(engraved.avance)} mm/min, paso ${fmt(engraved.paso)} mm, ${engraved.pasadas===1?'1 pasada':engraved.pasadas+' pasadas'}.`;$('keepName').value=''}
    job=null;section('chooseTest');setup();
    const text=data.done?(done?'Grabado terminado. La máquina volvió al inicio con el láser apagado.':'Recorrido terminado. La máquina volvió al inicio con el láser apagado.'):'';
    if(text)message(text);else message(data.reason||'No se confirmó el final. Revisá la máquina.',true);
    readStatus(true).then(d=>{if(d?.reason)message(`${text} ${d.reason}`.trim(),true)}).catch(()=>{last=null;controls()});
  }
  async function watch(){
    clearTimeout(timer);if(!running)return;
    try{
      const data=await request('supervisar',{id:job?.id},{quiet:true});
      if(!running)return;
      if(!data.running&&!starting){end(data);return}
      if(data.reason)message(data.reason,true);
      if(data.running)showProgress(data);
      if(data.progress){
        const {ack,total}=data.progress;$('meter').max=total;$('meter').value=ack;
        $('received').textContent=`${Math.floor(100*ack/total)} % · ${pos(data.work)}`;
      }
    }catch{message('Sin comunicación con la PC. Usá el interruptor de la máquina.',true);if(mine())halt()}
    if(running)timer=setTimeout(watch,650);
  }
  let resting=false;
  function showProgress(d){
    const p=d.pausa,quiet=!!p?.quieta;
    $('rowLabel').textContent=d.trazos?'Trazo':'Fila';$('pauseJob').textContent=d.trazos?'Pausar al terminar el trazo':'Pausar al terminar la fila';
    $('rowLine').hidden=!d.fila;$('rowNow').textContent=d.fila?`${d.fila} de ${d.filas}${d.pasadas>1?`, pasada ${d.pasada} de ${d.pasadas}`:''}`:'';
    $('timeGone').textContent=duration(d.pasado||0);$('timeLeft').textContent=p?'En pausa':d.falta?duration(d.falta):'Terminando';
    $('pauseJob').hidden=!!p||!d.fila;$('resumeJob').hidden=!p;$('pauseInfo').hidden=!p;
    if(p)$('pauseInfo').textContent=!quiet?'Terminando lo que ya tenía en cola. Después apaga el láser y espera.':p.hasta?`Descansando para enfriar. Sigue solo en ${duration(Math.max(1,(p.hasta-Date.now())/1000))}.`:'En pausa, con el láser apagado y los motores sueltos. Si movés el termo o el cabezal, lo que sigue sale corrido.';
    if(quiet!==resting){resting=quiet;message(quiet?'Trabajo en pausa.':job?.plan.power?'Grabando. No te alejes de la máquina.':'Moviendo con el láser apagado.',true)}
  }
  const change=(id,action)=>{$(id).onclick=async()=>{$(id).disabled=true;try{showProgress(await request(action,{},{quiet:true}))}catch(e){message(e.message,true)}finally{$(id).disabled=false}}};
  change('pauseJob','pausar');change('resumeJob','seguir');
  /* Aviso sonoro */
  let audio=null;
  try{$('soundOn').checked=localStorage.getItem('phecda-sonido')!=='no'}catch{$('soundOn').checked=true}
  $('soundOn').onchange=()=>{try{localStorage.setItem('phecda-sonido',$('soundOn').checked?'si':'no')}catch{}if($('soundOn').checked){wakeAudio();beep(true)}};
  function wakeAudio(){try{audio??=new AudioContext();audio.resume()}catch{audio=null}}
  function beep(good){
    if(!audio||!$('soundOn').checked)return;
    (good?[660,880]:[330,220,330]).forEach((hz,i)=>{
      const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime+i*.28;
      o.frequency.value=hz;g.gain.setValueAtTime(.25,t);g.gain.exponentialRampToValueAtTime(.001,t+.25);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+.26);
    });
  }
  async function halt(){
    if(!running&&!moving||stopping)return;
    stopping=true;message('Parada pedida. Mirá la máquina. Ante peligro, cortá la alimentación.',true);
    try{const data=await request('detener',{},{keepalive:true,quiet:true});if(data.reason)message(data.reason,true)}
    catch{message('No se pudo confirmar la parada. Usá el interruptor de la máquina ahora.',true)}
    finally{stopping=false}
  }
  $('hold').onclick=halt;
  document.addEventListener('visibilitychange',()=>{if(document.hidden){if(mine())halt();else leaveLaser()}});
  window.addEventListener('pagehide',()=>{if(mine())halt();else leaveLaser()});
  $('begin').onclick=async e=>{
    if(!e.isTrusted||document.hidden||running||waiting||!ready())return;
    const own=job,data={id:job.id,phrase:typed('answer'),checks:Object.fromEntries(checks.map(el=>[el.name,el.checked]))};
    clearTimeout(expires);starting=true;running=true;resting=false;engraved=null;wakeAudio();section('monitor');
    for(const id of ['rowNow','timeGone','timeLeft'])$(id).textContent='';$('pauseInfo').hidden=true;$('resumeJob').hidden=$('pauseJob').hidden=true;
    $('runningName').textContent=job.name;$('meter').value=0;$('received').textContent='';
    Taller.poll();message('Última comprobación de la máquina…');$('hold').focus();
    timer=setTimeout(watch,400);
    navigator.wakeLock?.request('screen').then(l=>{if(running)wake=l;else l.release()}).catch(()=>{});
    try{
      const reply=await request('iniciar',data,{quiet:true});
      if(!reply.reason&&!stopping&&running)message(own.plan.power?'Grabando. No te alejes de la máquina.':'Moviendo con el láser apagado.',true);
    }catch(e){
      if(e.network){await halt();message('No se confirmó el inicio. Revisá la máquina y el corte de alimentación.',true)}
      else end({reason:e.message});
    }finally{starting=false}
  };

  /* Mover */
  function whole(){
    if(!$('manualFeed').reportValidity()||!Number.isInteger($('manualFeed').valueAsNumber))throw Error('Usá una velocidad entera de 100 a 10 000 mm/min.');
    return $('manualFeed').valueAsNumber;
  }
  function move(makeData){
    return pending('Moviendo el cabezal con el láser apagado…',async()=>{
      const data=makeData();job=null;proof=null;moving=true;controls();
      try{
        const result=await request('mover',data);moving=false;
        report(await readStatus(),result.unchanged?`Ya estaba en ${pos(result.work)}. No se enviaron órdenes de movimiento.`:`Listo, en ${pos(result.work)}.`);
      }catch(e){moving=false;await readStatus(true).catch(()=>{});throw e}
      finally{moving=false}
    });
  }
  for(const axis of 'XYZ')for(const [name,sign] of [['minus',-1],['plus',1]])
    $(`jog${axis}${name}`).onclick=()=>move(()=>({axis,delta:sign*Number(document.querySelector('[name=paso]:checked').value),feed:whole()}));
  $('moveTo').onclick=()=>move(()=>{
    if(!['manualX','manualY','manualZ'].every(id=>$(id).reportValidity()))throw Error('Escribí X e Y entre 0 y 400 mm. Z puede quedar vacío.');
    const data={x:$('manualX').valueAsNumber,y:$('manualY').valueAsNumber,feed:whole()};
    if($('manualZ').value!=='')data.z=$('manualZ').valueAsNumber;
    return data;
  });
  for(const b of document.querySelectorAll('[data-diagonal]'))b.onclick=()=>move(()=>{
    const [x,y]=b.dataset.diagonal.split(',').map(Number),step=Number(document.querySelector('[name=paso]:checked').value),feed=whole();
    return {x:last.work[0]+x*step,y:last.work[1]+y*step,feed};
  });
  function setOriginHere(){return pending('Fijando este punto como origen (X 0, Y 0)…',async()=>{
    const res=await request('fijar-origen');
    job=null;proof=null;report(await readStatus(),res.message);
  })}
  $('fixOriginNow').onclick=setOriginHere;
  $('setOriginBtn').onclick=setOriginHere;
  /* Programar área de trabajo real moviendo el cabezal */
  const workAreaKey='phecda-area';
  let workArea={x0:null,x1:null,y0:null,y1:null};
  try{const saved=JSON.parse(localStorage.getItem(workAreaKey)||'null');if(saved&&typeof saved==='object')workArea={...workArea,...saved}}catch{}
  const hasWorkArea=()=>['x0','x1','y0','y1'].some(k=>Number.isFinite(workArea[k]));
  const workAreaReady=()=>['x0','x1','y0','y1'].every(k=>Number.isFinite(workArea[k]))&&Math.abs(workArea.x1-workArea.x0)>=1&&Math.abs(workArea.y1-workArea.y0)>=1;
  function saveWorkArea(){
    try{localStorage.setItem(workAreaKey,JSON.stringify(workArea))}catch{}
    showWorkArea();map();controls();
  }
  function showWorkArea(){
    const f=v=>Number.isFinite(v)?fmt(v)+' mm':'—';
    const dx=Number.isFinite(workArea.x0)&&Number.isFinite(workArea.x1)?Math.abs(workArea.x1-workArea.x0):null;
    const dy=Number.isFinite(workArea.y0)&&Number.isFinite(workArea.y1)?Math.abs(workArea.y1-workArea.y0):null;
    $('workAreaInfo').textContent=`X: ${f(workArea.x0)} a ${f(workArea.x1)}${dx!==null?` (largo ${fmt(dx)} mm)`:''}\nY: ${f(workArea.y0)} a ${f(workArea.y1)}${dy!==null?` (recorrido ${fmt(dy)} mm)`:''}`+
      (workAreaReady()?'\nÁrea lista: tocá «Aplicar esta área al diseño» para encajar la imagen adentro.':'');
  }
  for(const [id,key,idx] of [['capX0','x0',0],['capX1','x1',0],['capY0','y0',1],['capY1','y1',1]])
    $(id).onclick=()=>{if(!last?.work)return;workArea[key]=+last.work[idx].toFixed(2);saveWorkArea();message(`Guardado ${id.slice(3)}: ${fmt(workArea[key])} mm.`)};
  $('clearWorkArea').onclick=()=>{workArea={x0:null,x1:null,y0:null,y1:null};saveWorkArea();message('Límites de área borrados.')};
  $('applyWorkArea').onclick=()=>{
    if(!workAreaReady()||!s||!m)return;
    const dx=Math.abs(workArea.x1-workArea.x0),dyRaw=Math.abs(workArea.y1-workArea.y0);
    const scale=$('calibration').valueAsNumber||stored()||10;
    const maxW=dyRaw*scale/10,maxH=dx;
    let mark=maxH,arcMm=maxW;
    if(imageMode()&&photos.art){
      const part=croppedPart(photos.art,photos.art.img.width,photos.art.img.height);
      const rad=s.rotation*Math.PI/180,ratio=(part.w*Math.abs(Math.cos(rad))+part.h*Math.abs(Math.sin(rad)))/Math.max(1e-6,part.w*Math.abs(Math.sin(rad))+part.h*Math.abs(Math.cos(rad)));
      if(maxW/maxH>ratio)arcMm=maxH*ratio;else mark=maxW/ratio;
    }
    const arc=Math.max(1,Math.min(360,+(arcMm/m.circ*360).toFixed(1)));
    mark=Math.max(1,Math.min(s.height,+mark.toFixed(1)));
    const sf=printableZone(),offset=Math.max(0,Math.min(s.height-mark,+(sf.centerY-mark/2).toFixed(1)));
    place({arc,mark,offset,shift:+sf.centerA.toFixed(1)});
    dialog.close();view('plan');
    $('status').textContent=`Diseño ajustado al área programada (${fmt(mark)} mm alto × ${fmt(arcMm)} mm ancho, escala ${fmt(scale)}).`;
  };
  showWorkArea();
  $('markPoint').onclick=()=>pending('Leyendo la posición…',async()=>{await request('marcar');report(await readStatus(),'Punto guardado.')});
  $('goPoint').onclick=()=>move(()=>({x:last.punto[0],y:last.punto[1],z:last.punto[2],feed:whole()}));
  /* Mapa de la mesa: X hacia la derecha, Y hacia arriba. */
  function map(){
    const c=$('areaMap'),x=c.getContext('2d'),a=area();x.clearRect(0,0,400,400);
    x.fillStyle='#edf2ef';x.fillRect(0,0,400,400);
    if(a){x.fillStyle='#fff';x.fillRect(a.min[0],400-a.max[1],a.max[0]-a.min[0],a.max[1]-a.min[1])}
    x.strokeStyle='#cedad4';x.lineWidth=1;x.beginPath();for(let i=50;i<400;i+=50){x.moveTo(i,0);x.lineTo(i,400);x.moveTo(0,i);x.lineTo(400,i)}x.stroke();
    if(workAreaReady()){
      const xMin=Math.max(0,Math.min(400,Math.min(workArea.x0,workArea.x1))),xMax=Math.max(0,Math.min(400,Math.max(workArea.x0,workArea.x1)));
      const yMin=Math.max(0,Math.min(400,Math.min(workArea.y0,workArea.y1))),yMax=Math.max(0,Math.min(400,Math.max(workArea.y0,workArea.y1)));
      x.save();x.beginPath();x.rect(0,0,400,400);x.rect(xMin,400-yMax,xMax-xMin,yMax-yMin);x.clip('evenodd');
      x.fillStyle='#a3241922';x.fillRect(0,0,400,400);x.strokeStyle='#a3241955';x.lineWidth=2;x.beginPath();
      for(let d=-400;d<800;d+=18){x.moveTo(d,400);x.lineTo(d+400,0)}x.stroke();x.restore();
      x.strokeStyle='#006552';x.lineWidth=2.5;x.strokeRect(xMin,400-yMax,xMax-xMin,yMax-yMin);
      x.fillStyle='#006552';x.font='bold 14px Segoe UI, sans-serif';x.textAlign='center';
      x.fillText(`${fmt(xMax-xMin)} × ${fmt(yMax-yMin)} mm`,(xMin+xMax)/2,Math.max(18,400-yMax-6));
    }
    if(valid&&last?.work){
      const scale=$('calibration').valueAsNumber||stored()||10,dy=m.driveArc*10/scale;
      const sx=last.work[0],sy=last.work[1];
      x.save();x.strokeStyle='#de6026';x.lineWidth=2;x.setLineDash([6,4]);
      x.strokeRect(sx,400-sy-dy,s.mark,dy);x.restore();
    }
    const dot=(p,color,ring)=>{x.beginPath();x.arc(p[0],400-p[1],ring?9:6,0,7);x.lineWidth=3;x.strokeStyle=x.fillStyle=color;ring?x.stroke():x.fill()};
    if(last?.punto)dot(last.punto,'#8b3409',true);
    if(last?.work)dot(last.work,'#006552');
    const tx=$('manualX').valueAsNumber,ty=$('manualY').valueAsNumber;
    if(Number.isFinite(tx)&&Number.isFinite(ty)){x.strokeStyle='#19312c';x.lineWidth=2;x.beginPath();x.moveTo(tx-9,400-ty);x.lineTo(tx+9,400-ty);x.moveTo(tx,391-ty);x.lineTo(tx,409-ty);x.stroke()}
  }
  function aim(u,v){
    const a=area();if(!a)return;
    $('manualX').value=+(a.min[0]+(a.max[0]-a.min[0])*u).toFixed(1);$('manualY').value=+(a.min[1]+(a.max[1]-a.min[1])*v).toFixed(1);map();
  }
  $('areaMap').onclick=e=>{
    const a=area(),r=$('areaMap').getBoundingClientRect();if(!a)return;
    const part=(n,i)=>Math.max(0,Math.min(1,(n*400-a.min[i])/(a.max[i]-a.min[i])));
    aim(part((e.clientX-r.left)/r.width,0),part(1-(e.clientY-r.top)/r.height,1));
  };
  for(const b of document.querySelectorAll('[data-corner]'))b.onclick=()=>aim(...b.dataset.corner.split(',').map(Number));
  $('manualX').oninput=$('manualY').oninput=map;
  /* Valores que ya dieron resultado */
  function presets(list){
    values=list;$('presetField').hidden=!values.length||s?.kind==='table';
    $('preset').replaceChildren(new Option('Elegí uno, o escribí los valores',''),...values.map((v,i)=>new Option(`${v.nombre}: ${v.potencia} % a ${fmt(v.avance)} mm/min`,i)));
  }
  $('preset').onchange=()=>{
    const v=values[$('preset').value];if(!v)return;
    $('realPower').value=v.potencia;$('realFeed').value=v.avance;$('realMin').value=v.minima;
    const other=[v.paso!==s.pitch&&`paso de ${fmt(v.paso)} mm`,v.pasadas!==s.passes&&`${v.pasadas} pasadas`,v.material!==s.material&&v.material.toLowerCase()].filter(Boolean);
    message(other.length?`Ojo: esos valores se probaron con ${other.join(', ')}. Este diseño es distinto.`:'Valores cargados.',other.length>0);
  };
  $('keepNo').onclick=()=>{engraved=null;$('keepValues').hidden=true};
  $('keepYes').onclick=()=>pending('Guardando los valores…',async()=>{
    const nombre=$('keepName').value.trim();
    if(!nombre){$('keepName').focus();throw Error('Poné un nombre para guardar los valores.')}
    presets((await request('valor-guardar',{...engraved,nombre})).valores);
    engraved=null;$('keepValues').hidden=true;message(`Valores guardados como «${nombre}».`);
  });
  $('restOn').onchange=()=>{$('restFields').hidden=!$('restOn').checked};
  /* Registro y G-code */
  const clock=new Intl.DateTimeFormat('es-AR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  $('readLog').onclick=()=>pending('Leyendo el registro…',async()=>{
    const {lineas}=await request('registro',{desde:0});
    $('logOut').textContent=lineas.map(l=>`${clock.format(l.t)}  ${l.texto}`).join('\n')||'Todavía no se envió ninguna orden.';
    $('logOut').hidden=$('saveLog').hidden=false;$('readLog').textContent='Actualizar el registro';$('logOut').scrollTop=$('logOut').scrollHeight;message('Registro actualizado.');
  });
  $('saveLog').onclick=()=>download('registro-phecda.txt',new Blob([$('logOut').textContent.replaceAll('\n','\r\n')],{type:'text/plain;charset=utf-8'}));
  $('gcodeBox').hidden=false;
  $('export').addEventListener('click',()=>{
    const table=s?.kind==='table';$('gcodeMsg').textContent='';
    for(const el of document.querySelectorAll('.fixedByTable'))el.hidden=table;
    if(!$('gcodeScale').value&&stored())$('gcodeScale').value=stored();
  });
  $('gcode').onclick=async()=>{
    const needed=['gcodeScale',...(s.kind==='table'?[]:['gcodePower','gcodeFeed'])];
    if(!needed.every(id=>$(id).reportValidity()))return;
    $('gcode').disabled=true;$('gcodeMsg').textContent='Calculando el recorrido…';
    try{
      const d=await request('programa',{input:drawing('barrido',$('gcodeScale').valueAsNumber),laser:s.kind==='table'?{}:{power:$('gcodePower').valueAsNumber,feed:$('gcodeFeed').valueAsNumber}});
      download('termo.nc',new Blob([d.gcode],{type:'text/plain'}));$('gcodeMsg').textContent=`Listo, ${fmt(d.lineas)} órdenes.`;
    }catch(e){$('gcodeMsg').textContent=e.message}
    finally{$('gcode').disabled=false}
  };
  $('goHomeWork').onclick=()=>move(()=>({x:0,y:0,feed:whole()}));

  /* Láser manual */
  function laserLive(percent,until){
    clearInterval(laserCountdown);laserOn=!!percent;$('laserLive').hidden=!percent;
    if(!percent)return;
    const tick=()=>{
      const left=Math.max(0,Math.ceil(((until||0)-Date.now())/1000));
      $('laserCountdown').textContent=`Encendido al ${percent} %. Se apaga solo en ${left} s.`;
      if(!left){clearInterval(laserCountdown);setTimeout(()=>{if(dialog.open&&!waiting)status()},900)}
    };
    laserCountdown=setInterval(tick,250);tick();
  }
  function leaveLaser(){if(laserOn)request('laser',{percent:0},{keepalive:true,quiet:true}).then(()=>laserLive(0)).catch(()=>{})}
  function disarm(){clearTimeout(laserExpire);armed=null;$('laserConfirm').hidden=true;$('laserStart').disabled=true}
  for(const b of document.querySelectorAll('[data-laser]'))b.onclick=()=>pending('Preparando el encendido. El láser sigue apagado…',async()=>{
    const data=await request('laser-preparar',{percent:Number(b.dataset.laser)});
    job=null;proof=null;disarm();armed=data;
    $('laserWarning').textContent=`Se va a encender al ${data.percent} %. Revisá material, extracción, protección ocular y cubierta.`;
    $('laserChallenge').textContent=data.phrase;$('laserAnswer').value='';$('laserPresent').checked=false;
    $('laserConfirm').hidden=false;$('laserPresent').focus();
    laserExpire=setTimeout(()=>{if(armed){disarm();message('Venció la confirmación. Elegí la potencia otra vez.',true)}},Math.max(0,data.until-Date.now()));
    message('El láser sigue apagado. Falta confirmar.',true);
  });
  $('laserConfirm').oninput=()=>{$('laserStart').disabled=!armed||!$('laserPresent').checked||typed('laserAnswer')!==armed.phrase};
  $('laserCancel').onclick=()=>{disarm();report(last)};
  $('laserStart').onclick=()=>pending('Encendiendo el láser…',async()=>{
    if(!armed)return;
    const data={percent:armed.percent,phrase:typed('laserAnswer')};disarm();laserOn=true;
    try{await request('laser',data)}finally{await readStatus(true)}
    Taller.poll();message('Láser encendido. No dejes de mirar la máquina.',true);
  });
  // Apagar no espera a que termine otra consulta de esta pantalla.
  async function turnOff(){
    message('Apagando el láser…',true);
    try{const data=await request('laser',{percent:0});message(data.message)}
    catch(e){message(e.message,true)}
    await readStatus(true).catch(()=>{});Taller.poll();
  }
  $('laserOff').onclick=turnOff;$('laserStop').onclick=turnOff;

  /* Máquina y recuperación */
  const action=(id,label,name)=>{$(id).onclick=()=>pending(label,async()=>{const data=await request(name);report(await readStatus(),data.message)})};
  action('hardHome','Volviendo al origen…','origen');
  action('unlockMachine','Desbloqueando la alarma…','desbloquear');
  $('readSettings').onclick=()=>pending('Leyendo los ajustes de GRBL…',async()=>{
    const {settings}=await request('ajustes');
    const labels={30:'Potencia máxima',32:'Modo láser',20:'Límites por software',22:'Retorno a origen',130:'Recorrido X',131:'Recorrido Y',132:'Recorrido Z',110:'Velocidad máxima X',111:'Velocidad máxima Y',112:'Velocidad máxima Z',100:'Pasos por mm X',101:'Pasos por mm Y',102:'Pasos por mm Z'};
    $('settingsOut').replaceChildren(...Object.entries(labels).map(([k,label])=>{
      const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=`${label} ($${k})`;dd.textContent=[20,22,32].includes(+k)?(settings[k]?'Sí':'No'):fmt(settings[k]);row.append(dt,dd);return row;
    }));
    $('settingsOut').hidden=false;message('Ajustes leídos. No se cambió ninguno.');
  });
  const recovery=()=>{$('reactivate').disabled=!$('didRestart').checked||!$('didCheck').checked};
  $('didRestart').onchange=$('didCheck').onchange=recovery;
  $('reactivate').onclick=()=>pending('Comprobando que la Phecda se haya reiniciado…',async()=>{
    const data=await request('reactivar',{restarted:true,checked:true});
    $('didRestart').checked=$('didCheck').checked=false;recovery();
    report(await readStatus(),data.message);Taller.poll();
  });
  $('fakeRestart').onclick=()=>pending('Simulando el reinicio…',async()=>{await request('practica-reiniciar');message('Reinicio simulado. Marcá las dos casillas y habilitá otra vez.')});
})();
