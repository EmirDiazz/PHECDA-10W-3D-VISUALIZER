import test from 'node:test';
import assert from 'node:assert/strict';
import {Doble} from './doble.mjs';
import {servidorLocal} from './puesto.mjs';
import {randomUUID} from 'node:crypto';
import {trayecto} from './trayecto.mjs';
import {Puesto} from './control.mjs';
import {conAdaptador,PhecdaController} from './pruebas-adaptador.mjs';

const pieza={dia:73,base:73,height:205,lid:0,arc:30,mark:2,pitch:1,offset:64,shift:0,
  roller:24,spacing:48,axis:28,length:240,clearance:165,gap:10,handle:false,reverse:false,
  passes:1,safety:2,material:'Acero recubierto'};
function trabajo(mode='marco'){
  const w=Math.round(Math.PI*pieza.dia*pieza.arc/360*8);
  const pixels=Buffer.alloc(Math.ceil(w*2/8));pixels[1]=255;pixels[2]=255;pixels[20]=255;
  return {mode,settings:{...pieza},scale:10,zones:[],bits:pixels.toString('base64')};
}
const origen={work:[0,0,0],machine:[0,18,0]};
test('ensayo en vacío, marco y barrido jamás habilitan emisión y vuelven al origen',()=>{
  for(const input of [{mode:'vacio'},trabajo(),trabajo('barrido')]){
    const {gcode}=trayecto(input,origen);
    assert.doesNotMatch(gcode,/M[34]|S[1-9]|G0\b/);
    assert.match(gcode,/G1 X0 Y0 .*S0\nM5 S0$/);
  }
});
test('el avance axial va por X y la escala medida modifica solo Y',()=>{
  const input=trabajo();input.scale=20;
  const {gcode}=trayecto(input,origen);
  assert.match(gcode,/X2 Y9\.556 /);
  assert.throws(()=>trayecto(input,origen,{power:9,feed:800}));
  const real=trayecto({...input,mode:'barrido'},origen,{power:9,feed:800});
  assert.match(real.gcode,/M4 S0/);assert.match(real.gcode,/F800 S90/);
  assert.doesNotMatch(real.gcode,/M3|G0\b/);assert.match(real.gcode,/M5 S0$/);
  assert.throws(()=>trayecto({mode:'vacio'},origen,{power:9,feed:800}));
});
test('rechaza salidas por coordenadas físicas o de trabajo, montajes no aptos y máscaras inválidas',()=>{
  for(const key of ['work','machine'])assert.throws(()=>trayecto(trabajo(),{...origen,[key]:[0,395,0]}),/área/);
  for(const changes of [{base:72},{handle:true},{gap:null},{clearance:100},{length:90},{pitch:0},{passes:1.1},{offset:205},{arc:'30\nM3'}]){
    const input=trabajo();Object.assign(input.settings,changes);assert.throws(()=>trayecto(input,origen));
  }
  for(const changes of [{scale:null},{bits:'AA=='},{gcode:'G1 X1'},{mode:'grabado'},{zones:[{kind:'rise'}]}]){
    assert.throws(()=>trayecto({...trabajo(),...changes},origen));
  }
  const zone={kind:'avoid',top:30,height:80,angle:0,span:360,amount:1};
  assert.throws(()=>trayecto({...trabajo('barrido'),zones:[zone]},origen,{power:5,feed:800}),/marca/);
});

