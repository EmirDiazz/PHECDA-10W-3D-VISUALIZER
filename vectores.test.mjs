import test from 'node:test';
import assert from 'node:assert/strict';
import V from './vectores.js';
import {conAdaptador,PhecdaController} from './pruebas-adaptador.mjs';
const cerca=(a,b,e=.01)=>assert.ok(Math.abs(a-b)<=e,`${a} ≠ ${b}`);
const lienzo=(w,h,dentro)=>{const d=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(dentro(x+.5,y+.5))d[4*(y*w+x)+3]=255;return d};

test('G-code: absoluto, relativo, pulgadas, potencia por tramo y arcos',()=>{
  const g=V.gcode('G21 G90\nM4 S0\nG0 X10 Y10\nG1 X20 F800 S500\nY20 S1000\nG0 X0 Y0\nG91\nG1 X5 S500\nM5\nG1 X50 S900');
  assert.equal(g.lineas.length,3);cerca(g.ancho,20);cerca(g.alto,20);assert.deepEqual(g.lineas.map(l=>l.nivel),[8,15,8]);
  // La Y del archivo sube hacia la boca.
  assert.deepEqual(g.lineas[1].pts,[20,10,20,0]);assert.deepEqual(g.lineas[2].pts,[0,20,5,20]);
  const inch=V.gcode('G20\nM3 S100\nG1 X1 F10');cerca(inch.ancho,25.4);
  const circle=V.gcode('M3 S10\nG0 X10 Y0\nG2 X10 Y0 I-10 J0 F100').lineas[0];cerca(V.largo(circle.pts),2*Math.PI*10,.1);
  for(const [code,sign] of [['G2',1],['G3',-1]]){
    const pts=V.gcode(`M3 S10\nG0 X0 Y0\n${code} X10 Y10 R10 F100`).lineas[0].pts;cerca(V.largo(pts),Math.PI*5,.05);
    const mid=pts.length/4|0;assert.ok(sign*((10-pts[2*mid+1])-pts[2*mid])>0,code);
  }
  cerca(V.largo(V.gcode('M3 S10\nG2 X10 Y10 R-10 F100').lineas[0].pts),Math.PI*15,.1);
});
test('G-code: avisa lo que no puede usar y rechaza lo que no entiende',()=>{
  assert.deepEqual(V.gcode('M3 S5\nM106\nG1 X5 Z2 F100').omitidas,['M106','Z']);
  assert.throws(()=>V.gcode('G1 X5 F100'),/no enciende/);assert.throws(()=>V.gcode('M3\nG1 X5 F100'),/no indica potencia/);
  assert.throws(()=>V.gcode('M3 S5\nG0 X5'),/ningún tramo/);assert.throws(()=>V.gcode('M3 S5\nG18'),/plano/);assert.throws(()=>V.gcode('M3 S5\nG28 X0'),/origen/);
  assert.throws(()=>V.gcode('hola mundo'),/línea 1/);assert.throws(()=>V.gcode('M3 S5\nG2 X10 Y0 I1 J0'),/arco/);
  assert.equal(V.gcode('(texto) M3 S5 ; nota\n%\n$H\nN10 G1 X5').lineas.length,1);
  assert.equal(V.gcode('G92 X100 Y0\nM3 S5\nG1 X110 F9').ancho,10);
});
test('SVG: curvas, arcos, comandos relativos y subtrazos',()=>{
  assert.deepEqual(V.trazado('M0 0h10v5H0z'),[[0,0,10,0,10,5,0,5,0,0]]);
  assert.deepEqual(V.trazado('m1,1 2,0 0,2m5 5l1 0'),[[1,1,3,1,3,3],[8,8,9,8]]);
  cerca(V.largo(V.trazado('M-5 0A5 5 0 0 1 5 0A5 5 0 0 1-5 0Z')[0]),Math.PI*10,.02);
  cerca(V.largo(V.trazado('M0 0a5 5 0 1110 0')[0]),Math.PI*5,.02);
  assert.deepEqual(V.trazado('M0 0C0 5 10 5 10 0S20-5 20 0')[0].slice(-2),[20,0]);
  assert.deepEqual(V.trazado('M0 0Q5 5 10 0T20 0')[0].slice(-2),[20,0]);
  for(const bad of ['10 10','M0 0L5','M0 0X5 5','M0 0A5 5 0 2 1 5 5'])assert.throws(()=>V.trazado(bad));
  assert.deepEqual(V.aplicar(V.transformacion('translate(10 5) rotate(90) scale(2)'),[1,0]).map(n=>Math.round(n*1e6)/1e6),[10,7]);
});
test('el contorno sigue el borde real, también de los agujeros y contra el marco',()=>{
  const ring=V.contornos(lienzo(160,160,(x,y)=>{const r=Math.hypot(x-80,y-80);return r<60&&r>30}),160,160,8);
  assert.equal(ring.length,2);const largos=ring.map(l=>V.largo(l.pts)).sort((a,b)=>a-b);
  cerca(largos[0],2*Math.PI*30/8,1);cerca(largos[1],2*Math.PI*60/8,1.6);
  for(const {pts} of ring){assert.deepEqual(pts.slice(0,2),pts.slice(-2));for(let i=0;i<pts.length;i+=2){const r=Math.hypot(pts[i]*8-80,pts[i+1]*8-80);assert.ok(Math.min(Math.abs(r-60),Math.abs(r-30))<1.1)}}
  const full=V.contornos(lienzo(80,40,()=>true),80,40,8);assert.equal(full.length,1);cerca(V.largo(full[0].pts),30,.3);assert.ok(full[0].pts.length<=20);
});
test('la línea central reduce una barra a un trazo y une los cruces',()=>{
  const bar=V.centro(lienzo(160,40,(x,y)=>x>10&&x<150&&y>12&&y<28),160,40,8);
  assert.equal(bar.length,1);assert.ok(V.largo(bar[0].pts)>14&&V.largo(bar[0].pts)<18.5);
  for(let i=1;i<bar[0].pts.length;i+=2)assert.ok(Math.abs(bar[0].pts[i]-2.5)<1.1);
  const cross=V.centro(lienzo(160,160,(x,y)=>Math.abs(x-80)<8&&y>10&&y<150||Math.abs(y-80)<8&&x>10&&x<150),160,160,8);
  assert.ok(cross.length<=3,`${cross.length} trazos`);cerca(cross.reduce((n,l)=>n+V.largo(l.pts),0),31,1.5);
  const ring=V.centro(lienzo(160,160,(x,y)=>{const r=Math.hypot(x-80,y-80);return r<60&&r>48}),160,160,8);
  assert.equal(ring.length,1);cerca(V.largo(ring[0].pts),2*Math.PI*54/8,1.5);
});
test('recortar corta justo en el borde y no deja nada dentro de una zona',()=>{
  const cut=V.recortar([{nivel:15,pts:[-5,5,25,5]}],[0,0,20,10],[[8,0,12,10]]);
  assert.deepEqual(cut.map(l=>l.pts.map(n=>+n.toFixed(6))),[[0,5,8,5],[12,5,20,5]]);
  assert.deepEqual(V.recortar([{nivel:1,pts:[9,1,11,2]}],[0,0,20,10],[[8,0,12,10]]),[]);
  const kept=V.recortar([{nivel:3,pts:[1,1,5,1,5,5]}],[0,0,20,10],[]);assert.deepEqual(kept,[{nivel:3,pts:[1,1,5,1,5,5]}]);
});
test('ordenar acorta los traslados y el camino pasa por cada trazo',()=>{
  const lines=[{nivel:15,pts:[50,0,60,0]},{nivel:15,pts:[10,0,1,0]},{nivel:15,pts:[20,0,40,0]}],sorted=V.ordenar(lines);
  assert.deepEqual(sorted.map(l=>l.pts[0]),[1,20,50]);
  const path=V.camino(sorted);cerca(path.total,120);assert.equal(path.starts.length,3);
  const at=V.lugar(path,30/120);cerca(at.x,30);assert.ok(at.on);assert.equal(at.i,1);cerca(V.lugar(path,1).x,0);
  assert.deepEqual(V.enteros([{nivel:15,pts:[0,0,.001,0,1,20]}],10,10),[[15,0,0,100,1000]]);
});

