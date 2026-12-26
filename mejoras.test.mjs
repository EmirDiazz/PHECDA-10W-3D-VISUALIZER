import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Medidas from './medidas.js';
import Trazos from './trazos.js';
import {trayecto} from './trayecto.mjs';
import {Puesto,compactador,ventana} from './control.mjs';
import {conAdaptador,PhecdaController} from './pruebas-adaptador.mjs';
import {Simulada} from './practica.mjs';
import {Almacen} from './almacen.mjs';
import {programa} from './puesto.mjs';

const pausa=ms=>new Promise(r=>setTimeout(r,ms)),yo='operador';
const pieza={dia:73,base:73,height:205,lid:0,arc:30,mark:2,pitch:1,offset:64,shift:0,roller:24,spacing:48,axis:28,length:240,
  clearance:165,gap:10,handle:false,reverse:false,passes:1,safety:2,material:'Acero recubierto'};
const manija={handle:true,handleTop:35,handleHeight:110,handleAngle:90,handleOut:42,handleWidth:18,handleThick:10,handleGap:5,head:60};
const origen={work:[0,0,0],machine:[0,18,0]},centro={work:[150,150,0],machine:[150,168,0]};
function trabajo(mode,cambios={},extra={}){
  const settings={...pieza,...cambios},m=Medidas.compute(settings),n=Math.round(m.arc*8)*m.rows;
  return {mode,settings,scale:10,zones:[],...(extra.tonos?{}:{bits:Buffer.alloc(Math.ceil(n/8),0b11110000).toString('base64')}),...extra};
}
const tonosDe=(cambios,nivel)=>{
  const m=Medidas.compute({...pieza,...cambios}),cols=Math.round(m.arc*8),data=Buffer.alloc(Math.ceil(cols*m.rows/2));
  for(let i=0;i<cols*m.rows;i++)data[i>>1]|=nivel(i%cols,Math.floor(i/cols),cols)<<(i%2*4);
  return data.toString('base64');
};
const seguro={present:true,clear:true,mount:true,protection:true,exclusive:true},laser={material:true,focus:true,extraction:true,fire:true};
const armar=ritmo=>{const client=new Simulada({ritmo});return {client,desk:new Puesto(client,PhecdaController)}};
const iniciar=(desk,job,emite)=>desk.start(yo,{id:job.id,phrase:job.phrase,checks:{...seguro,...(emite?laser:{})}});
async function hasta(desk,job,listo=d=>!d.running,limite=20000){
  for(const fin=Date.now()+limite;Date.now()<fin;await pausa(40)){const d=desk.progress(yo,job.id);if(listo(d)||!d.running)return d}
  assert.fail('No terminó a tiempo.');
}