const user='operador';
const checks={present:true,clear:true,mount:true,protection:true,exclusive:true};
const confirm=(job,emit=false)=>({id:job.id,phrase:job.phrase,checks:{...checks,...(emit?{material:true,focus:true,extraction:true,fire:true}:{})}});
const setup=()=>{const client=new Doble();return {client,desk:new Puesto(client,PhecdaController)}};
conAdaptador('el cero de trabajo no se compara con la coordenada absoluta después de G92',async()=>{
  const {client,desk}=setup();await desk.setOrigin();
  const job=await desk.prepare(user,trabajo('barrido'));
  assert.deepEqual(job.origin.work,[0,0,0]);assert.deepEqual(job.origin.machine,[0,18,0]);
  assert.deepEqual(client.sent,['G92 X0 Y0']);
  await desk.start(user,confirm(job));assert.ok((await finish(desk,job)).canEngrave);
  const review=await desk.engrave(user,{id:job.id,feed:500,power:5});
  client.offset++;await assert.rejects(desk.start(user,confirm(review,true)),/posición/);
  assert.doesNotMatch(client.sent.join('\n'),/M[34]|S[1-9]/);
});
conAdaptador('un cambio físico durante la preparación con cero fijado sigue invalidando la revisión',async()=>{
  const {client,desk}=setup();await desk.setOrigin();
  const read=client.queryStatus.bind(client);let n=0;
  client.queryStatus=()=>{if(++n===2)client.offset++;return read()};
  await assert.rejects(desk.prepare(user,trabajo()),/posición/);assert.equal(desk.pending,null);
});
conAdaptador('ir a 0,0,0 estando en cero confirma el punto sin enviar órdenes',async()=>{
  const {client,desk}=setup();client.offset=0;
  const result=await desk.manual(user,{x:0,y:0,z:0,feed:600});
  assert.equal(result.unchanged,true);assert.deepEqual(client.sent,[]);
});
conAdaptador('no acepta un origen si GRBL no confirma el nuevo cero',async()=>{
  const {client,desk}=setup();client.position=[12,1,3];client.command=async()=>({lines:['ok']});
  await assert.rejects(desk.setOrigin(),/confirmó/);assert.equal(desk.originRef,null);
});
conAdaptador('fijar X e Y desde otro punto conserva Z y la posición física',async()=>{
  const {client,desk}=setup();client.position=[12,1,3];
  const result=await desk.setOrigin();assert.deepEqual(result.work,[0,0,3]);assert.deepEqual(result.machine,[12,19,3]);
  assert.deepEqual((await desk.prepare(user,trabajo())).origin.machine,[12,19,3]);
  assert.deepEqual((await desk.manual(user,{x:0,y:0,z:0,feed:300})).machine,[12,19,0]);
});
for(const evento of ['desconexión','reinicio de GRBL'])conAdaptador(`al detectar ${evento} se descartan el origen, el punto y las confirmaciones anteriores`,async()=>{
  const {client,desk}=setup();client.position=[20,10,0];
  await desk.setOrigin();await desk.marcar();await desk.prepareLaser(user,{percent:5});
  if(evento==='desconexión')client.emit('disconnected');else client.emit('line','Grbl 1.1h');
  client.offsetX=0;client.offset=0;
  const status=await desk.status();assert.equal(status.originFixed,false);assert.equal(status.punto,null);
  assert.equal(desk.armed,null);
  assert.deepEqual((await desk.prepare(user,trabajo())).origin.machine,[0,0,0]);
  assert.deepEqual(client.sent,['G92 X0 Y0']);
});
conAdaptador('si se corta el enlace al fijar el origen no se acepta un cero de otra sesión',async()=>{
  const {client,desk}=setup(),command=client.command.bind(client);
  client.command=async line=>{const reply=await command(line);client.emit('disconnected');return reply};
  await assert.rejects(desk.setOrigin(),/enlace/);assert.equal((await desk.status()).originFixed,false);
});
conAdaptador('un corte durante la lectura del punto o la confirmación manual invalida la operación',async()=>{
  for(const op of ['marcar','preparar','confirmar','después de M5']){
    const {client,desk}=setup(),options={percent:5};
    if(op==='confirmar'||op==='después de M5')options.phrase=(await desk.prepareLaser(user,options)).phrase;
    const method=op==='después de M5'?'command':'querySettings',original=client[method].bind(client);
    client[method]=async(...args)=>{const reply=await original(...args);client.emit('disconnected');return reply};
    await assert.rejects(op==='marcar'?desk.marcar():op==='preparar'?desk.prepareLaser(user,options):desk.laser(user,options),/enlace/);
    assert.equal(desk.punto,null);assert.equal(desk.armed,null);assert.doesNotMatch(client.sent.join('\n'),/M[34]/);
  }
});
conAdaptador('leer y preparar no accionan nada; no se puede saltear la prueba ni falsificar la aceptación',async()=>{
  const {client,desk}=setup();await desk.status();
  await assert.rejects(desk.engrave(user,{id:'no',power:2,feed:500}));
  const job=await desk.prepare(user,trabajo());assert.equal(job.summary.emittingLines,0);
  await assert.rejects(desk.start('otro',confirm(job)));
  await assert.rejects(desk.start(user,{...confirm(job),checks:{}}));
  await assert.rejects(desk.start(user,{...confirm(job),phrase:'no'}));
  assert.deepEqual(client.sent,[]);
});
conAdaptador('sin M5, sin modo láser, sin coordenadas o con una alarma no se prepara',async()=>{
  for(const change of [c=>c.modal.laser='M4',c=>c.state='Alarm',c=>c.settings[32]=0,c=>c.settings[30]=2000,c=>c.position=[null,0,0],c=>c.settings[13]=1,c=>c.modal.tokens=[]]){
    const {client,desk}=setup();change(client);await assert.rejects(desk.prepare(user,trabajo()));assert.deepEqual(client.sent,[]);
  }
});
conAdaptador('un cambio de origen o calibración entre revisión e inicio invalida el trabajo',async()=>{
  for(const change of [c=>c.offset++,c=>c.settings[101]++,c=>c.position[1]++]){
    const {client,desk}=setup();const job=await desk.prepare(user,trabajo());change(client);
    await assert.rejects(desk.start(user,confirm(job)));assert.deepEqual(client.sent,[]);
  }
});