/* El control, con trazos. */
const {trayecto}=await import('./trayecto.mjs'),{Puesto}=await import('./control.mjs'),{Simulada}=await import('./practica.mjs'),{programa}=await import('./puesto.mjs');
const {default:Medidas}=await import('./medidas.js');
const pieza={dia:73,base:73,height:205,lid:0,arc:60,mark:30,pitch:1,offset:64,shift:0,roller:24,spacing:48,axis:28,length:240,clearance:165,gap:10,handle:false,reverse:false,passes:1,safety:0,material:'Acero recubierto'};
const origen={work:[0,0,0],machine:[0,18,0]},cuadro=[15,500,500,2500,500,2500,2500,500,2500,500,500],linea=[8,100,100,3000,100];
const trabajo=(lineas=[cuadro,linea],cambios={},extra={})=>({mode:'barrido',settings:{...pieza,...cambios},zones:[],scale:10,lineas,...extra});
const lee=(gcode)=>{let x=0,y=0;return gcode.split('\n').filter(l=>l.startsWith('G1')).map(l=>{const v=k=>+(l.match(new RegExp(k+'([\\d.]+)'))?.[1]),r={dx:v('X')-x,dy:v('Y')-y,f:v('F'),s:v('S')};x=v('X');y=v('Y');return {...r,x,y}})};
test('el recorrido por líneas sigue los puntos, con X de boca a base e Y girando',()=>{
  const {gcode,rows,marks,trazos}=trayecto(trabajo(),origen,{power:50,feed:800}),g=lee(gcode);
  assert.equal(rows,2);assert.ok(trazos);assert.equal(g.filter(m=>m.s).length,marks);
  assert.deepEqual([g[0].x,g[0].y,g[0].s],[5,5,0]);assert.deepEqual([g[1].x,g[1].y,g[1].s],[5,25,500]);
  assert.deepEqual([...new Set(g.filter(m=>m.s).map(m=>m.s))],[500,267]);assert.deepEqual([g.at(-1).x,g.at(-1).y,g.at(-1).s],[0,0,0]);
  assert.ok(g.every(m=>Math.hypot(m.dx,m.dy)<=20.01));assert.match(gcode,/M5 S0$/);
});
test('la velocidad sobre la superficie es pareja en cualquier dirección aunque el rodillo multiplique',()=>{
  for(const scale of [10,18.5,4]){
    const diagonal=[15,200,200,2200,1700],plan=trayecto(trabajo([cuadro,diagonal],{},{scale}),origen,{power:50,feed:800});
    for(const m of lee(plan.gcode).filter(m=>m.s)){
      const minutes=Math.hypot(m.dx,m.dy)/m.f,speed=Math.hypot(m.dx,m.dy*scale/10)/minutes;
      assert.ok(Math.abs(speed-800*scale/10)<4,`${scale}: ${speed}`);
    }
    assert.ok(plan.feed>=lee(plan.gcode).filter(m=>m.s).reduce((n,m)=>Math.max(n,m.f),0));
  }
});
test('la prueba en seco recorre lo mismo, sin láser, y las zonas excluidas se cortan',()=>{
  const xy=g=>lee(g).map(m=>[m.x,m.y]),input=trabajo();
  const dry=trayecto(input,origen),real=trayecto(input,origen,{power:50,feed:800});
  assert.deepEqual(xy(dry.gcode),xy(real.gcode));assert.doesNotMatch(dry.gcode,/M[34]|S[1-9]/);assert.equal(dry.preview,real.preview);
  const zones=[{kind:'avoid',top:74,height:10,angle:0,span:40,amount:1}],cut=trayecto({...input,zones},origen,{power:50,feed:800});
  assert.ok(cut.rows>real.rows);const m=Medidas.compute(pieza);
  for(const g of lee(cut.gcode).filter(g=>g.s)){
    const angle=((g.y-g.dy/2)/m.arc-.5)*60,depth=64+g.x-g.dx/2;
    assert.ok(!(depth>74.02&&depth<83.98&&Math.abs(angle)<19.9),`${depth} ${angle}`);
  }
  assert.throws(()=>trayecto({...input,zones:[{kind:'avoid',top:60,height:40,angle:0,span:360,amount:1}]},origen),/ninguna marca/);
});
test('el control rechaza líneas fuera del marco, mal formadas o mezcladas con otro dibujo',()=>{
  for(const lineas of [[],[[15,0,0]],[[15,0,0,1]],[[0,0,0,5,5]],[[16,0,0,5,5]],[[15,0,0,5.5,5]],[[15,0,0,-1,5]],[[15,0,0,5,3001]],[[15,0,0,99999,5]],'x',[Array(60002).fill(1).concat(1)]])assert.throws(()=>trayecto(trabajo(lineas),origen),undefined,JSON.stringify(lineas).slice(0,40));
  assert.throws(()=>trayecto({...trabajo(),bits:'AAAA'},origen));
  for(const filas of [[0,1],[2,1],[1,3]])assert.throws(()=>trayecto(trabajo(undefined,{},{filas}),origen),/trazos/);
  assert.equal(Math.max(...lee(trayecto(trabajo(undefined,{},{filas:[2,2]}),origen).gcode).map(m=>m.x)),1);
});
conAdaptador('grabar líneas con pausa en la máquina simulada: no corta un trazo por la mitad',async()=>{
  const pausa=ms=>new Promise(r=>setTimeout(r,ms)),client=new Simulada({ritmo:20}),desk=new Puesto(client,PhecdaController);
  const muchos=Array.from({length:40},(_,i)=>[15,100+(i%8)*300,100+Math.floor(i/8)*500,300+(i%8)*300,100+Math.floor(i/8)*500,300+(i%8)*300,400+Math.floor(i/8)*500]);
  const ok={present:true,clear:true,mount:true,protection:true,exclusive:true},fire={material:true,focus:true,extraction:true,fire:true};
  const wait=async(job,done)=>{for(const end=Date.now()+20000;Date.now()<end;await pausa(30)){const d=desk.progress('yo',job.id);if(done(d)||!d.running)return d}assert.fail('tarde')};
  const dry=await desk.prepare('yo',trabajo(muchos,{passes:2}));await desk.start('yo',{id:dry.id,phrase:dry.phrase,checks:ok});assert.ok((await wait(dry,d=>!d.running)).canEngrave);
  const job=await desk.engrave('yo',{id:dry.id,power:40,feed:900});await desk.start('yo',{id:job.id,phrase:job.phrase,checks:{...ok,...fire}});
  const mid=await wait(job,d=>d.fila>=5);assert.ok(mid.trazos&&mid.filas===40&&mid.pasada===1);
  desk.pausar();await wait(job,d=>d.pausa?.quieta);
  const i=client.sent.lastIndexOf('M5 S0');assert.match(client.sent[i-1],/S400$/);assert.equal(client.potencia,0);
  const after=client.sent.length;desk.seguir();const end=await wait(job,d=>!d.running);assert.ok(end.done,end.reason);
  assert.equal(client.sent[after],'M4 S0');assert.match(client.sent[after+1],/ S0$/);
  assert.deepEqual(client.sent.filter(l=>l.startsWith('G1')&&/S[1-9]/.test(l)).length,job.plan.marks);
});
conAdaptador('parar deja anotado el trazo donde está el cabezal',async()=>{
  const pausa=ms=>new Promise(r=>setTimeout(r,ms)),client=new Simulada({ritmo:20}),desk=new Puesto(client,PhecdaController);
  const largos=Array.from({length:20},(_,i)=>[15,100,100+i*100,3500,100+i*100]);
  const job=await desk.prepare('yo',trabajo(largos));await desk.start('yo',{id:job.id,phrase:job.phrase,checks:{present:true,clear:true,mount:true,protection:true,exclusive:true}});
  for(const end=Date.now()+15000;Date.now()<end&&client.position[0]<8;await pausa(20))desk.progress('yo',job.id);
  await desk.stop();const real=Math.floor(client.position[0]);
  assert.ok(desk.corte.trazos);assert.ok(Math.abs(desk.corte.fila-real)<=2,`${desk.corte.fila} y estaba en ${real}`);
});
test('lo que se exporta como G-code se vuelve a abrir igual',()=>{
  const {gcode}=programa({input:trabajo([cuadro],{},{scale:16}),laser:{power:50,feed:800}}),back=V.gcode(gcode);
  assert.equal(back.lineas.length,1);assert.ok(Math.abs(back.ancho-20)<.01&&Math.abs(back.alto-20)<.01);
  assert.deepEqual(back.lineas[0].pts.slice(0,4).map(n=>Math.round(n*100)/100),[0,0,20,0].map((n,i)=>i===2?back.lineas[0].pts[2]>19?20:Math.round(back.lineas[0].pts[2]*100)/100:n));
});
