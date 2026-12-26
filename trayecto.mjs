import Medidas from './medidas.js';
import Vectores from './vectores.js';

const ranges={dia:[25,160],base:[25,160],height:[40,400],lid:[0,100],arc:[1,360],mark:[1,400],
  pitch:[.05,5],offset:[0,400],shift:[-180,180],roller:[5,80],spacing:[5,200],axis:[3,160],
  length:[30,400],clearance:[10,450],gap:[.1,100],passes:[1,10],safety:[0,25]};
const grip={handleTop:[0,400],handleHeight:[5,400],handleAngle:[-180,180],handleOut:[2,120],handleWidth:[1,80],
  handleThick:[1,40],handleGap:[1,30],head:[10,200]};
const materials=['Acero recubierto','Acero sin recubrimiento','Madera','Vidrio o cerámica','Otro'];
const velocidades=[600,1200,2400];
const choques={roller:'un rodillo',table:'la mesa',gantry:'la viga del pórtico',head:'el cabezal'};
export const maxLineas=30000,maxTonos=1500000;
const maxTexto=790000,tramo=20;
const round=n=>Number(n.toFixed(3));
const between=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const whole=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
function only(obj,keys){
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!keys.includes(k)))throw Error('Datos de trabajo no admitidos.');
}
function decode(text,bytes){
  if(typeof text!=='string'||text.length!==4*Math.ceil(bytes/3))throw Error('El diseño no coincide con las medidas.');
  const data=Buffer.from(text,'base64');
  if(data.length!==bytes||data.toString('base64')!==text)throw Error('No se pudo validar el diseño.');
  return data;
}
/** Potencias por columna y velocidades por franja de una tabla de prueba. */
function checkTable(t){
  if(t===undefined)return null;
  only(t,['potencias','avances']);
  if(!Array.isArray(t.potencias)||!whole(t.potencias.length,2,8)||!t.potencias.every(n=>whole(n,1,100))||
    !Array.isArray(t.avances)||!whole(t.avances.length,1,8)||!t.avances.every(n=>whole(n,100,10000)))
    throw Error('Revisá las potencias y las velocidades de la tabla de prueba.');
  return t;
}
/** Trazos en centésimas de mm del marco: [nivel,x0,y0,x1,y1…]. */
function checkLines(list,width,height){
  const W=Math.round(width*100),H=Math.round(height*100);let points=0;
  if(!Array.isArray(list)||!list.length)throw Error('El diseño no tiene ninguna línea.');
  for(const line of list){
    if(!Array.isArray(line)||line.length<5||line.length%2===0||!whole(line[0],1,15))throw Error('No se pudo validar el diseño.');
    points+=(line.length-1)/2;
    if(points>Vectores.maxPuntos)throw Error('El dibujo tiene demasiado detalle. Achicá el marco o simplificalo.');
    for(let i=1;i<line.length;i++)if(!whole(line[i],0,i%2?W:H))throw Error('El dibujo sale del marco.');
  }
  return list.map(Vectores.mm);
}