async function finish(desk,job){
  const deadline=Date.now()+4000;
  while(desk.running&&Date.now()<deadline){desk.progress(user,job.id);await new Promise(r=>setTimeout(r,50))}
  assert.equal(desk.running,false);
  return desk.progress(user,job.id);
}
conAdaptador('GRBL puede omitir Ov en 15 lecturas; una corrección o su ausencia total bloquea el inicio',async()=>{
  for(const report of ['100,100,100','100,100,150','']){
    const {client,desk}=setup();const job=await desk.prepare(user,{mode:'vacio'});
    let count=0;const read=client.queryStatus.bind(client);
    client.queryStatus=async()=>({...await read(),raw:++count<16||!report?'<Idle>':`<Idle|Ov:${report}>`});
    if(report==='100,100,100'){
      await desk.start(user,confirm(job));assert.equal((await finish(desk,job)).done,true);
    }else{await assert.rejects(desk.start(user,confirm(job)));assert.deepEqual(client.sent,[])}
  }
});
conAdaptador('prueba, segunda revisión y grabado de un solo uso con el controlador real sobre un doble',async()=>{
  const {client,desk}=setup(),job=await desk.prepare(user,trabajo('barrido'));
  await desk.start(user,confirm(job));const proof=await finish(desk,job);
  assert.ok(proof.canEngrave);assert.doesNotMatch(client.sent.join('\n'),/M[34]|S[1-9]/);
  await assert.rejects(desk.start(user,confirm(job)));
  await assert.rejects(desk.engrave('otro',{id:job.id,feed:500,power:1}));
  const real=await desk.engrave(user,{id:job.id,feed:500,power:1});
  await assert.rejects(desk.start(user,confirm(real)));
  const moves=()=>client.sent.filter(l=>l.startsWith('G1 ')).map(l=>l.split(' F')[0]);
  const dry=moves();client.sent=[];await desk.start(user,confirm(real,true));const end=await finish(desk,real);
  assert.ok(end.done&&!end.canEngrave);assert.deepEqual(moves(),dry);assert.equal(client.sent.at(-1),'M5');
  assert.ok(client.sent.some(l=>l.endsWith(' S10')));assert.equal(real.summary.maxPower,10);
  await assert.rejects(desk.engrave(user,{id:job.id,feed:500,power:1}));
});
conAdaptador('detener impide el envío de líneas pendientes; perder supervisión, reiniciar o desconectar también',async()=>{
  for(const cancel of [({desk})=>desk.stop(),({desk})=>{desk.lastBeat=0;return desk.monitor()},({client})=>client.emit('disconnected'),({client})=>client.emit('line','ALARM:1')]){
    const ctx=setup(),{client,desk}=ctx,job=await desk.prepare(user,trabajo());
    let release;client.pause=new Promise(r=>{release=r});
    await desk.start(user,confirm(job));await assert.rejects(desk.prepare(user,trabajo()));await cancel(ctx);
    release();const end=await finish(desk,job);assert.ok(end.reason&&!end.done&&!end.canEngrave);
    assert.equal(client.sent.at(-1),'!');assert.equal(client.sent.filter(l=>l.startsWith('G1 ')).length,0);
    await assert.rejects(desk.prepare(user,trabajo()));
  }
});
conAdaptador('el servidor rechaza otros orígenes, accesos sin llave y órdenes libres',async t=>{
  const {desk,client}=setup(),server=servidorLocal(desk);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port,html=await (await fetch(url)).text();
  const key=html.match(/name="puesto" content="([\da-f-]+)"/)[1];
  const api=(action,data,overrides={})=>fetch(url+'/control/'+action,{method:'POST',headers:{origin:url,
    'content-type':'application/json','x-puesto':key,'x-ventana':randomUUID(),...overrides},body:JSON.stringify(data)});
  assert.equal((await fetch(url+'/control/estado')).status,404);
  assert.equal((await fetch(url+'/control.mjs')).status,404);
  assert.equal((await api('comando',{gcode:'M3'})).status,403);
  for(const change of [{origin:'http://192.0.2.10:8787'},{origin:'null'},{'x-puesto':''},{'content-type':'text/plain'},{'sec-fetch-site':'cross-site'}]){
    assert.equal((await api('preparar',trabajo(),change)).status,403);
  }
  assert.equal((await api('preparar',{mode:'vacio',gcode:'M4'})).status,409);
  assert.equal((await api('estado',{})).status,200);
  assert.equal((await api('mover',{axis:'X',delta:10,feed:600},{origin:'http://192.0.2.10:8787'})).status,403);
  const moved=await (await api('mover',{axis:'Y',delta:5,feed:600})).json();
  assert.deepEqual(moved.work,[0,5,0]);assert.equal(moved.laser,'M5');
  assert.doesNotMatch(client.sent.join('\n'),/M[34]|S[1-9]/);
  const job=await (await api('preparar',trabajo())).json();assert.equal(job.summary.emittingLines,0);
  const sentBefore=client.sent.length;assert.equal((await api('iniciar',confirm(job))).status,409);assert.equal(client.sent.length,sentBefore);
});
conAdaptador('invalidar o vencer la revisión impide iniciarla; la mesa vacía nunca habilita grabado',async()=>{
  const {desk}=setup();
  let job=await desk.prepare(user,trabajo());desk.discard(user);await assert.rejects(desk.start(user,confirm(job)));
  job=await desk.prepare(user,trabajo());desk.pending.until=0;await assert.rejects(desk.start(user,confirm(job)));
  job=await desk.prepare(user,{mode:'vacio'});await desk.start(user,confirm(job));
  assert.equal((await finish(desk,job)).canEngrave,false);
  await assert.rejects(desk.engrave(user,{id:job.id,power:10,feed:1000}));
});
conAdaptador('al detener durante la comprobación ya no sale el primer movimiento',async()=>{
  const {desk,client}=setup();const job=await desk.prepare(user,trabajo());
  const read=client.querySettings.bind(client);client.querySettings=async()=>{await desk.stop();return read()};
  await assert.rejects(desk.start(user,confirm(job)));assert.deepEqual(client.sent,[]);
});
conAdaptador('una desconexión entre la prueba y el grabado invalida el permiso y las revisiones pendientes',async()=>{
  const {desk,client}=setup(),job=await desk.prepare(user,trabajo('barrido'));
  await desk.start(user,confirm(job));await finish(desk,job);
  const emit=await desk.engrave(user,{id:job.id,feed:800,power:2});
  client.emit('disconnected');
  assert.equal(desk.pending,null);assert.equal(desk.receipt,null);
  await assert.rejects(desk.start(user,confirm(emit,true)));
});
conAdaptador('el contorno no sirve como ensayo del grabado y cambiar el sentido del motor invalida el barrido',async()=>{
  const {client,desk}=setup();
  const frame=await desk.prepare(user,trabajo('marco'));
  await desk.start(user,confirm(frame));assert.equal((await finish(desk,frame)).canEngrave,false);
  await assert.rejects(desk.engrave(user,{id:frame.id,power:1,feed:500}));
  const job=await desk.prepare(user,trabajo('barrido'));
  await desk.start(user,confirm(job));await finish(desk,job);client.settings[3]=2;
  await assert.rejects(desk.engrave(user,{id:job.id,power:1,feed:500}),/configuración/);
  assert.doesNotMatch(client.sent.join('\n'),/M[34]|S[1-9]/);
});
test('el resumen devuelve las filas a marcar filtradas por las exclusiones',()=>{
  const input=trabajo('barrido');input.zones=[{kind:'avoid',top:64,height:.8,angle:0,span:360,amount:1}];input.settings.safety=0;
  const dry=trayecto(input,origen),real=trayecto(input,origen,{power:5,feed:500});
  const proof=Buffer.from(dry.preview,'base64');
  assert.equal(proof[1],0);assert.equal(proof[20],255);assert.equal(dry.preview,real.preview);
});

