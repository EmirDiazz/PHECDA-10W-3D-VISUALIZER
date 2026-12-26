import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Puesto} from './control.mjs';
import {conAdaptador,PhecdaController} from './pruebas-adaptador.mjs';
import {servidorLocal} from './puesto.mjs';
import {Simulada} from './practica.mjs';
import {redesDeCasa,enlaceLaser,mismaRed,respuestaMdns} from './red.mjs';
import {Almacen,nombreValido} from './almacen.mjs';
import {trayecto} from './trayecto.mjs';
import {qr,qrTrazo} from './qr.mjs';

const pausa=ms=>new Promise(r=>setTimeout(r,ms));
const user='operador';
const setup=ritmo=>{const client=new Simulada({ritmo});return {client,desk:new Puesto(client,PhecdaController)}};

conAdaptador('el movimiento manual espera a que el cabezal llegue, aunque GRBL conteste «ok» antes',async()=>{
  const {client,desk}=setup(4);
  const moved=desk.manual(user,{axis:'X',delta:20,feed:2000});
  for(let i=0;i<200&&!desk.moving;i++)await pausa(5);
  const other=await desk.status();assert.ok(other.busy&&other.moving);
  assert.deepEqual((await moved).work,[20,0,0]);
  assert.equal(desk.blocked,'');assert.ok(!client.sent.includes('!'));
});
conAdaptador('parar durante un movimiento manual lo corta y bloquea; reactivar exige el reinicio y la confirmación',async()=>{
  const {client,desk}=setup(1),moved=assert.rejects(desk.manual(user,{axis:'X',delta:50,feed:600}),/Se pidió la parada/);
  await pausa(200);await desk.stop();await moved;
  assert.ok(client.sent.includes('!'));assert.ok(client.position[0]<50);
  const all={restarted:true,checked:true};
  await assert.rejects(desk.reactivar({restarted:true}),/Confirmá/);
  await assert.rejects(desk.reactivar(all),/no se detectó el reinicio/);
  client.state='Hold:0';desk.channel.caida=true;
  await assert.rejects(desk.reactivar(all));assert.ok(desk.blocked);
  client.reiniciar();await desk.reactivar(all);
  assert.equal(desk.blocked,'');
  assert.deepEqual((await desk.manual(user,{axis:'X',delta:1,feed:3000})).work,[1,0,0]);
});
conAdaptador('el láser manual se apaga a tiempo aunque otros dispositivos consulten sin parar',async()=>{
  const {client,desk}=setup(1);desk.laserMs=150;
  const a=await desk.prepareLaser(user,{percent:5});await desk.laser(user,{percent:5,phrase:a.phrase});
  assert.equal(client.potencia,50);
  const poll=setInterval(()=>desk.status().catch(()=>{}),4);
  await pausa(900);clearInterval(poll);
  assert.equal(client.modo,'M5');assert.equal(client.potencia,0);assert.equal(desk.laserActive,null);
});
conAdaptador('si el apagado no se confirma, reintenta, pide parada y bloquea',async()=>{
  const {client,desk}=setup(1),command=client.command.bind(client);
  const a=await desk.prepareLaser(user,{percent:5});await desk.laser(user,{percent:5,phrase:a.phrase});
  let tries=0;client.command=async line=>{if(line==='M5 S0'){tries++;return {lines:['ok']}}return command(line)};
  await assert.rejects(desk.laser(user,{percent:0}),/interruptor físico/);
  clearTimeout(desk.laserTimer);
  assert.equal(tries,3);assert.equal(client.sent.at(-1),'!');assert.ok(desk.blocked);
});
conAdaptador('varios dispositivos comparten una misma lectura de estado',async()=>{
  const {client,desk}=setup(1);let reads=0;const query=client.queryStatus.bind(client);
  client.queryStatus=()=>{reads++;return query()};
  const all=await Promise.all([desk.status(),desk.status(),desk.status()]);
  assert.equal(reads,1);assert.ok(all.every(s=>s.state==='Idle'));
});
conAdaptador('una prueba completa funciona con tiempos de movimiento reales',async()=>{
  const {desk}=setup(20),job=await desk.prepare(user,{mode:'vacio'});
  await desk.start(user,{id:job.id,phrase:job.phrase,checks:{present:true,clear:true,mount:true,protection:true,exclusive:true}});
  const limit=Date.now()+6000;let state;
  do{state=desk.progress(user,job.id);await pausa(50)}while(state.running&&Date.now()<limit);
  assert.ok(desk.progress(user,job.id).done);assert.equal(desk.resumen().running,false);
});
test('la velocidad de prueba solo admite tres valores y nunca enciende el láser',()=>{
  const s={dia:73,base:73,height:205,lid:0,arc:30,mark:2,pitch:1,offset:64,shift:0,roller:24,spacing:48,axis:28,length:240,clearance:165,gap:10,handle:false,reverse:false,passes:1,safety:2,material:'Acero recubierto'};
  const bits=Buffer.alloc(Math.ceil(Math.round(Math.PI*73*30/360*8)*2/8),255).toString('base64');
  const input={mode:'barrido',settings:s,scale:10,zones:[],bits},origin={work:[0,0,0],machine:[0,18,0]};
  const {gcode}=trayecto({...input,speed:2400},origin);
  assert.match(gcode,/F2400 S0/);assert.doesNotMatch(gcode,/M[34]|S[1-9]/);
  assert.match(trayecto(input,origin).gcode,/F600 /);
  for(const speed of [0,601,10000,'600'])assert.throws(()=>trayecto({...input,speed},origin));
});