test('la manija choca con el rodillo enfrente, con el cabezal arriba y queda libre a los costados',()=>{
  const s={...pieza,...manija,arc:60,mark:38},m=Medidas.compute(s);
  assert.equal(Medidas.touches(s,m,0),'head');assert.equal(Medidas.touches(s,m,90),'');assert.equal(Medidas.touches(s,m,-90),'');
  assert.equal(Medidas.touches(s,m,150),'roller');assert.equal(Medidas.touches(s,m,-150),'roller');
  assert.equal(Medidas.touches({...s,handleOut:80},m,90),'');
  assert.equal(Medidas.touches({...s,roller:5,spacing:70,axis:3},Medidas.compute({...s,roller:5,spacing:70,axis:3}),180),'table');
  assert.equal(Medidas.touches({...s,clearance:120,offset:0,mark:2,handleTop:80,handleHeight:60},m,0),'gantry');
  // Si la manija queda fuera del largo del rodillo, no lo toca.
  assert.notEqual(Medidas.touches({...s,length:40,handleTop:160,handleHeight:40},m,150),'roller');
});
test('el contacto coincide con la distancia geométrica entre la manija y el rodillo',()=>{
  const s={...pieza,...manija},m=Medidas.compute(s);let borde=0;
  while(!Medidas.touches(s,m,90+borde))borde+=.05;
  const a=(90+borde)*Math.PI/180,z=24,y=s.axis-m.axis;let cerca=Infinity;
  for(let r=36.5;r<=78.5;r+=.05)for(let t=-9;t<=9;t+=.05)cerca=Math.min(cerca,Math.hypot(r*Math.sin(a)+t*Math.cos(a)-z,r*Math.cos(a)-t*Math.sin(a)-y)-12);
  assert.ok(Math.abs(cerca-5)<.12,`quedaban ${cerca.toFixed(2)} mm`);
});
test('acomodar y usar toda el área dan marcos sin choque para cualquier posición de la manija',()=>{
  for(let angulo=-180;angulo<=180;angulo+=15)for(const shift of [-170,-60,0,45,180]){
    const s={...pieza,...manija,mark:38,arc:122,shift,handleAngle:angulo},m=Medidas.compute(s);
    const mejor={...s,...Medidas.settle(s,m)};
    assert.equal(Medidas.swing(mejor,Medidas.compute(mejor)).hit,'',`manija ${angulo}, diseño ${shift}`);
    assert.ok(mejor.shift>=-180&&mejor.shift<=180);
    const todo={...s,...Medidas.widest(s)};
    assert.equal(todo.mark,205);assert.ok(todo.arc>=mejor.arc-.2);assert.equal(Medidas.swing(todo,Medidas.compute(todo)).hit,'');
  }
  assert.deepEqual(Medidas.widest(pieza),{offset:0,mark:205,arc:360,shift:0});
  const libre={...pieza,...manija,arc:40,shift:10};
  assert.deepEqual(Medidas.settle(libre,Medidas.compute(libre)),{arc:40,shift:10});
});
test('el control rechaza el recorrido donde la manija choca y acepta el que queda libre',()=>{
  assert.throws(()=>trayecto(trabajo('barrido',{...manija,shift:-90}),origen),/manija choca con un rodillo/);
  assert.throws(()=>trayecto(trabajo('marco',{...manija,shift:90}),origen),/manija choca con el cabezal/);
  assert.match(trayecto(trabajo('barrido',{...manija,shift:5}),origen).gcode,/G1/);
  assert.throws(()=>trayecto(trabajo('barrido',{...manija,shift:5,handleOut:500}),origen),/medidas de la manija/);
});
test('toda la mesa respeta a la vez el área de máquina y la de trabajo, sin emitir',()=>{
  const {gcode,min,max}=trayecto({mode:'area',margen:10,relleno:true},centro);
  assert.deepEqual([min,max],[[-140,-140],[240,222]]);
  const y=[...gcode.matchAll(/Y([\d.]+)/g)].map(v=>+v[1]),x=[...gcode.matchAll(/X([\d.]+)/g)].map(v=>+v[1]);
  assert.deepEqual([Math.min(...x),Math.max(...x),Math.min(...y),Math.max(...y)],[10,390,10,372]);
  assert.doesNotMatch(gcode,/M[34]|S[1-9]/);assert.match(gcode,/X150 Y150 F600 S0\nM5 S0$/);
  assert.throws(()=>trayecto({mode:'area',margen:10,relleno:false},centro,{power:5,feed:500}));
  for(const margen of [-1,51,1.5])assert.throws(()=>trayecto({mode:'area',margen,relleno:false},centro));
});
test('todo el termo cubre el alto y el giro libre alrededor del diseño',()=>{
  const liso=trayecto(trabajo('cuerpo'),centro);
  assert.deepEqual(liso.min,[-64,0]);assert.equal(liso.max[0],141);assert.ok(Math.abs(liso.max[1]-Math.PI*73)<.01);
  const con=trayecto(trabajo('cuerpo',{...manija,shift:5}),centro);
  assert.ok(con.min[1]<0&&con.max[1]>0);
  const grados=(con.max[1]-con.min[1])/(Math.PI*73)*360;assert.ok(grados>55&&grados<80);
  assert.throws(()=>trayecto(trabajo('cuerpo'),origen),/hacia X \+/);
});
test('ningún tramo supera 20 mm y la prueba recorre lo mismo que el grabado',()=>{
  const input=trabajo('barrido',{arc:300,oneWay:true}),puntos=g=>g.split('\n').filter(l=>l.startsWith('G1 ')).map(l=>l.split(' F')[0]);
  const seco=trayecto(input,origen),real=trayecto(input,origen,{power:30,feed:3000});
  assert.deepEqual(puntos(seco.gcode),puntos(real.gcode));
  let [x,y]=[0,0];
  for(const l of real.gcode.split('\n').filter(l=>l.startsWith('G1 '))){
    const a=+(l.match(/X([\d.]+)/)?.[1]??x),b=+l.match(/Y([\d.]+)/)[1];
    assert.ok(Math.hypot(a-x,b-y)<=20.002);if(/S[1-9]/.test(l))assert.ok(b>y,'un solo sentido');[x,y]=[a,b];
  }
});
test('los grises reparten la potencia entre la mínima y la máxima',()=>{
  const tonos=tonosDe({},(x,y,n)=>Math.floor(x*4/n)*5),input=trabajo('barrido',{},{tonos});
  const real=trayecto(input,origen,{power:60,min:10,feed:800});
  assert.deepEqual([...new Set(real.gcode.match(/S\d+/g))].sort(),['S0','S267','S433','S600']);
  assert.equal(real.power,600);assert.doesNotMatch(trayecto(input,origen).gcode,/S[1-9]/);
  assert.throws(()=>trayecto(input,origen,{power:20,min:30,feed:800}));
  assert.throws(()=>trayecto({...input,bits:'AA=='},origen));
});
test('la tabla de prueba usa una potencia por columna y una velocidad por franja',()=>{
  const cambios={mark:6},tabla={potencias:[20,60],avances:[400,1200]};
  const input=trabajo('barrido',cambios,{tonos:tonosDe(cambios,(x,y,n)=>x<n/2?1:2),tabla});
  const lineas=trayecto(input,origen,{}).gcode.split('\n').filter(l=>/S[1-9]/.test(l)).map(l=>l.match(/F.*/)[0]);
  assert.deepEqual([...new Set(lineas)].sort(),['F1200 S200','F1200 S600','F400 S200','F400 S600']);
  for(const mala of [{potencias:[20],avances:[400]},{potencias:[20,101],avances:[400]},{potencias:[20,60],avances:[50]}])assert.throws(()=>trayecto({...input,tabla:mala},origen));
});
test('se puede hacer solo un grupo de filas, en su lugar exacto',()=>{
  const todo=trabajo('barrido',{mark:10}),parte={...todo,filas:[4,6]};
  const xs=g=>[...new Set([...g.matchAll(/X([\d.]+)/g)].map(v=>+v[1]))].filter(v=>v%1===.5);
  assert.deepEqual(xs(trayecto(parte,origen).gcode),[3.5,4.5,5.5]);
  for(const filas of [[0,2],[3,2],[1,11],[1.5,2],'x'])assert.throws(()=>trayecto({...todo,filas},origen));
});
conAdaptador('un recorrido más largo que la espera de GRBL termina bien',async()=>{
  // 700 mm a 600 mm/min son 70 s: antes se cortaba a los 15.
  const {client,desk}=armar(20),job=await desk.prepare(yo,{mode:'area',margen:50,relleno:false});
  assert.ok(job.summary.estimatedEngraveSeconds>100);
  await iniciar(desk,job);const fin=await hasta(desk,job);
  assert.ok(fin.done,fin.reason);assert.ok(!client.sent.includes('!'));
});
conAdaptador('pausar termina la fila, apaga el láser y al seguir completa el trabajo',async()=>{
  const {client,desk}=armar(40),input=trabajo('barrido',{mark:30});
  const prueba=await desk.prepare(yo,input);await iniciar(desk,prueba);assert.ok((await hasta(desk,prueba)).canEngrave);
  const job=await desk.engrave(yo,{id:prueba.id,power:30,feed:900});await iniciar(desk,job,true);
  await hasta(desk,job,d=>d.fila>3);desk.pausar();
  const quieta=await hasta(desk,job,d=>d.pausa?.quieta);
  assert.ok(quieta.running&&quieta.pausa.pedida);assert.equal(client.modo,'M5');assert.equal(client.potencia,0);
  const antes=client.sent.filter(l=>l.startsWith('G1 ')).length;
  for(let i=0;i<10;i++){await pausa(50);desk.progress(yo,job.id)}
  assert.equal(client.sent.filter(l=>l.startsWith('G1 ')).length,antes);
  desk.seguir();const fin=await hasta(desk,job);
  assert.ok(fin.done,fin.reason);
  assert.equal(client.sent.filter(l=>l==='M4 S0').length,2);assert.equal(client.sent.at(-1),'M5');
  assert.throws(()=>desk.pausar());
});
conAdaptador('parar durante una pausa corta el trabajo y deja anotada la fila',async()=>{
  const {client,desk}=armar(40),job=await desk.prepare(yo,trabajo('barrido',{mark:30}));
  await iniciar(desk,job);await hasta(desk,job,d=>d.fila>5);desk.pausar();
  await hasta(desk,job,d=>d.pausa?.quieta);await desk.stop();
  const fin=await hasta(desk,job);
  assert.ok(!fin.done&&desk.blocked);assert.ok(client.sent.includes('!'));
  assert.equal(desk.corte.filas,30);assert.ok(desk.corte.fila>=5&&desk.corte.fila<30);
});
conAdaptador('una pausa larga no hace que el controlador corte por falta de respuestas',async()=>{
  const {client,desk}=armar(40),job=await desk.prepare(yo,trabajo('barrido',{mark:30}));
  await iniciar(desk,job);await hasta(desk,job,d=>d.fila>3);desk.pausar();
  await hasta(desk,job,d=>d.pausa?.quieta);
  for(const fin=Date.now()+34000;Date.now()<fin;await pausa(300))assert.ok(desk.progress(yo,job.id).running,desk.blocked);
  desk.seguir();const fin=await hasta(desk,job);
  assert.ok(fin.done,fin.reason);
  // No se perdió ni se repitió ninguna orden por haber adelantado respuestas.
  const enviado=client.sent.filter(l=>l.startsWith('G1 ')),{gcode}=trayecto(trabajo('barrido',{mark:30}),origen);
  assert.deepEqual(enviado,gcode.split('\n').filter(l=>l.startsWith('G1 ')));
});
conAdaptador('el descanso automático pausa y sigue solo',async()=>{
  const {client,desk}=armar(30),input=trabajo('barrido',{mark:60});
  const prueba=await desk.prepare(yo,input);await iniciar(desk,prueba);await hasta(desk,prueba);
  await assert.rejects(desk.engrave(yo,{id:prueba.id,power:5,feed:900,descanso:{cada:0,durante:1}}),/descanso/);
  const job=await desk.engrave(yo,{id:prueba.id,power:5,feed:900,descanso:{cada:1,durante:1}});
  desk.pending.descanso={cada:500,durante:400};await iniciar(desk,job,true);
  const quieta=await hasta(desk,job,d=>d.pausa?.quieta);assert.ok(quieta.pausa.hasta);assert.equal(client.potencia,0);
  assert.ok((await hasta(desk,job)).done);assert.ok(client.sent.filter(l=>l==='M4 S0').length>=2);
});
conAdaptador('el punto guardado se pierde al cortar el enlace y el registro no incluye consultas',async()=>{
  const {client,desk}=armar(20);
  await desk.manual(yo,{x:12,y:8,feed:3000});assert.deepEqual((await desk.marcar()).punto,[12,8,0]);
  const s=await desk.status();assert.deepEqual(s.punto,[12,8,0]);assert.deepEqual(s.area,{min:[0,0],max:[400,382]});
  const {lineas}=desk.registro();assert.ok(lineas.some(l=>l.texto.includes('G1 X12.000')));assert.ok(!lineas.some(l=>/\?|\$\$/.test(l.texto)));
  assert.deepEqual(desk.registro(lineas.at(-1).n).lineas,[]);
  client.reiniciar();assert.equal((await desk.status()).punto,null);
});
test('los puntos conservan la proporción de gris, y los grises usan ocho niveles',()=>{
  const w=120,h=120,gris=v=>{const d=new Uint8ClampedArray(w*h*4);for(let i=0;i<d.length;i+=4){d[i]=d[i+1]=d[i+2]=v;d[i+3]=255}return d};
  const base={contrast:100,brightness:0,negative:false,threshold:140};
  for(const dither of ['floyd','bayer'])for(const v of [64,128,200]){
    const d=gris(v);Trazos.tonos(d,w,h,{...base,tone:'dither',dither},60,60);
    let on=0;for(let i=3;i<d.length;i+=4){assert.ok(d[i]===0||d[i]===255);on+=d[i]>0}
    assert.ok(Math.abs(on/(w*h)-(1-v/255))<.04,`${dither} ${v}: ${on/(w*h)}`);
  }
  const d=gris(0);Trazos.tonos(d,w,h,{...base,tone:'gray'},60,60);assert.equal(d[3],255);
  const b=gris(255);Trazos.tonos(b,w,h,{...base,tone:'gray'},60,60);assert.equal(b[3],0);
  const n=gris(255);Trazos.tonos(n,w,h,{...base,negative:true,tone:'gray'},60,60);assert.equal(n[3],255);
});
test('el contorno vacía el interior y el recorte encuentra el dibujo',()=>{
  const w=40,h=40,d=new Uint8ClampedArray(w*h*4);
  for(let y=5;y<35;y++)for(let x=8;x<32;x++)d[4*(y*w+x)+3]=255;
  assert.deepEqual(Trazos.recorte(d,w,h),{x:8,y:5,w:24,h:30});
  Trazos.contorno(d,w,h,3);const on=(x,y)=>d[4*(y*w+x)+3]>0;
  assert.ok(on(8,5)&&on(10,20)&&on(31,34));assert.ok(!on(12,20)&&!on(20,20));
  assert.equal(Trazos.recorte(new Uint8ClampedArray(64),4,4),null);
});
test('la cantidad de órdenes estimada coincide con el recorrido real',()=>{
  const s={...pieza,mark:12},m=Medidas.compute(s),cols=Math.round(m.arc*8),ink={width:cols,height:m.rows,data:new Uint8ClampedArray(cols*m.rows*4)};
  const bits=Buffer.alloc(Math.ceil(cols*m.rows/8));
  for(let i=0;i<cols*m.rows;i++)if(i%7<3){ink.data[i*4+3]=255;bits[i>>3]|=1<<(i%8)}
  const real=trayecto({mode:'barrido',settings:s,scale:10,zones:[],bits:bits.toString('base64')},origen).gcode.split('\n').length;
  assert.ok(Math.abs(Trazos.ordenes(ink,m.rows,1,m.arc,false,false)-real)<real*.05);
});
test('exporta G-code completo y guarda valores probados sin duplicarlos',async t=>{
  const d=programa({input:trabajo('barrido'),laser:{power:20,feed:700}});
  assert.match(d.gcode,/^; Phecda 3D/);assert.match(d.gcode,/\r\nG21\r\nG90\r\n/);assert.match(d.gcode,/F700 S200/);assert.match(d.gcode,/M5\r\n$/);
  assert.throws(()=>programa({input:{mode:'area',margen:0,relleno:false},laser:{power:20,feed:700}}));
  const dir=await mkdtemp(join(tmpdir(),'phecda-'));t.after(()=>rm(dir,{recursive:true}));
  const store=new Almacen(join(dir,'p')),v={nombre:'Negro mate',material:'Acero recubierto',potencia:60,minima:60,avance:900,paso:.2,pasadas:1};
  assert.deepEqual(await store.valores(),{valores:[]});
  await store.guardarValor(v);const {valores}=await store.guardarValor({...v,nombre:'negro mate',potencia:70});
  assert.equal(valores.length,1);assert.equal(valores[0].potencia,70);
  await assert.rejects(store.guardarValor({...v,potencia:0}));assert.deepEqual(await store.lista(),{projects:[]});
  assert.deepEqual(await store.borrarValor({nombre:'negro mate'}),{valores:[]});
});