conAdaptador('el movimiento manual sin láser envía solo M5 S0 y G1 con velocidad, respeta 0..400 y permite destino exacto',async()=>{
  const {client,desk}=setup();
  const a=await desk.manual(user,{axis:'X',delta:10,feed:600});
  assert.deepEqual(a.work,[10,0,0]);assert.equal(a.laser,'M5');assert.equal(a.spindle,0);
  assert.ok(client.sent.every(l=>/^(G21|G90|G54|M5 S0|G1 X[\d.]+ Y[\d.]+ F\d+)$/.test(l)));
  assert.ok(client.sent.includes('G1 X10.000 Y0.000 F600'));
  const b=await desk.manual(user,{x:20,y:30,feed:500});
  assert.deepEqual(b.work,[20,30,0]);assert.deepEqual(b.machine,[20,48,0]);
  assert.ok(client.sent.includes('G1 X20.000 Y30.000 F500'));
  const before=client.sent.length;
  assert.equal((await desk.manual(user,{x:20,y:30,feed:600})).unchanged,true);
  for(const data of [{axis:'X',delta:-25,feed:600},{x:401,y:0,feed:600},{x:20,y:-1,feed:600},{axis:'X',delta:0,feed:600},{axis:'X',delta:10,feed:50},{axis:'X',delta:10,feed:10001},{axis:'X',delta:10,feed:600.5},{axis:'W',delta:10,feed:600},{axis:'X',delta:101,feed:600},{axis:'X',delta:10,feed:600,extra:1}]){
    await assert.rejects(desk.manual(user,data));
  }
  assert.equal(client.sent.length,before);
  const back=await desk.manual(user,{axis:'X',delta:-10,feed:600});
  assert.deepEqual(back.work,[10,30,0]);
});
conAdaptador('mover manualmente invalida la prueba y la revisión de grabado pendientes',async()=>{
  const {client,desk}=setup(),proof=await desk.prepare(user,trabajo('barrido'));
  await desk.start(user,confirm(proof));await finish(desk,proof);
  const review=await desk.engrave(user,{id:proof.id,feed:800,power:2});
  assert.ok(desk.pending&&desk.receipt);
  await desk.manual(user,{axis:'X',delta:1,feed:600});
  assert.equal(desk.pending,null);assert.equal(desk.receipt,null);
  await assert.rejects(desk.start(user,confirm(review,true)));
  assert.doesNotMatch(client.sent.join('\n'),/M[34]|S[1-9]/);
});
conAdaptador('si el movimiento manual no confirma el destino con láser apagado, bloquea el puesto',async()=>{
  const {client,desk}=setup(),command=client.command.bind(client);
  client.command=async line=>line.startsWith('G1 ')?{lines:['ok']}:command(line);
  await assert.rejects(desk.manual(user,{axis:'X',delta:5,feed:600}),/No se confirmó el destino/);
  assert.ok(desk.blocked);
  await assert.rejects(desk.manual(user,{axis:'X',delta:5,feed:600}),/No se confirmó el destino/);
  await assert.rejects(desk.prepare(user,{mode:'vacio'}));
});