function cylinder(input,supervisado){
  only(input,['mode','settings','scale','bits','tonos','tabla','zones','speed','filas','lineas']);
  const {settings:s,scale,bits,tonos,zones,lineas}=input,tabla=checkTable(input.tabla);
  only(s,[...Object.keys(ranges),...Object.keys(grip),'handle','reverse','oneWay','material','step','straight','narrow','band']);
  if(![undefined,false,true].includes(s.band)||s.band&&!s.handle)throw Error('Revisá la manija y su abrazadera.');
  if(s.band&&!supervisado)throw Error('Con abrazadera, usá «Grabar» para comprobar el apoyo antes de mover.');
  if(![undefined,true,false].includes(s.step)||s.step&&!(between(s.straight,20,400)&&between(s.narrow,20,400)))throw Error('Revisá las medidas de la parte angosta.');
  if(s.dia!==s.base&&!s.step||!Array.isArray(zones)||zones.some(z=>z?.kind!=='avoid'))
    throw Error('Solo se admite un cuerpo sin relieves, parejo en toda la zona del diseño. Las zonas «No grabar» sí se admiten.');
  if(!between(scale,1,100))throw Error('Ingresá el avance de superficie medido por cada 10 mm de Y (1 a 100 mm).');
  if(!s.gap||!s.clearance)throw Error('En Montaje, completá la luz del pórtico y la distancia real de lente a pieza.');
  if(!Object.entries(ranges).every(([k,limits])=>between(s[k],...limits))||!Number.isInteger(s.passes)||typeof s.handle!=='boolean'||
    typeof s.reverse!=='boolean'||![undefined,true,false].includes(s.oneWay)||!materials.includes(s.material))throw Error('Revisá los parámetros de la pieza y del recorrido.');
  if(s.handle&&!Object.entries(grip).every(([k,limits])=>between(s[k],...limits)))throw Error('Revisá las medidas de la manija y el ancho del cabezal.');
  const m=Medidas.compute(s),error=m.error||Medidas.checkZones(s,zones);
  if(error)throw Error(error);
  if(m.drop>0&&!supervisado)throw Error('Fuera de la parte pareja, usá «Grabar» para revisar el foco y el giro.');
  if(Medidas.tips(s))throw Error('La parte pareja es muy corta para apoyar el termo en los rodillos: puede volcar.');
  if(!s.step&&s.height>s.length||m.top+s.gap>=s.clearance)throw Error('Revisá el apoyo y el espacio para la lente bajo el pórtico.');
  const avoid=Medidas.zonesFor(s,zones);
  if(lineas!==undefined){
    if(bits!==undefined||tonos!==undefined||tabla)throw Error('Datos de trabajo no admitidos.');
    const strokes=Vectores.recortar(checkLines(lineas,m.arc,s.mark),[0,0,m.arc,s.mark],Vectores.huecos(s,m.arc,avoid,Medidas.intervals)).filter(l=>Vectores.largo(l.pts)>.02);
    if(!strokes.length)throw Error('No queda ninguna marca. Revisá el diseño y las exclusiones.');
    const filas=input.filas??[1,strokes.length];
    if(!Array.isArray(filas)||filas.length!==2||!whole(filas[0],1,strokes.length)||!whole(filas[1],filas[0],strokes.length))throw Error(`Elegí trazos entre 1 y ${strokes.length}.`);
    return {m,strokes,filas,rows:strokes.length,dx:s.mark,dy:m.driveArc*10/scale,arc:m.arc};
  }
  const columns=Math.max(1,Math.round(m.arc*8)),pixels=columns*m.rows;
  if(m.rows*s.passes>4000||pixels*s.passes>6000000)throw Error('Demasiadas filas. Reducí el área o las pasadas, o aumentá el paso.');
  if(tabla&&tonos===undefined)throw Error('Falta el dibujo de la tabla de prueba.');
  let raw;
  if(tonos!==undefined){
    if(bits!==undefined||pixels>maxTonos)throw Error('El diseño con tonos es demasiado grande. Reducí el marco o aumentá el paso.');
    const data=decode(tonos,Math.ceil(pixels/2));
    raw=pos=>pos%2?data[pos>>1]>>4:data[pos>>1]&15;
  }else{
    const data=decode(bits,Math.ceil(pixels/8));
    raw=pos=>data[pos>>3]&(1<<(pos%8))?15:0;
  }
  const filas=input.filas??[1,m.rows];
  if(!Array.isArray(filas)||filas.length!==2||!whole(filas[0],1,m.rows)||!whole(filas[1],filas[0],m.rows))throw Error(`Elegí filas entre 1 y ${m.rows}.`);
  function tone(row,col){
    const value=raw(row*columns+col);
    if(!value)return 0;
    const depth=s.offset+(row+.5)*s.mark/m.rows,angle=s.shift+((col+.5)/columns-.5)*s.arc;
    return avoid.some(z=>depth>=z.top&&depth<=z.top+z.height&&Math.abs(Medidas.normalize(angle-z.angle))<=(z.span+s.arc/columns)/2)?0:value;
  }
  return {m,columns,tone,tabla,filas,rows:m.rows,dx:s.mark,dy:m.driveArc*10/scale,arc:m.arc};
}
/** Extremos que recorre cada prueba, medidos desde la posición del cabezal. */
function limits(input,origin,part){
  const s=input.settings;
  if(input.mode==='area'){
    const lo=[0,1].map(i=>Math.max(0,origin.work[i]-origin.machine[i])),hi=[0,1].map(i=>Math.min(400,400+origin.work[i]-origin.machine[i]));
    const at=(v,i)=>round(v-origin.work[i]);
    return {min:lo.map((v,i)=>at(v+input.margen,i)),max:hi.map((v,i)=>at(v-input.margen,i))};
  }
  if(input.mode==='cuerpo'){
    const tall=Medidas.useful(s),whole={...s,offset:0,mark:tall},turn=Medidas.swing(whole,Medidas.compute(whole)),f=Medidas.room(s,turn.free);
    const start=s.shift-s.arc/2,mm=part.m.driveArc/s.arc*10/input.scale;
    if(!f)throw Error('La manija no deja girar el termo con este montaje.');
    if(f.span>=360)return {min:[-s.offset,0],max:[tall-s.offset,round(360*mm)]};
    const lo=((f.lo-start)%360+540)%360-180;
    if(lo>1e-6||lo+f.span<-1e-6)throw Error('El comienzo del diseño está donde la manija choca. Acomodá el diseño primero.');
    return {min:[-s.offset,round(lo*mm)],max:[tall-s.offset,round((lo+f.span)*mm)]};
  }
  return {min:[0,0],max:[part.dx,part.dy]};
}