test('el envío abreviado dice lo mismo que el programa revisado',()=>{
  const tonos=tonosDe({mark:6},(x,y)=>(x*7+y*3)%16),{gcode}=trayecto(trabajo('barrido',{mark:6,oneWay:true},{tonos}),origen,{power:80,min:5,feed:900});
  const lineas=gcode.split('\n'),compactar=compactador(),corto=lineas.map(compactar),placa=new Simulada();
  const norma=l=>{const m=placa.expandir(l);return m};
  let x=null;const completa=l=>{x=l.match(/X([\d.]+)/)?.[1]??x;return l.startsWith('G1 ')?`X${x} ${l.match(/Y.*/)[0]}`:l};
  const original=lineas.map(completa);x=null;
  assert.deepEqual(corto.map(norma).map(completa),original);
  assert.ok(corto.join('\n').length<gcode.length*.6);
});
conAdaptador('nunca hay más de 200 bytes sin confirmar y las tandas avanzan mucho más rápido que de a una',async()=>{
  const {client,desk}=armar(10),tonos=tonosDe({mark:12},(x,y)=>x%4<2?15:3),input=trabajo('barrido',{mark:12},{tonos});
  const job=await desk.prepare(yo,input);const antes=Date.now();await iniciar(desk,job);const fin=await hasta(desk,job);
  assert.ok(fin.done,fin.reason);
  const ordenes=job.summary.lineCount,deAUna=ordenes*525/10;
  assert.ok(client.maxRx<=ventana,`${client.maxRx} bytes`);
  assert.ok(Date.now()-antes<deAUna/5,`${ordenes} órdenes en ${Date.now()-antes} ms`);
});
conAdaptador('si la placa rechaza una tanda o deja de confirmar, el trabajo se corta',async()=>{
  const {client,desk}=armar(10),pedir=client.request.bind(client);
  client.request=text=>text==='!'?pedir(text):Promise.resolve('Error');
  let job=await desk.prepare(yo,trabajo('barrido'));await iniciar(desk,job);let fin=await hasta(desk,job);
  assert.ok(!fin.done&&/no aceptó/.test(fin.reason));assert.ok(client.sent.includes('!'));
  const otro=armar(10);otro.client.contestar=()=>{};
  job=await otro.desk.prepare(yo,trabajo('barrido'));await iniciar(otro.desk,job);
  await pausa(600);otro.desk.channel.ultimoOk=Date.now()-29000;
  fin=await hasta(otro.desk,job);assert.ok(!fin.done&&/dejó de confirmar/.test(fin.reason),fin.reason);
});
const angosto={dia:98,base:82,height:256,mark:20,offset:95,arc:23.4,step:true,straight:155,narrow:190,clearance:200};
conAdaptador('la revisión con abrazadera y tramo angosto exige comprobar ambos antes de iniciar',async()=>{
  const {desk,client}=armar(10),datos={...angosto,...manija,handleTop:39,shift:5,band:true,offset:150};
  const input=trabajo('barrido',datos,{lineas:[[15,0,0,100,100]]});delete input.bits;
  const job=await desk.prepare(yo,input);
  assert.equal(job.plan.band,true);assert.ok(Math.abs(job.plan.drop-8*15/35)<1e-6);
  assert.ok(Math.abs(job.plan.dy-Math.PI*98*datos.arc/360)<1e-6);
  for(const check of [{band:true},{profile:true}])await assert.rejects(desk.start(yo,{id:job.id,phrase:job.phrase,checks:{...seguro,...check}}),/confirmar/);
  assert.deepEqual(client.sent,[]);
  const start=job=>desk.start(yo,{id:job.id,phrase:job.phrase,checks:{...seguro,band:true,profile:true}});
  await start(job);assert.ok((await hasta(desk,job)).canEngrave);
  const real=await desk.engrave(yo,{id:job.id,power:5,feed:500});
  await assert.rejects(iniciar(desk,real,true),/confirmar/);
  await assert.rejects(desk.prepare(yo,trabajo('marco',{...datos,handleAngle:5})),/choca/);
});
test('el cálculo sin revisión física conserva las restricciones del montaje',()=>{
  const s={...pieza,...angosto},m=Medidas.compute(s);
  assert.equal(m.error,'');assert.deepEqual([0,155,172.5,190,256].map(m.diameter),[98,98,90,82,82]);
  assert.ok(Math.abs(m.circ-Math.PI*98)<1e-9);assert.equal(Medidas.tips(s),false);
  assert.deepEqual(Medidas.widest(s),{offset:0,mark:155,arc:360,shift:0});
  // Es más largo que los rodillos (240), pero lo que apoya es la parte pareja.
  assert.match(trayecto(trabajo('barrido',angosto),centro).gcode,/G1/);
  assert.equal(trayecto(trabajo('cuerpo',angosto),{work:[150,0,0],machine:[150,18,0]}).max[0],155-95);
  assert.throws(()=>trayecto(trabajo('barrido',{...angosto,offset:140}),centro),/parte pareja/);
  assert.throws(()=>trayecto(trabajo('barrido',{...angosto,straight:130,offset:60}),centro),/volcar/);
  assert.throws(()=>trayecto(trabajo('barrido',{...angosto,step:false}),centro),/parejo/);
  for(const mal of [{narrow:150},{narrow:300},{base:98},{base:110}])assert.ok(Medidas.compute({...s,...mal}).error,JSON.stringify(mal));
  assert.throws(()=>trayecto(trabajo('barrido',{...angosto,...manija,handleTop:39,shift:5,band:true}),centro),/abrazadera/);
  const mesh=Medidas.sections(s,[]);assert.deepEqual(mesh.map(p=>[p.top,p.bottom]),[[0,155],[155,190],[190,256]]);
});