const ip=(address,netmask='255.255.255.0',internal=false)=>[{family:'IPv4',address,netmask,internal}];
test('detecta la red de la casa sin depender del nombre del adaptador ni exponer la wifi del láser',()=>{
  const nets={'Wi-Fi 9':ip('10.0.0.8'),'Ethernet':ip('192.168.0.20'),'Wi-Fi 2':ip('192.168.4.2'),'vEthernet (WSL)':ip('172.20.0.1'),
    'Wi-Fi 4':ip('169.254.1.1'),Loopback:ip('127.0.0.1','255.0.0.0',true),Publica:ip('203.0.113.10')};
  assert.deepEqual(redesDeCasa(nets).map(r=>r.address),['10.0.0.8','192.168.0.20']);
  assert.equal(enlaceLaser(nets),true);assert.equal(enlaceLaser({Ethernet:ip('192.168.0.20')}),false);
  const red={address:'192.168.0.20',netmask:'255.255.255.0'};
  assert.ok(mismaRed('192.168.0.99',red));
  for(const other of ['192.168.1.99','198.51.100.8','::1',''])assert.equal(mismaRed(other,red),false);
});
test('responde solo por phecda.local',()=>{
  const ask=name=>Buffer.concat([Buffer.from([0,7,0,0,0,1,0,0,0,0,0,0]),...name.split('.').map(p=>Buffer.concat([Buffer.from([p.length]),Buffer.from(p)])),Buffer.from([0,0,1,0,1])]);
  const reply=respuestaMdns(ask('Phecda.local'),'192.168.0.20');
  assert.deepEqual([...reply.subarray(-4)],[192,168,0,20]);assert.equal(reply.readUInt16BE(2),0x8400);
  assert.equal(respuestaMdns(ask('otra.local'),'192.168.0.20'),null);
  assert.equal(respuestaMdns(reply,'192.168.0.20'),null);assert.equal(respuestaMdns(Buffer.from([1,2]),'192.168.0.20'),null);
});
test('el QR tiene el tamaño y los buscadores correctos',()=>{
  const m=qr('http://192.0.2.10:8787/#clave=EJEMPLO1');
  assert.equal(m.length,29);assert.deepEqual(m[0].slice(0,8),[1,1,1,1,1,1,1,0]);assert.ok(m.flat().every(v=>v===0||v===1));
  assert.equal(qrTrazo(m).size,37);assert.throws(()=>qr('x'.repeat(107)),/larga/);
});
test('sin adaptador se sirve el editor, pero no archivos privados ni el panel de control',async t=>{
  const server=servidorLocal(null);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  t.after(()=>server.close());
  const url=`http://127.0.0.1:${server.address().port}`;
  const html=await (await fetch(url)).text();
  assert.match(html,/src="editor\.js"/);
  assert.doesNotMatch(html,/src="operador\.js"|[A-Z]+_[A-Z]+\d{4,}/);
  assert.equal((await (await fetch(url+'/estado.json')).json()).control,false);
  for(const path of ['/acceso-red.txt','/proyectos/valores.json','/respaldos/','/.git/config','/.env','/operador.js']){
    assert.equal((await fetch(url+path)).status,404,path);
  }
});
test('los proyectos quedan dentro de su carpeta, no se pisan sin permiso y borrar es recuperable',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'phecda-'));t.after(()=>rm(dir,{recursive:true}));
  const store=new Almacen(join(dir,'proyectos')),project={version:5,settings:{dia:73},zones:[]};
  assert.deepEqual(await store.lista(),{projects:[]});
  const {name}=await store.guardar({name:'../../Ñandú: termo',project});
  assert.equal(name,'Ñandú termo');assert.deepEqual(await readdir(dir),['proyectos']);
  const conflicto=await store.guardar({name,project});
  assert.equal(conflicto.exists,true);
  await store.guardar({name,project:{...project,settings:{dia:80}},replace:true,revision:conflicto.revision});
  assert.equal((await store.abrir({name})).project.settings.dia,80);
  await assert.rejects(store.guardar({name:'x',project:{version:9}}));
  for(const bad of ['','../..',null])assert.throws(()=>nombreValido(bad));
  assert.equal(nombreValido('CON'),'CON termo');
  assert.deepEqual(await store.borrar({name}),{projects:[]});
  assert.equal((await readdir(join(dir,'proyectos','papelera'))).length,1);
  await assert.rejects(store.abrir({name}),/ya no está/);
});