conAdaptador('el movimiento manual en Z respeta $132 y el destino exacto incluye Z',async()=>{
  const {client,desk}=setup();
  const a=await desk.manual(user,{axis:'Z',delta:10,feed:300});
  assert.deepEqual(a.work,[0,0,10]);assert.ok(client.sent.includes('G1 X0.000 Y0.000 Z10.000 F300'));
  const before=client.sent.length;
  for(const data of [{axis:'Z',delta:41,feed:300},{axis:'Z',delta:-11,feed:300},{x:5,y:5,z:51,feed:600},{x:5,y:5,z:-1,feed:600}]){
    await assert.rejects(desk.manual(user,data),/Z: 0 a 50/);
  }
  assert.equal(client.sent.length,before);
  const b=await desk.manual(user,{x:5,y:5,z:20,feed:600});
  assert.deepEqual(b.work,[5,5,20]);assert.deepEqual(b.machine,[5,23,20]);
  assert.ok(client.sent.includes('G1 X5.000 Y5.000 Z20.000 F600'));
  const c=await desk.manual(user,{x:6,y:6,feed:600});
  assert.deepEqual(c.work,[6,6,20]);assert.ok(client.sent.includes('G1 X6.000 Y6.000 F600'));
});

conAdaptador('el láser manual exige frase, solo permite 5/25/50/100 %, bloquea otras órdenes y se apaga con M5',async()=>{
  const {client,desk}=setup();
  for(const percent of [1,10,33,null,'25'])await assert.rejects(desk.prepareLaser(user,{percent}));
  const a=await desk.prepareLaser(user,{percent:25});
  assert.equal(a.power,250);assert.match(a.phrase,/^ENCENDER \d{4}$/);
  assert.equal(client.sent.length,0);
  for(const data of [{percent:25,phrase:'mal'},{percent:50,phrase:a.phrase},{percent:25}]){
    await assert.rejects(desk.laser(user,data));
  }
  await assert.rejects(desk.laser('otro',{percent:25,phrase:a.phrase}));
  assert.equal(client.sent.length,0);
  const on=await desk.laser(user,{percent:25,phrase:a.phrase});
  assert.equal(on.power,250);assert.equal(client.spindle,250);
  assert.deepEqual(client.sent,['M5 S0','M3 S250']);
  await assert.rejects(desk.manual(user,{axis:'X',delta:1,feed:600}),/encendido manual/);
  await assert.rejects(desk.prepare(user,{mode:'vacio'}),/encendido manual/);
  await assert.rejects(desk.prepareLaser(user,{percent:25}),/encendido manual/);
  const off=await desk.laser(user,{percent:0});
  assert.match(off.message,/apagado/i);assert.equal(client.spindle,0);
  assert.equal(client.sent.at(-1),'M5 S0');assert.equal(desk.laserActive,null);
  await assert.rejects(desk.laser(user,{percent:25,phrase:a.phrase}));
});

