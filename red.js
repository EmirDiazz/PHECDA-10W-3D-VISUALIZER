'use strict';
/** Enlace con la PC del taller: código de acceso, estado, proyectos compartidos y otros equipos. */
const Taller=(()=>{
  const key=document.querySelector('meta[name=puesto]').content;
  const remote=!['127.0.0.1','localhost'].includes(location.hostname);
  const memory=kind=>{try{return window[kind]}catch{return null}};
  const read=()=>memory('sessionStorage')?.getItem('phecda-clave')||memory('localStorage')?.getItem('phecda-clave')||'';
  function keep(code,always){
    try{
      sessionStorage.setItem('phecda-clave',code);
      if(always)localStorage.setItem('phecda-clave',code);else if(!code)localStorage.removeItem('phecda-clave');
    }catch{}
  }
  const owner=(()=>{
    const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;
    return [...b].map(n=>n.toString(16).padStart(2,'0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})/,'$1-$2-$3-$4-');
  })();
  let code=remote?read():'',asking=null,state=null;

  // El QR trae el código después de «#»: esa parte no viaja por la red. Se borra de la barra enseguida.
  function fromQr(){
    const found=new URLSearchParams(location.hash.slice(1)).get('clave');
    if(!found)return;
    history.replaceState(null,'',location.pathname);
    if(remote){code=found;keep(code,false)}
  }
  fromQr();window.addEventListener('hashchange',fromQr);

  function askCode(text,tried){
    $('accessMsg').textContent=text;$('accessMsg').classList.toggle('warning',tried);
    return asking??=new Promise((resolve,reject)=>{
      const dialog=$('access');let done=false;
      $('accessCode').value='';
      $('accessForm').onsubmit=e=>{
        e.preventDefault();code=$('accessCode').value.trim();if(!code)return;
        keep(code,$('accessKeep').checked);done=true;dialog.close();
      };
      $('accessCancel').onclick=()=>dialog.close();
      dialog.onclose=()=>{asking=null;if(done)resolve();else{const e=Error('Falta el código de acceso.');e.cancelled=true;reject(e)}};
      dialog.showModal();
    });
  }
  async function send(action,data,keepalive){
    let response;
    try{
      response=await fetch('/control/'+action,{method:'POST',keepalive,redirect:'error',
        headers:{'Content-Type':'application/json','X-Puesto':key,'X-Ventana':owner,...(remote?{'X-Clave':code}:{})},body:JSON.stringify(data)});
    }catch{const e=Error('Sin respuesta de la PC del taller. Revisá que siga encendida y con la ventana del taller abierta.');e.network=true;throw e}
    const reply=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(Error(reply.error||'La PC del taller no pudo completar el pedido.'),{needCode:reply.needCode,reload:reply.reload});
    return reply;
  }
  /** `quiet` evita pedir el código: se usa en consultas automáticas y en paradas. */
  async function request(action,data={},{keepalive=false,quiet=false}={}){
    for(;;)try{return await send(action,data,keepalive)}
    catch(e){
      if(e.reload)renew();
      if(!e.needCode||quiet)throw e;
      const tried=!!code;code='';if(tried)keep('',false);
      await askCode(e.message,tried);
    }
  }

  function describe(d){
    if(!d)return ['Sin conexión con la PC','bad'];
    if(d.laser)return [`Láser encendido al ${d.laser} %`,'bad'];
    if(d.running)return [`${d.paused?'En pausa':d.name||'Trabajo en curso'} · ${d.percent} %`,'busy'];
    if(d.blocked)return ['Phecda bloqueada','bad'];
    if(d.moving)return ['Cabezal en movimiento','busy'];
    if(d.practica)return ['Práctica, sin máquina','busy'];
    if(!d.control)return ['Solo editor','idle'];
    return d.wifi?['Phecda en línea','good']:['Phecda sin conexión','idle'];
  }
  function show(){
    const [text,tone]=describe(state);
    if($('link').textContent!==text)$('link').textContent=text;
    $('link').dataset.tone=tone;$('link').hidden=false;
    $('linkPc').textContent=state?(remote?'Conectado por la red de la casa.':'Es esta misma computadora.'):'Sin respuesta. Revisá que la PC esté encendida, con la ventana del taller abierta, y que uses la wifi de la casa.';
    $('linkLaser').textContent=!state?'Sin datos.':state.practica?'Máquina simulada: nada de lo que hagas mueve la Phecda.':!state.control?'Falta el adaptador de la Phecda en la PC.':
      state.wifi?'La PC está en la wifi de la Phecda.':'Encendé la Phecda y conectá la PC a la red wifi de la máquina.';
  }
  /** Si la PC reinició el taller, esta página ya no sirve: se guarda el diseño y se recarga sola. */
  const started=document.querySelector('meta[name=arranque]').content;
  let renewing=false;
  async function renew(){
    if(renewing)return;
    if(!valid||busy){$('status').textContent='El taller se reinició. Corregí el diseño o descargá el archivo, y recargá la página.';return}
    renewing=true;await saveDraft();location.reload();
  }
  async function poll(){
    try{const r=await fetch('/estado.json',{signal:AbortSignal.timeout(6000)});state=r.ok?await r.json():null}catch{state=null}
    if(state&&state.arranque!==started)renew();
    show();document.dispatchEvent(new CustomEvent('taller:estado',{detail:state}));
  }
  poll();setInterval(()=>{if(!document.hidden)poll()},7000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});

  $('share').hidden=false;
  $('modeLabel').textContent=remote?'Conectado a la PC del taller':'PC del taller';
  $('share').onclick=async()=>{
    poll();$('connect').showModal();
    $('shareInfo').textContent='Buscando la dirección…';$('shareQr').hidden=$('shareData').hidden=true;$('shareNote').textContent='';
    try{
      const d=await request('compartir');
      if(!d.urls.length){$('shareInfo').textContent='La PC no está conectada a la red de la casa. Conectala al router por cable o wifi y volvé a abrir esta ventana.';return}
      $('shareData').hidden=false;$('shareCodeRow').hidden=!d.code;$('shareUrl').textContent=d.urls.join('\n');
      if(d.code){
        $('shareInfo').textContent='Con el equipo en la wifi de la casa, escaneá el QR. Entra con el código ya puesto.';
        $('shareCode').textContent=d.code;$('shareNote').textContent='Quien tenga el QR o el código puede mover la máquina y encender el láser. Mostralo solo a quien vaya a operarla.';
        if(d.qr){
          const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
          svg.setAttribute('viewBox',`0 0 ${d.qr.size} ${d.qr.size}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','QR para abrir el taller en otro equipo');
          path.setAttribute('d',d.qr.path);svg.append(path);$('shareQr').replaceChildren(svg);$('shareQr').hidden=false;
        }
      }else{
        $('shareInfo').textContent='Abrí esta dirección en cualquier equipo conectado a la wifi de la casa.';
        $('shareNote').textContent='El QR y el código de acceso se ven solo en la PC del taller, en esta misma ventana.';
      }
    }catch(e){$('shareInfo').textContent=e.message}
  };

  /* Proyectos guardados en la PC. */
  const when=new Intl.DateTimeFormat('es-AR',{dateStyle:'medium',timeStyle:'short'});
  const normalize=text=>text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').trim();
  let replacing=null,loading=0,loadingCopies=0,working=false;
  function filterList(id,state,empty){
    const rows=$(id).children,query=normalize($('projectFilter').value);
    let count=0;
    for(const row of rows){
      row.hidden=!normalize(row.querySelector('strong').textContent).includes(query);
      if(!row.hidden)count++;
    }
    $(state).textContent=!rows.length?empty:!count?'No hay coincidencias. Probá con otro nombre.':'';
  }
  const filterProjects=()=>filterList('sharedList','sharedState','Todavía no hay proyectos en la PC. Poné un nombre y elegí «Guardar en la PC».');
  const filterCopies=()=>filterList('copyList','copyState','Todavía no borraste ni reemplazaste proyectos.');
  $('projectFilter').addEventListener('input',()=>{
    if($('sharedList').childElementCount)filterProjects();
    if($('copyList').childElementCount)filterCopies();
  });
  function resetReplace(){
    replacing=null;$('saveShared').textContent='Guardar en la PC';$('projectChanges').replaceChildren();
  }
  function compare(d){
    const labels={dia:'Diámetro de boca',base:'Diámetro de base',height:'Alto del cuerpo',arc:'Arco',mark:'Alto del diseño',offset:'Desde la boca',shift:'Giro',pitch:'Paso de fila',passes:'Pasadas',power:'Potencia anotada'};
    const units={arc:'°',shift:'°',passes:'',power:' %'};
    $('projectChanges').replaceChildren(...d.changes.map(({key,before,after})=>{
      const li=document.createElement('li');
      li.textContent=`${labels[key]}: de ${fmt(before)} a ${fmt(after)}${units[key]??' mm'}`;
      return li;
    }));
  }
  function list({projects}){
    loading++;$('sharedRetry').hidden=true;
    $('sharedList').replaceChildren(...projects.map(p=>{
      const li=document.createElement('li'),text=document.createElement('span'),name=document.createElement('strong'),open=document.createElement('button'),del=document.createElement('button');
      name.textContent=p.name;text.append(name,when.format(p.saved));
      open.textContent='Abrir';open.setAttribute('aria-label','Abrir '+p.name);
      del.textContent='Borrar';del.setAttribute('aria-label','Borrar '+p.name);
      open.onclick=()=>work('Abriendo…',async()=>{
        const d=await request('proyecto-abrir',{name:p.name});settle();
        await applyProject({...d.project,name:d.name});update();settle();view('piece');$('projects').close();
        $('status').textContent=`Abriste ${d.name}.`;
      });
      del.onclick=()=>{
        if(del.dataset.sure)return work('Borrando…',async()=>{
          list(await request('proyecto-borrar',{name:p.name,revision:p.revision}));
          $('projectMsg').textContent=`${p.name} pasó a la papelera. Podés recuperarlo desde Proyectos.`;
          if($('recovery').open)loadCopies();
          return $('projectFilter');
        });
        del.dataset.sure='1';del.textContent='¿Borrar?';del.setAttribute('aria-label',`Confirmar: borrar ${p.name}`);
        setTimeout(()=>{delete del.dataset.sure;del.textContent='Borrar';del.setAttribute('aria-label','Borrar '+p.name)},4000);
      };
      li.append(text,open,del);return li;
    }));
    filterProjects();
  }
  async function loadCopies(){
    const token=++loadingCopies;
    $('copyList').replaceChildren();$('copyState').textContent='Buscando copias en la PC…';
    try{
      const {copies}=await request('proyecto-copias');
      if(token!==loadingCopies)return;
      $('copyList').replaceChildren(...copies.map(p=>{
        const li=document.createElement('li'),text=document.createElement('span'),name=document.createElement('strong'),button=document.createElement('button');
        const source=p.kind==='anterior'?'Versión anterior':'Papelera',date=when.format(p.saved);
        name.textContent=p.name;text.append(name,`${source} · ${date}`);
        button.textContent='Recuperar';button.setAttribute('aria-label',`Recuperar ${p.name}, ${source}, ${date}`);
        button.addEventListener('click',()=>work('Recuperando…',async()=>{
          const d=await request('proyecto-recuperar',{id:p.id});
          $('projectFilter').value='';$('recovery').open=false;
          $('projectMsg').textContent=`Recuperaste «${d.name}». El diseño abierto no cambió.`;
          await refresh();
          return [...$('sharedList').children].find(row=>row.querySelector('strong').textContent===d.name)?.querySelector('button')||$('projectFilter');
        }));
        li.append(text,button);return li;
      }));
      filterCopies();
    }catch(e){if(token===loadingCopies)$('copyState').textContent=e.message+' Cerrá y volvé a desplegar esta lista para reintentar.'}
  }
  $('recovery').addEventListener('toggle',()=>{if($('recovery').open)loadCopies();else loadingCopies++});
  async function work(label,fn){
    if(working)return;
    working=true;let focus=document.activeElement;
    resetReplace();$('projectName').readOnly=true;
    $('projectMsg').textContent=label;$('projectMsg').classList.remove('warning');
    for(const b of $('projects').querySelectorAll('button'))b.disabled=true;
    try{focus=await fn()||focus;if($('projectMsg').textContent===label)$('projectMsg').textContent=''}
    catch(e){$('projectMsg').textContent=e.message;$('projectMsg').classList.add('warning');focus=$('projectMsg')}
    finally{
      working=false;$('projectName').readOnly=false;
      for(const b of $('projects').querySelectorAll('button'))b.disabled=false;
      $('save').disabled=$('saveShared').disabled=!valid;
      if($('projects').open&&focus.isConnected)focus.focus();
    }
  }
  async function refresh(){
    const token=++loading;
    $('sharedRetry').hidden=true;$('sharedState').textContent='Cargando la lista…';$('sharedList').replaceChildren();
    try{const data=await request('proyectos');if(token===loading)list(data)}
    catch(e){if(token===loading){$('sharedState').textContent=e.message;$('sharedRetry').hidden=false}}
  }
  $('shared').hidden=$('saveShared').hidden=false;$('save').textContent='Descargar archivo';
  $('library').onclick=()=>{
    resetReplace();$('projectMsg').textContent='';$('projectMsg').classList.remove('warning');
    $('projectFilter').value='';$('recovery').open=false;$('copyList').replaceChildren();
    $('saveShared').disabled=!valid||working;$('projects').showModal();refresh();
  };
  $('sharedRetry').onclick=refresh;
  $('projectName').addEventListener('input',()=>{resetReplace();$('projectMsg').textContent=''});
  $('saveShared').onclick=()=>{
    const name=$('projectName').value.trim();
    if(!name){$('projectMsg').textContent='Escribí un nombre para guardarlo en la PC.';$('projectName').focus();return}
    const revision=replacing?.name===name?replacing.revision:undefined;
    work('Guardando…',async()=>{
      const d=await request('proyecto-guardar',{name,project:projectData(),replace:!!revision,revision});
      if(d.exists){
        replacing={name,revision:d.revision};$('saveShared').textContent='Reemplazar';
        $('projectMsg').textContent=`Ya existe «${d.name}». Cambiá el nombre o elegí «Reemplazar». Se conserva una versión anterior.`;
        compare(d);return;
      }
      $('projectName').value=d.name;$('projectFilter').value='';
      $('projectMsg').textContent=`${d.name} quedó guardado en la PC.`;
      if($('recovery').open)loadCopies();
      await refresh();
    });
  };
  return {request,remote,poll,get state(){return state}};
})();