async function biblioteca(t){
  const dir=await mkdtemp(join(tmpdir(),'phecda-'));
  t.after(()=>rm(dir,{recursive:true}));
  return new Almacen(dir);
}
const perfil={nombre:'Mate',material:'Acero',potencia:20,minima:5,avance:600,paso:.2,pasadas:1};
test('guardados simultáneos conservan todos los perfiles y un único proyecto sin reemplazar',async t=>{
  const store=await biblioteca(t),ids=[1,2,3,4];
  const replies=await Promise.all(ids.map(dia=>store.guardar({name:'Viaje',project:{version:8,settings:{dia}}})));
  assert.equal(replies.filter(r=>r.exists).length,3);
  assert.equal((await store.abrir({name:'Viaje'})).project.settings.dia,1);
  await Promise.all(ids.map(n=>store.guardarValor({...perfil,nombre:'Mate '+n})));
  assert.equal((await store.valores()).valores.length,4);
});
test('un archivo de perfiles ilegible no se sobrescribe ni bloquea el guardado posterior',async t=>{
  const store=await biblioteca(t),file=join(store.carpeta,'valores.json');
  for(const bad of ['[{',JSON.stringify([perfil,{}])]){
    await writeFile(file,bad);
    await assert.rejects(store.guardarValor(perfil),/valores/);
    await assert.rejects(store.borrarValor(perfil),/valores/);
    assert.equal(await readFile(file,'utf8'),bad);
  }
  await writeFile(file,'[]');await store.guardarValor(perfil);
  assert.deepEqual((await store.valores()).valores,[perfil]);
});

test('reemplazar muestra medidas, detecta cambios de otro equipo y conserva la versión anterior',async t=>{
  const store=await biblioteca(t),name='Mate',datos=dia=>({name,project:{version:8,settings:{dia,mark:30},zones:[]}});
  await store.guardar(datos(72));
  const {revision,changes}=await store.guardar(datos(75));
  assert.deepEqual(changes,[{key:'dia',before:72,after:75}]);
  await store.guardar({...datos(75),replace:true,revision});
  await assert.rejects(store.guardar({...datos(80),replace:true,revision}),/cambió/);
  await assert.rejects(store.borrar({name,revision}),/cambió/);
  const {copies:[old]}=await store.copias();
  assert.equal(old.kind,'anterior');
  const copy=await store.recuperar({id:old.id});
  assert.equal((await store.abrir(copy)).project.settings.dia,72);
  assert.equal((await store.abrir({name})).project.settings.dia,75);
  const next=await store.guardar(datos(81));
  await store.guardar({...datos(81),replace:true,revision:next.revision});
  assert.equal((await store.copias()).copies.length,1);
  await assert.rejects(store.recuperar({id:old.id}),/disponible/);
});
test('recuperar desde la papelera respeta nombres largos, no pisa archivos ni admite rutas',async t=>{
  const store=await biblioteca(t),name='ñ'.repeat(60),project={version:8,settings:{dia:73}};
  await store.guardar({name,project});await store.borrar({name});
  const {copies:[trash]}=await store.copias();
  assert.equal(trash.kind,'borrado');assert.equal(trash.name,name);
  await assert.rejects(store.recuperar({id:'../valores.json'}),/disponible/);
  assert.equal((await store.recuperar(trash)).name,name);
  const copy=await store.recuperar(trash);
  assert.notEqual(copy.name,name);assert.ok(copy.name.length<=60);
  assert.deepEqual((await store.abrir(copy)).project,project);
  assert.equal((await store.lista()).projects.length,2);
});