conAdaptador('el encendido manual se apaga solo al vencer, al fallar la confirmación bloquea y una clave vieja no sirve',async()=>{
  {
    const {client,desk}=setup();desk.laserMs=60;
    const a=await desk.prepareLaser(user,{percent:5});
    await desk.laser(user,{percent:5,phrase:a.phrase});
    assert.equal(client.spindle,50);
    await new Promise(r=>setTimeout(r,220));
    assert.equal(client.spindle,0);assert.equal(client.sent.at(-1),'M5 S0');assert.equal(desk.laserActive,null);
  }
  {
    const {client,desk}=setup(),command=client.command.bind(client);
    client.command=async line=>line.startsWith('M3 ')?{lines:['ok']}:command(line);
    const a=await desk.prepareLaser(user,{percent:5});
    await assert.rejects(desk.laser(user,{percent:5,phrase:a.phrase}),/no confirmó la potencia/);
    assert.ok(desk.blocked);assert.equal(client.spindle,0);assert.equal(client.sent.at(-1),'M5 S0');
  }
  {
    const {client,desk}=setup();const a=await desk.prepareLaser(user,{percent:5});
    desk.armed.until=0;await assert.rejects(desk.laser(user,{percent:5,phrase:a.phrase}));assert.equal(client.sent.length,0);
  }
});

conAdaptador('ajustes de solo lectura, desbloqueo únicamente en alarma y retorno a origen solo si está habilitado',async()=>{
  const {client,desk}=setup();
  const cfg=await desk.readSettings();
  assert.equal(cfg.settings[132],50);assert.equal(cfg.homing,false);assert.equal(client.sent.length,0);
  await assert.rejects(desk.unlock(user),/no está en alarma/);
  await assert.rejects(desk.home(user),/\$22=0/);
  assert.equal(client.sent.length,0);
  client.state='Alarm';
  await desk.unlock(user);
  assert.equal(client.state,'Idle');assert.deepEqual(client.sent,['$X']);
  client.settings[22]=1;
  await desk.home(user);
  assert.deepEqual(client.sent,['$X','$H']);
  assert.equal(client.sent.some(l=>/^\$20=|\$22=/.test(l)),false);
});

