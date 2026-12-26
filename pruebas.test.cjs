const test = require('node:test');
const assert = require('node:assert/strict');
const {machine,compute,scan}=require('./medidas.js');
const {profile,zonesFor,intervals,checkZones,route}=require('./medidas.js');
const {resizeFrame,focusProfile,flatFrame}=require('./medidas.js');
const s={dia:73,base:73,height:205,offset:35,mark:55,arc:200,roller:24,axis:28,spacing:48,pitch:.2,rpm:30,passes:2,clearance:null,lid:20};
test('dimensiones nominales y arco cilíndrico',()=>{
  assert.deepEqual(machine,{width:673,depth:660,height:190,area:400});
  const m=compute(s);assert.equal(m.error,'');assert.equal(m.arc,m.width(35));assert.equal(m.arc,m.width(90));assert.equal(m.arc.toFixed(2),'127.41');
  assert.equal(m.margin,115);assert.equal(m.rows,275);
});
test('arco central y bordes en un cono',()=>{
  const m=compute({...s,base:73*.84});assert.equal(m.arc.toFixed(2),'121.19');assert.ok(m.width(35)>m.arc&&m.arc>m.width(90));
});
const escalonado={...s,dia:98,base:78,height:250,step:true,straight:140,narrow:165,offset:130,mark:48,arc:74};
test('el ancho en mm usa el diámetro central y respeta la resolución de 0,1°',()=>{
  for(const piece of [s,{...s,base:60},escalonado]){
    const next={...piece,...resizeFrame(piece,60,false)};
    assert.ok(Math.abs(compute(next).arc-60)<=compute(next).circ/7200);
    assert.equal(next.offset,piece.offset);assert.equal(next.mark,piece.mark);
    assert.equal(next.arc*10,Math.round(next.arc*10));
  }
});
test('cambiar ancho en proporción conserva el centro y no fuerza marcos imposibles',()=>{
  const width=compute(s).arc/2;
  assert.deepEqual(resizeFrame(s,width,true),{arc:100,mark:27.5,offset:48.8});
  for(const w of [0,.01,NaN,Infinity,compute(s).circ+1])assert.equal(resizeFrame(s,w,false),null);
  assert.equal(resizeFrame({...s,offset:0},compute(s).arc*1.2,true),null);
  assert.equal(resizeFrame(s,compute(s).circ,false).arc,360);
});
test('perfil en los bordes y el centro, relativo a la zona de apoyo',()=>{
  assert.deepEqual(focusProfile(escalonado),[{y:130,drop:0},{y:154,drop:5.6},{y:178,drop:10}]);
  assert.deepEqual(focusProfile({...escalonado,offset:170}).map(p=>p.drop),[10,10,10]);
  assert.deepEqual(focusProfile(s),[]);
});
test('llevar el marco a la parte pareja preserva ancho central y alto, o avisa que no entra',()=>{
  const next={...escalonado,...flatFrame(escalonado)};
  assert.equal(next.offset,92);assert.equal(next.mark,48);assert.equal(compute(next).drop,0);
  assert.ok(Math.abs(compute(next).arc-compute(escalonado).arc)<.05);
  assert.equal(flatFrame({...escalonado,offset:0,mark:141}),null);
  assert.equal(flatFrame(next),null);
});
test('altura calculada desde los centros de los dos rodillos',()=>{
  assert.equal(compute(s).top,28+Math.sqrt(48.5**2-24**2)+36.5);
});
test('bloquea geometría sin apoyo, desborde y falta de luz',()=>{
  for(const params of [{spacing:5},{spacing:100},{offset:151},{clearance:90},{axis:2}]) assert.ok(compute({...s,...params}).error);
  assert.equal(compute({...s,offset:150}).error,'');
});
test('el barrido tiene en cuenta diámetro del rodillo, rpm y pasadas',()=>{
  const m=compute(s);assert.equal(m.minutes/2,compute({...s,passes:1}).minutes);assert.equal(m.minutes/2,compute({...s,rpm:60}).minutes);
  assert.equal(scan(s,m,.5).pass,1);assert.equal(scan(s,m,1).row,274);assert.equal(scan(s,m,1).across,1);
});
const ring={kind:'dip',top:30,height:16,angle:0,span:360,amount:3};
const lug={kind:'rise',top:65,height:24,angle:175,span:40,amount:6};
test('banda hundida y relieve que cruza la costura',()=>{
  assert.equal(profile([ring,lug],38,120),-3);assert.equal(profile([ring,lug],77,-179),6);
  assert.equal(profile([ring,lug],77,0),0);assert.equal(profile([ring],29,0),0);
  assert.deepEqual(intervals(lug),[[-180,-165],[155,180]]);
});
test('rechaza depresiones imposibles, medidas inválidas y zonas fuera de la pieza',()=>{
  assert.equal(checkZones(s,[ring,lug]),'');
  for(const bad of [{amount:40},{top:200},{height:-1},{span:400},{angle:null},{kind:'otro'}])assert.ok(checkZones(s,[{...ring,...bad}]));
});
test('la manija deja una franja sin marca, con margen a los dos lados',()=>{
  const z=zonesFor({...s,handle:true,handleTop:10,handleHeight:110,handleAngle:90,handleWidth:20,handleOut:44,safety:2},[]);
  assert.equal(z[0].kind,'handle');assert.equal(z[0].top,8);assert.equal(z[0].height,114);assert.ok(z[0].span>30);
});
test('el barrido inverso respeta el dibujo, las zonas y la potencia cero',()=>{
  const params={...s,shift:0,passes:1,reverse:true,power:40,offset:35,pitch:1};
  const m=compute(params),ink={width:2,height:1,data:Uint8Array.from([0,0,0,255,0,0,0,0])};
  assert.equal(route(params,m,0,ink,[]).state,'travel');assert.equal(route(params,m,.75/m.rows,ink,[]).state,'mark');
  assert.equal(route(params,m,.75/m.rows,ink,[ring]).state,'skip');assert.equal(route({...params,power:0},m,.75/m.rows,ink,[]).state,'travel');
});
test('el modelo separa las dos partes del relieve en la unión del plano',()=>{
  const mesh=require('./medidas.js').sections(s,[lug]);
  assert.equal(mesh.length,3);assert.equal(mesh[1].top,65);assert.equal(mesh[1].bottom,89);
  assert.equal(mesh[1].parts.filter(v=>v.delta===6).reduce((sum,v)=>sum+v.hi-v.lo,0),40);
  assert.equal(mesh[2].parts[0].prior,6);assert.equal(mesh[2].parts[0].delta,0);
});
test('dos relieves no se pueden superponer, pero sí una exclusión',()=>{
  assert.ok(checkZones(s,[ring,ring]));assert.equal(checkZones(s,[ring,{...ring,kind:'avoid'}]),'');
  assert.equal(checkZones(s,[ring,{...ring,top:46}]),'');
});