export function trayecto(input,origin,laser=null,{supervisado=false}={}){
  const mode=input?.mode,speed=input?.speed??600;
  if(!velocidades.includes(speed))throw Error('Elegí una velocidad de prueba de 600, 1200 o 2400 mm/min.');
  let part;
  if(mode==='vacio'){only(input,['mode']);part={dx:10,dy:10}}
  else if(mode==='area'){
    only(input,['mode','speed','margen','relleno']);
    if(!whole(input.margen,0,50)||typeof input.relleno!=='boolean')throw Error('Elegí un margen de 0 a 50 mm.');
    part={};
  }else if(['marco','cuerpo','barrido'].includes(mode))part=cylinder(input,supervisado);
  else throw Error('Elegí primero una prueba sin láser.');
  if(laser&&mode!=='barrido')throw Error('Primero hay que probar el recorrido completo sin láser.');
  const {m,arc,rows,columns,tone,tabla,filas,strokes}=part,s=input.settings,sweep=mode==='barrido',raster=sweep&&!strokes;
  if(s?.handle&&mode!=='cuerpo'){
    const {hit}=Medidas.swing(s,m);
    if(hit)throw Error(`La manija choca con ${choques[hit]} en este recorrido. Acomodá el diseño o cambiá el montaje.`);
  }
  if(laser&&tabla)laser={power:Math.max(...tabla.potencias),feed:Math.max(...tabla.avances)};
  if(laser&&(!whole(laser.power,1,100)||!whole(laser.feed,100,10000)||(laser.min!==undefined&&!whole(laser.min,1,laser.power))))
    throw Error('Definí potencia de 1 a 100 % y velocidad de 100 a 10 000 mm/min, ambas enteras. La mínima no puede superar a la máxima.');
  const {min,max}=limits(input,origin,part);
  for(const p of [origin.work,origin.machine])for(const i of [0,1]){
    const axis='XY'[i];
    if(!p||!Number.isFinite(p[i]))throw Error('No se conoce la posición de inicio.');
    if(p[i]+min[i]<-1e-6)throw Error(`El recorrido sale del área: faltan ${round(-p[i]-min[i])} mm antes del inicio. Llevá el cabezal hacia ${axis} +.`);
    if(p[i]+max[i]>400+1e-6)throw Error(`El recorrido sale del área de 400 × 400 mm por ${round(p[i]+max[i]-400)} mm. Llevá el cabezal hacia ${axis} −.`);
  }
  const [x0,y0]=origin.work,lines=['M5 S0'],guia=[0];
  const dry=mode==='vacio'?300:speed,fastest=laser?laser.feed:dry;
  const proof=raster?Buffer.alloc(Math.ceil(rows*columns/8)):null;
  const low=(laser?.min??1)*10,high=(laser?.power??0)*10;
  // Siguiendo líneas se avanza en los dos ejes: la velocidad se reparte para que sea pareja sobre la superficie.
  const surface=laser&&strokes&&sweep?laser.feed*input.scale/10:0;
  const along=(ax,ay)=>Math.max(50,Math.min(10000,Math.round(surface*Math.hypot(ax,ay)/Math.hypot(ax,ay*input.scale/10))));
  const strength=level=>!laser?0:strokes?Math.max(1,Math.round((laser.min??0)*10+(high-(laser.min??0)*10)*level/15)):tabla?tabla.potencias[Math.min(level,tabla.potencias.length)-1]*10:input.tonos===undefined?high:Math.max(1,Math.round(low+(high-low)*level/15));
  let x=x0,y=y0,marks=0,peak=0,current=0,feed=fastest,quickest=0;
  function push(line){
    if(lines.length>=maxLineas)throw Error('Diseño demasiado complejo. Achicá el marco, aumentá el paso de fila o simplificá la imagen.');
    lines.push(line);guia.push(current);
  }
  function move(a,b,level=0){
    const X=round(x0+a),Y=round(y0+b);
    if(X===x&&Y===y)return;
    if(level&&raster&&X!==x)throw Error('El marcado debe avanzar solo sobre el rodillo.');
    // Los tramos cortos evitan que una sola orden tenga a la máquina ocupada demasiado tiempo.
    const parts=Math.ceil(Math.hypot(X-x,Y-y)/tramo),fromX=x,fromY=y,power=level?strength(level):0;
    const pace=level?surface?along(X-x,Y-y):feed:Math.min(speed,feed,dry);
    if(level&&laser)quickest=Math.max(quickest,pace);
    for(let i=1;i<=parts;i++){
      const nx=round(fromX+(X-fromX)*i/parts),ny=round(fromY+(Y-fromY)*i/parts);
      if(level){marks++;peak=Math.max(peak,power)}
      push(`G1 ${raster&&nx===x?'':`X${nx} `}Y${ny} F${pace} S${power}`);
      x=nx;y=ny;
    }
  }
  if(sweep&&strokes){
    if(laser)push('M4 S0');
    for(let pass=0;pass<s.passes;pass++){
      for(let i=filas[0]-1;i<filas[1];i++){
        const {nivel,pts}=strokes[i],at=k=>[pts[k+1]*max[0]/s.mark,pts[k]*max[1]/arc];
        current=pass*rows+i+1;
        move(...at(0));
        for(let k=2;k<pts.length;k+=2)move(...at(k),nivel);
      }
      push('M5 S0');move(0,0);
      if(laser&&pass+1<s.passes)push('M4 S0');
    }
  }else if(!raster){
    move(min[0],min[1]);move(max[0],min[1]);move(max[0],max[1]);move(min[0],max[1]);move(min[0],min[1]);
    if(input.relleno){
      const steps=Math.max(1,Math.round((max[0]-min[0])/50));
      for(let i=0;i<=steps;i++){const a=min[0]+(max[0]-min[0])*i/steps;move(a,i%2?max[1]:min[1]);move(a,i%2?min[1]:max[1])}
    }
  }else{
    const levels=new Uint8Array(rows*columns);
    for(let row=filas[0]-1;row<filas[1];row++)for(let col=0;col<columns;col++){
      const pos=row*columns+col,level=tone(row,col);
      if(level){levels[pos]=level;proof[pos>>3]|=1<<(pos%8)}
    }
    if(laser)push('M4 S0');
    for(let pass=0;pass<s.passes;pass++){
      for(let row=filas[0]-1;row<filas[1];row++){
        const back=Medidas.backwards(s,row),a=max[0]*(row+.5)/rows,edge=i=>max[1]*(back?columns-i:i)/columns;
        current=pass*rows+row+1;
        // La franja de arriba de la tabla lleva los rótulos: usa la velocidad más lenta.
        if(laser&&tabla){const band=Math.floor(row*(tabla.avances.length+1)/rows);feed=band?tabla.avances[band-1]:Math.min(...tabla.avances)}
        move(a,edge(0));
        let on=0;
        for(let i=0;i<columns;i++){
          const next=levels[row*columns+(back?columns-i-1:i)];
          if(next!==on){move(a,edge(i),on);on=next}
        }
        move(a,edge(columns),on);
      }
      push('M5 S0');move(0,0);
      if(laser&&pass+1<s.passes)push('M4 S0');
    }
    if(!proof.some(Boolean))throw Error('No queda ninguna marca. Revisá el diseño, las exclusiones y el paso de fila.');
  }
  move(0,0);push('M5 S0');
  const gcode=lines.join('\n');
  if(gcode.length>maxTexto)throw Error('Diseño demasiado complejo. Achicá el marco, aumentá el paso de fila o simplificá la imagen.');
  return {gcode,guia,mode:laser?'grabado':mode,feed:laser?quickest:fastest,superficie:surface,trazos:sweep&&!!strokes,power:laser?peak:0,minPower:laser&&strokes?strength(Math.min(...strokes.map(l=>l.nivel))):laser&&input.tonos!==undefined?tabla?Math.min(...tabla.potencias)*10:low:peak,
    marks,min:min.map(v=>Math.min(0,v)),max:max.map(v=>Math.max(0,v)),dx:max[0]-min[0],dy:max[1]-min[1],arc,tabla,handle:!!s?.handle,relleno:!!input.relleno,
    band:!!s?.band,drop:m?.drop||0,material:s?.material,scale:input.scale,offset:s?.offset,angle:s&&Medidas.normalize(s.shift-s.arc/2),filas,
    rows:sweep?rows:0,passes:sweep?s.passes:1,columns,preview:sweep&&strokes?JSON.stringify(Vectores.enteros(strokes,arc,s.mark)):proof?.toString('base64')};
}