conAdaptador('el puesto en LAN exige el código de acceso, no lo publica y mantiene el control local sin código',async t=>{
  // Otra dirección de loopback simula la LAN sin publicar el puesto en la red real.
  const red={address:'127.0.0.2',netmask:'255.0.0.0'};
  const {desk,client}=setup(),lan=red.address,code=randomUUID();
  const opciones={redes:()=>[red],accessCode:code,compartir:isLocal=>isLocal?{code}:{}};
  const server=servidorLocal(desk,opciones);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,lan,resolve)});t.after(()=>server.close());
  const url=`http://${lan}:${server.address().port}`;
  const html=await (await fetch(url)).text();
  assert.ok(html.includes('Mover el cabezal'));assert.ok(!html.includes(code));
  const key=html.match(/name="puesto" content="([\da-f-]+)"/)[1];
  const call=(action,data,headers={})=>fetch(url+'/control/'+action,{method:'POST',headers:{origin:url,
    'content-type':'application/json','x-puesto':key,'x-ventana':randomUUID(),...headers},body:JSON.stringify(data)});
  const denied=await call('estado',{});
  assert.equal(denied.status,403);assert.equal((await denied.json()).needCode,true);
  assert.equal((await call('estado',{}, {'x-clave':'INCORRECTO'})).status,403);
  assert.equal((await call('mover',{axis:'X',delta:10,feed:600},{'x-clave':'INCORRECTO'})).status,403);
  assert.equal((await call('laser',{percent:25,phrase:'x'},{'x-clave':'INCORRECTO'})).status,403);
  assert.equal(client.sent.length,0);
  const ok=await call('estado',{}, {'x-clave':code});
  assert.equal(ok.status,200);
  assert.equal((await (await call('compartir',{}, {'x-clave':code})).json()).code,undefined);
  const move=await call('mover',{axis:'X',delta:10,feed:600},{'x-clave':code});
  assert.equal(move.status,200);assert.deepEqual((await move.json()).work,[10,0,0]);
  assert.equal((await call('mover',{axis:'X',delta:10,feed:600},{'x-clave':code,'origin':'http://192.0.2.10:8787'})).status,403);
  assert.equal((await call('mover',{axis:'X',delta:10,feed:600},{'x-clave':code,'x-puesto':''})).status,403);
  const sinCodigo=servidorLocal(desk,{redes:()=>[red]});
  await new Promise(resolve=>sinCodigo.listen(0,lan,resolve));t.after(()=>sinCodigo.close());
  assert.equal((await fetch(`http://${lan}:${sinCodigo.address().port}/`)).status,403);
  const ajena=servidorLocal(desk,{redes:()=>[{address:'10.9.9.9',netmask:'255.255.255.0'}],accessCode:code});
  await new Promise(resolve=>ajena.listen(0,lan,resolve));t.after(()=>ajena.close());
  assert.equal((await fetch(`http://${lan}:${ajena.address().port}/`)).status,403);
  for(let i=0;i<8;i++)await call('estado',{}, {'x-clave':'OTRO-CODIGO'});
  assert.equal((await call('estado',{}, {'x-clave':code})).status,429);
  const localServer=servidorLocal(desk,opciones);
  await new Promise((resolve,reject)=>{localServer.once('error',reject);localServer.listen(0,'127.0.0.1',resolve)});t.after(()=>localServer.close());
  const localUrl=`http://127.0.0.1:${localServer.address().port}`;
  const localHtml=await (await fetch(localUrl)).text(),localKey=localHtml.match(/name="puesto" content="([\da-f-]+)"/)[1];
  const localCall=action=>fetch(localUrl+'/control/'+action,{method:'POST',headers:{origin:localUrl,'content-type':'application/json','x-puesto':localKey,'x-ventana':randomUUID()},body:'{}'});
  assert.equal((await localCall('estado')).status,200);
  assert.equal((await (await localCall('compartir')).json()).code,code);
});
conAdaptador('un aviso tardío no reactiva la supervisión y las posiciones fuera del marco cortan el trabajo',async()=>{
  for(const scenario of ['tarde','fuera','potencia']){
    const {client,desk}=setup();const job=await desk.prepare(user,trabajo());
    let resume;client.pause=new Promise(r=>{resume=r});
    await desk.start(user,confirm(job));
    if(scenario==='tarde'){
      desk.lastBeat=Date.now()-4000;desk.progress(user,job.id);await desk.monitor();
    }else{
      const read=client.queryStatus.bind(client);
      if(scenario==='fuera')client.position[0]=99;
      if(scenario==='potencia')client.queryStatus=async()=>({...await read(),spindle:33});
      await new Promise(r=>setTimeout(r,600));
    }
    resume();const end=await finish(desk,job);
    assert.ok(end.reason&&!end.done,scenario);assert.ok(client.sent.includes('!'));
  }
});
