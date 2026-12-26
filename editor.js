'use strict';
const $=id=>document.getElementById(id);
const fmt=new Intl.NumberFormat('es-AR',{maximumFractionDigits:2}).format;
const scene=$('scene'), draw=crearEscena(scene), panel=document.querySelector('.settings');
const fields=[...panel.querySelectorAll('input:not([type=file]),select,textarea')].filter(el=>!el.closest('#resizeFrame'));
const cam={view:'piece',zoom:1,yaw:0,tilt:.12,detail:false,sim:false,playing:false};
const photos={art:null,ref:null,nc:null};
const texture=document.createElement('canvas'), layer=document.createElement('canvas');
const tc=texture.getContext('2d',{willReadFrequently:true}),lc=layer.getContext('2d',{willReadFrequently:true});
let s,m,p=0,raf=0,stamp=0,drag=null,valid=false,busy=false,empty=false;
const imageMode=()=>['image','both'].includes($('kind').value),fileMode=()=>$('kind').value==='gcode';
/** El diseño se recorre siguiendo líneas en vez de fila por fila. */
const lineMode=()=>fileMode()||$('kind').value!=='table'&&$('method').value!=='rows';
function values(){return Object.fromEntries(fields.map(el=>[el.id,el.type==='checkbox'?el.checked:el.type==='number'?(el.value===''?null:el.valueAsNumber):el.value]))}
const defaults=values(),names={dip:'Depresión',rise:'Elevación',avoid:'Sin marca',handle:'Manija'};
let zones=[],ink,masked=false,pending=0,placing=null,artCache=null;
const main=document.querySelector('main'),sections=[...panel.querySelectorAll('[data-section]')];
function chooseSection(id,scroll=true){
  for(const b of sections){
    const current=b.dataset.section===id;
    b.setAttribute('aria-pressed',String(current));$(b.dataset.section).hidden=!current;
  }
  const i=stepOrder.indexOf(id);
  $('prevStep').hidden=!i;$('nextStep').textContent=stepOrder[i+1]?`Seguir con ${stepNames[stepOrder[i+1]]}`:'Ir a grabar';
  $('controls').scrollTop=0;
  if(scroll&&$('toView').offsetWidth)panel.scrollIntoView({block:'start'});
}
for(const b of sections)b.onclick=()=>chooseSection(b.dataset.section);
const stepNames={pieceSettings:'Pieza',artSettings:'Diseño',rigSettings:'Montaje',pathSettings:'Recorrido'},stepOrder=Object.keys(stepNames);
const artTabs=[...document.querySelectorAll('[data-arttab]')];
function chooseArtTab(id){
  for(const b of artTabs){const on=b.dataset.arttab===id;b.setAttribute('aria-selected',String(on));$(b.dataset.arttab).hidden=!on}
}
for(const b of artTabs)b.onclick=()=>chooseArtTab(b.dataset.arttab);
function currentStep(){return stepOrder.findIndex(id=>!$(id).hidden)}
$('prevStep').onclick=()=>chooseSection(stepOrder[currentStep()-1]);
$('nextStep').onclick=()=>{const next=stepOrder[currentStep()+1];if(next)chooseSection(next);else $('physical').click()};
function expand(on){
  main.classList.toggle('expanded',on);
  $('expand').setAttribute('aria-pressed',String(on));$('expand').textContent=on?'Ver ajustes':'Ampliar';
}
$('expand').onclick=()=>expand(!main.classList.contains('expanded'));
$('edit').onclick=()=>{panel.scrollIntoView({block:'start'});sections.find(b=>b.getAttribute('aria-pressed')==='true').focus({preventScroll:true})};
$('toView').onclick=()=>{$('workspace').scrollIntoView({block:'start'});scene.focus({preventScroll:true})};
$('about').onclick=()=>$('help').showModal();
$('physical').onclick=()=>$('help').showModal();
$('export').onclick=()=>$('downloads').showModal();
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog[open]')&&main.classList.contains('expanded'))expand(false);
});
let statusTimer;
new MutationObserver(()=>{
  clearTimeout(statusTimer);
  if($('status').textContent)statusTimer=setTimeout(()=>{$('status').textContent=''},6000);
}).observe($('status'),{childList:true});
function zoneControls(){
  $('zoneList').replaceChildren();
  for(const [i,z] of zones.entries()){
    const box=document.createElement('details'),title=document.createElement('summary'),grid=document.createElement('div');
    box.open=true;title.textContent=`${i+1}. ${names[z.kind]}`;grid.className='fields';box.append(title,grid);
    const props=[['top','Desde la boca (mm)',0,400],['height','Alto (mm)',.1,400],['angle','Centro (°)',-180,180],['span','Arco (°)',1,360]];
    if(z.kind!=='avoid')props.push(['amount',z.kind==='dip'?'Profundidad (mm)':'Saliente (mm)',.1,60]);
    for(const [key,name,min,max] of props){
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=name;Object.assign(input,{type:'number',min,max,step:.1,required:true,value:z[key]});input.dataset.field=key;
      input.oninput=()=>{z[key]=input.valueAsNumber;input.setAttribute('aria-invalid',String(!input.validity.valid));update()};
      label.append(input);grid.append(label);
    }
    const remove=document.createElement('button');remove.textContent='Quitar zona';remove.onclick=()=>{zones.splice(i,1);zoneControls();update()};
    const place=document.createElement('button');place.textContent='Ubicar en el plano';place.className='span';place.onclick=()=>startPlacing(z);
    grid.append(remove,place);$('zoneList').append(box);
  }
  for(const b of document.querySelectorAll('[data-add]'))b.disabled=zones.length>=12;
}
for(const b of document.querySelectorAll('[data-add]'))b.onclick=()=>{
  const kind=b.dataset.add,unit=Math.max(1,Math.floor((+$('height').value||205)/14));
  let top=unit;
  while(top<unit*13&&zones.some(z=>z.top<top+unit&&z.top+z.height>top))top+=unit;
  zones.push({kind,top,height:unit,amount:3,angle:0,span:kind==='avoid'?40:360});
  zoneControls();update();$('zoneList').lastElementChild.querySelector('input').focus();
};
$('seeZones').onclick=()=>{view('plan');scene.scrollIntoView({block:'center'})};
function startPlacing(target){
  if(!valid){$('issue').scrollIntoView({block:'center'});return}
  stop();cam.sim=false;p=0;view('plan');placing=target;
  const label=target==='design'?'el diseño':target==='handle'?'la manija':'la zona';
  $('note').textContent=`Tocá el centro de la posición para ${label} · Esc para cancelar`;
  scene.style.cursor='crosshair';scene.focus({preventScroll:true});scene.scrollIntoView({block:'center'});
}
$('placeHandle').onclick=()=>startPlacing('handle');$('placeDesign').onclick=()=>startPlacing('design');
/** Punto del plano, de 0 a 1 en cada eje. */
function planPoint(e){
  const {x,y,sw,sh}=cam.plane,rect=scene.getBoundingClientRect();
  return [((e.clientX-rect.left)*scene.width/rect.width-x)/sw,((e.clientY-rect.top)*scene.height/rect.height-y)/sh];
}
function overDesign(e){
  if(!valid||!cam.plane)return false;
  const [u,v]=planPoint(e),depth=v*s.height,angle=(u-.5)*360;
  return u>=0&&u<=1&&depth>=s.offset&&depth<=s.offset+s.mark&&Math.abs(Medidas.normalize(angle-s.shift))<=s.arc/2;
}
function moveDesign(offset,shift){
  $('offset').value=Math.max(0,Math.min(s.height-s.mark,offset)).toFixed(1);$('shift').value=Medidas.normalize(shift).toFixed(1);
  feedback($('offset'));feedback($('shift'));update();
}
scene.onclick=e=>{
  if(!placing||!valid)return;
  const [u,v]=planPoint(e);
  if(u<0||u>1||v<0||v>1)return;
  const h=placing==='design'?s.mark:placing==='handle'?s.handleHeight:placing.height;
  const top=+Math.max(0,Math.min(s.height-h,s.height*v-h/2)).toFixed(1),angle=+((u-.5)*360).toFixed(1);
  if(placing==='design'){$('offset').value=top;$('shift').value=angle}
  else if(placing==='handle'){$('handleTop').value=top;$('handleAngle').value=angle}
  else{Object.assign(placing,{top,angle});zoneControls()}
  update();
};
function shape(c,w,h){
  const r=Math.min(w,h)*.45;c.lineWidth=Math.max(1,r*.12);c.beginPath();
  switch(s.shape){
    case 'Estrella':for(let i=0;i<10;i++){
      const a=i*Math.PI/5,t=i%2?.47*r:r;c.lineTo(t*Math.sin(a),-t*Math.cos(a));
    }c.closePath();c.fill();break;
    case 'Corazón':c.moveTo(0,r*.85);c.bezierCurveTo(-1.9*r,-.42*r,-.6*r,-1.3*r,0,-.5*r);c.bezierCurveTo(.6*r,-1.3*r,1.9*r,-.42*r,0,r*.85);c.fill();break;
    case 'Anillo':c.arc(0,0,r,0,2*Math.PI);c.stroke();break;
    case 'Marco':c.strokeRect(-w*.46,-h*.46,w*.92,h*.92);break;
    case 'Rombo':c.moveTo(0,-r);c.lineTo(.43*w,0);c.lineTo(0,r);c.lineTo(-.43*w,0);c.closePath();c.stroke();break;
    case 'Círculo lleno':c.arc(0,0,Math.min(w,h)/2,0,2*Math.PI);c.fill();break;
    case 'Rectángulo lleno':c.fillRect(-w/2,-h/2,w,h);break;
    case 'Adorno':for(const j of [-1,0,1]){const v=w*(j?.45:.28);c.fillRect(-v,h*j*.25,2*v,h*.065)}break;
  }
}
function croppedPart(ph,baseW,baseH){
  const part=(s.trim&&ph&&cropOf(ph))||{x:0,y:0,w:baseW,h:baseH};
  const l=part.w*s.cropLeft/100,r=part.w*s.cropRight/100,t=part.h*s.cropTop/100,b=part.h*s.cropBottom/100;
  return {x:part.x+l,y:part.y+t,w:Math.max(part.w*.05,part.w-l-r),h:Math.max(part.h*.05,part.h-t-b)};
}
function artFit(boxW,boxH,spanW,spanH){
  const fx=boxW/Math.max(1e-6,spanW),fy=boxH/Math.max(1e-6,spanH);
  const k=s.artStretch==='cover'?Math.max(fx,fy):Math.min(fx,fy);
  return s.artStretch==='fill'?[fx,fy]:[k,k];
}
function build(){
  const key=JSON.stringify([s.height,m.circ,s.arc,s.mark,s.shift,s.offset,s.mirror,s.ink,s.kind,s.text,s.font,s.bold,s.threshold,s.negative,s.shape,m.avoid,s.brightness,s.contrast,s.rotation,s.artZoom,
    s.artStretch,s.artScaleX,s.artScaleY,s.artOffsetX,s.artOffsetY,s.artSkewX,s.cropTop,s.cropBottom,s.cropLeft,s.cropRight,
    s.tone,s.dither,s.trim,s.flip,s.fill,s.stroke,s.align,s.letter,s.pitch,s.testPowerMin,s.testPowerMax,s.testPowers,s.testFeedMin,s.testFeedMax,s.testFeeds,lineMode()&&s.method]);
  if(artCache?.key===key&&artCache.photo===photos.art&&artCache.nc===photos.nc){Object.assign(m,artCache.made);return}
  const density=Math.min(3,1000/Math.max(m.circ,s.height));
  texture.width=Math.round(m.circ*density);texture.height=Math.round(s.height*density);
  const w=layer.width=Math.max(1,Math.round(m.arc*8));
  const h=layer.height=Math.max(1,Math.round(s.mark*8));
  lc.translate(w/2,h/2);if(s.mirror)lc.scale(-1,1);
  lc.fillStyle=lc.strokeStyle=s.ink;let lines=null;
  const real=lineMode()&&s.method==='contour'&&imageMode()&&photos.art?svgLines(photos.art):null,fileLines=fileMode()&&photos.nc?.data;
  const sx=(s.artZoom/100)*(s.artScaleX/100),sy=(s.artZoom/100)*(s.artScaleY/100);
  const skew=Math.tan(s.artSkewX*Math.PI/180);
  if(fileLines||real){
    // Líneas verdaderas: no pasan por píxeles.
    const src=fileLines?{w:fileLines.ancho,h:fileLines.alto}:{w:photos.art.img.width,h:photos.art.img.height};
    const part=fileLines?{x:0,y:0,...src}:croppedPart(photos.art,src.w,src.h),box=s.kind==='both'?s.mark*.64:s.mark;
    const radians=s.rotation*Math.PI/180,cos=Math.abs(Math.cos(radians)),sin=Math.abs(Math.sin(radians));
    const [fx,fy]=artFit(m.arc,box,part.w*cos+part.h*sin,part.w*sin+part.h*cos);
    let mat=Vectores.mover(m.arc/2,s.mark/2);
    if(s.mirror)mat=Vectores.por(mat,Vectores.escalar(-1,1));
    mat=Vectores.por(mat,Vectores.mover(m.arc*s.artOffsetX/100,box*s.artOffsetY/100+(s.kind==='both'?-s.mark*.17:0)));
    mat=Vectores.por(mat,[1,0,skew,1,0,0]);
    mat=Vectores.por(mat,Vectores.escalar(fx*sx,fy*sy));
    mat=Vectores.por(mat,Vectores.girar(s.rotation));if(s.flip)mat=Vectores.por(mat,Vectores.escalar(1,-1));
    mat=Vectores.por(mat,Vectores.mover(-part.x-part.w/2,-part.y-part.h/2));
    lines=(fileLines?fileLines.lineas:real).map(l=>{
      // Partido en dos, un círculo no se aplasta al simplificar.
      const pts=Vectores.aplicar(mat,l.pts),half=2*Math.floor(pts.length/4);
      return {...l,pts:Vectores.simplificar(pts.slice(0,half+2),.02).concat(Vectores.simplificar(pts.slice(half),.02).slice(2))};
    });
  }else if(imageMode()&&photos.art){
    const im=photos.art.img,ih=s.kind==='both'?h*.64:h,radians=s.rotation*Math.PI/180;
    const part=croppedPart(photos.art,im.width,im.height);
    const cos=Math.cos(radians),sin=Math.sin(radians);
    const spanW=Math.abs(part.w*cos)+Math.abs(part.h*sin),spanH=Math.abs(part.w*sin)+Math.abs(part.h*cos);
    const [fx,fy]=artFit(w,ih,spanW,spanH);
    lc.save();
    lc.translate(w*s.artOffsetX/100,ih*s.artOffsetY/100+(s.kind==='both'?-h*.17:0));
    lc.transform(1,0,skew,1,0,0);
    lc.scale(fx*sx,fy*sy);
    lc.rotate(radians);if(s.flip)lc.scale(1,-1);
    lc.drawImage(im,part.x,part.y,part.w,part.h,-part.w/2,-part.h/2,part.w,part.h);lc.restore();
    repaint(w,h,data=>s.tone==='bw'?Trazos.umbral(data,s):Trazos.tonos(data,w,h,s,Math.max(1,Math.round(m.arc/s.pitch)),m.rows));
  }
  if(['text','both'].includes(s.kind)&&s.text.trim()){
    lc.font=`${s.bold?'bold':'normal'} 120px ${s.font}`;
    if('letterSpacing' in lc)lc.letterSpacing=s.letter+'px';
    const lines=s.text.trim().split('\n').slice(0,5).map(t=>t.trim()),sizes=lines.map(t=>lc.measureText(t));
    const wide=Math.max(1,...sizes.map(z=>z.width)),up=Math.max(1,sizes[0].actualBoundingBoxAscent),down=Math.max(0,sizes.at(-1).actualBoundingBoxDescent);
    const step=138,height=up+down+step*(lines.length-1);
    const ratio=Math.min(w*.97/wide,h*(s.kind==='both'?.29:.92)/Math.max(height,1));
    lc.save();lc.translate(0,s.kind==='both'?h*.33:0);lc.scale(ratio,ratio);
    lines.forEach((line,i)=>lc.fillText(line,s.align==='left'?-wide/2:s.align==='right'?wide/2-sizes[i].width:-sizes[i].width/2,up-height/2+step*i));lc.restore();
    if('letterSpacing' in lc)lc.letterSpacing='0px';
  }
  if(s.kind==='shape')shape(lc,w,h);
  if(s.kind==='table'){
    const t=Trazos.tabla(s),grid=Trazos.celdas(t,w,h),label=(text,x,y,room)=>{
      const size=lc.measureText(text).width*Math.min(grid.ch*.62,40)/40;
      lc.save();lc.translate(x,y);const k=Math.min(grid.ch*.62,40)/40*Math.min(1,room/size);lc.scale(k,k);lc.fillText(text,0,0);lc.restore();
    };
    lc.save();lc.translate(-w/2,-h/2);lc.font='bold 40px Arial';lc.textAlign='center';lc.textBaseline='middle';
    label('% / mm',grid.side/2,grid.ch/2,grid.side*.9);
    t.potencias.forEach((n,i)=>label(String(n),grid.side+grid.cw*(i+.5),grid.ch/2,grid.cw*.8));
    t.avances.forEach((n,j)=>label(String(n),grid.side/2,grid.ch*(j+1.5),grid.side*.86));
    lc.restore();
    repaint(w,h,data=>Trazos.rellenarTabla(data,w,h,t));
  }else if(s.fill==='outline'&&outlined())repaint(w,h,data=>Trazos.contorno(data,w,h,s.stroke*8));
  m.lines=m.path=null;
  if(lineMode())return buildLines(w,h,lines,key);
  const visible=pic=>{for(let i=3;i<pic.data.length;i+=4)if(pic.data[i])return true;return false};
  ink=lc.getImageData(0,0,w,h);empty=!visible(ink);masked=false;
  if(m.avoid.length&&!empty){
    lc.resetTransform();
    for(const z of m.avoid)for(const [lo,hi] of Medidas.intervals(z))for(const turn of [-360,0,360]){
      const x=Math.floor(w*(.5+(lo+turn-s.shift)/s.arc)),y=Math.floor(h*(z.top-s.offset)/s.mark);
      lc.clearRect(x,y,Math.ceil(w*(.5+(hi+turn-s.shift)/s.arc))-x,Math.ceil(h*(z.top+z.height-s.offset)/s.mark)-y);
    }
    ink=lc.getImageData(0,0,w,h);masked=!visible(ink);
  }
  if(s.kind==='table'){
    // Solo para la vista: los niveles guardan un número de columna, no un tono.
    const pic=new ImageData(new Uint8ClampedArray(ink.data),w,h);
    for(let i=3;i<pic.data.length;i+=4)if(pic.data[i])pic.data[i]=80+175*pic.data[i]/17/s.testPowers;
    lc.putImageData(pic,0,0);
  }
  wrap(tc,layer);m.texture=tc.getImageData(0,0,texture.width,texture.height);
  keep(key);
}
function keep(key){artCache={key,photo:photos.art,nc:photos.nc,made:{texture:m.texture,lines:m.lines,path:m.path}}}
/** Arma el recorrido por líneas y lo dibuja. Lo que ya está en la capa se traza por el borde o por el centro. */
function buildLines(w,h,lines,key){
  const drawn=fileMode()?null:lc.getImageData(0,0,w,h).data;
  const traced=drawn?Vectores[s.method==='center'?'centro':'contornos'](drawn,w,h,8):[];
  const marco=[0,0,m.arc,s.mark],all=Vectores.recortar((lines||[]).concat(traced),marco);
  empty=!all.length;
  const free=Vectores.recortar(all,marco,Vectores.huecos(s,m.arc,m.avoid,Medidas.intervals));
  masked=!empty&&!free.length;
  // Un archivo G-code conserva su orden; lo demás se ordena para acortar los traslados.
  m.units=Vectores.enteros(fileMode()?free:Vectores.ordenar(free),m.arc,s.mark);
  m.lines=m.units.map(Vectores.mm);m.path=Vectores.camino(m.lines);
  lc.resetTransform();lc.clearRect(0,0,w,h);strokeLines(lc,0,m.path.segs.length);
  ink=lc.getImageData(0,0,w,h);
  wrap(tc,layer);m.texture=tc.getImageData(0,0,texture.width,texture.height);
  keep(key);artCache.made.units=m.units;
}
/** Dibuja los tramos con láser desde `from` hasta `to`, más anchos que el haz para que se vean. */
function strokeLines(c,from,to,part=1){
  c.strokeStyle=s.ink;c.lineCap=c.lineJoin='round';c.lineWidth=Math.max(3,12/(texture.width/m.circ));
  for(let i=from;i<to;){
    const first=m.path.segs[i];if(!first.on){i++;continue}
    c.globalAlpha=.35+.65*m.lines[first.i].nivel/15;c.beginPath();c.moveTo(first.x*8,first.y*8);
    for(;i<to&&m.path.segs[i].on&&m.path.segs[i].i===first.i;i++){const g=m.path.segs[i],t=i===to-1?part:1;c.lineTo((g.x+g.dx*t)*8,(g.y+g.dy*t)*8)}
    c.stroke();
  }
  c.globalAlpha=1;
}
const doneLayer=document.createElement('canvas'),doneTexture=document.createElement('canvas');
let doneState={};
/** Lo ya grabado en la simulación por líneas. Agrega solo lo nuevo mientras avanza. */
function donePart(at){
  const same=doneState.path===m.path&&doneState.ink===s.ink&&at.seg>=doneState.seg;
  if(!same){doneLayer.width=layer.width;doneLayer.height=layer.height;doneTexture.width=texture.width;doneTexture.height=texture.height;doneState={path:m.path,ink:s.ink,seg:0}}
  const c=doneLayer.getContext('2d'),t=doneTexture.getContext('2d',{willReadFrequently:true});
  strokeLines(c,doneState.seg,at.seg+1,at.t);doneState.seg=at.seg;
  wrap(t,doneLayer);
  return {canvas:doneTexture,data:cam.view==='plan'?null:t.getImageData(0,0,texture.width,texture.height)};
}
/** Trazos de un SVG, en píxeles de la imagen, o null si hay que trazar su contorno. */
function svgLines(ph){
  if(ph.lines!==undefined)return ph.lines;
  ph.lines=null;
  if(/^data:image\/svg\+xml/i.test(ph.url))try{
    const text=new TextDecoder().decode(Uint8Array.from(atob(ph.url.split(',')[1]),c=>c.charCodeAt(0)));
    const doc=new DOMParser().parseFromString(text,'image/svg+xml');
    if(!doc.querySelector('parsererror'))ph.lines=Vectores.svg(doc.documentElement,ph.img.width,ph.img.height);
  }catch{/* Si no se puede leer, se traza la imagen. */}
  return ph.lines;
}
/** Filas del barrido, o trazos si se siguen líneas. */
const steps=()=>m.lines?m.lines.length:m.rows,stepName=n=>(m.lines?'trazo':'fila')+(n===1?'':'s');
function position(at){
  if(!m.lines)return Medidas.route(s,m,at,ink,m.avoid);
  const pass=Math.min(s.passes-1,Math.floor(at*s.passes)),part=at*s.passes-pass,l=Vectores.lugar(m.path,part);
  return {pass,part,row:l.i,across:l.x/m.arc,depth:s.offset+l.y,angle:Medidas.normalize(s.shift+(l.x/m.arc-.5)*s.arc),state:l.on&&s.power!==0?'mark':'travel',at:l};
}
/** Aplica una conversión al dibujo y lo deja del color de la marca. */
function repaint(w,h,change){
  const pic=lc.getImageData(0,0,w,h),data=pic.data,color=parseInt(s.ink.slice(1),16);
  change(data);
  for(let j=0;j<data.length;j+=4){data[j]=color>>16;data[j+1]=(color>>8)&255;data[j+2]=color&255}
  lc.putImageData(pic,0,0);
}
const outlined=()=>$('kind').value!=='table'&&(!imageMode()||$('tone').value==='bw');
function cropOf(ph){
  if(ph.crop!==undefined)return ph.crop;
  const k=Math.min(1,900/Math.max(ph.img.width,ph.img.height)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(ph.img.width*k));c.height=Math.max(1,Math.round(ph.img.height*k));
  const x=c.getContext('2d');x.drawImage(ph.img,0,0,c.width,c.height);
  const r=Trazos.recorte(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);
  return ph.crop=r&&{x:r.x/k,y:r.y/k,w:Math.min(ph.img.width-r.x/k,r.w/k),h:Math.min(ph.img.height-r.y/k,r.h/k)};
}
function wrap(c,source,fraction=1){
  const width=c.canvas.width,height=c.canvas.height;
  const dw=width*s.arc/360,dh=height*s.mark/s.height;
  c.clearRect(0,0,width,height);
  for(const step of [-1,0,1]){
    const x=width*(step+.5+s.shift/360)-dw/2,y=height*s.offset/s.height;
    c.save();c.beginPath();c.rect(x,y,dw,dh*fraction);c.clip();c.drawImage(source,x,y,dw,dh);c.restore();
  }
}
function paint(){
  if(!s||!m)return;
  const scan=position(p);
  cam.done=m.lines&&cam.sim&&scan.pass===0&&scan.part<1?donePart(scan.at):null;
  cam.grid=$('grid').checked;cam.dims=$('dims').checked;cam.safe=printableZone();
  const zoomText=Math.round(cam.zoom*100)+' %';
  if($('zoomValue').textContent!==zoomText)$('zoomValue').textContent=zoomText;
  cam.hit=m.turn.at(cam.sim?scan.angle:s.shift-s.start);
  draw(s,m,cam,texture,scan);
  $('progress').value=Math.round(p*100000);$('percent').value=fmt(p*100)+' %';
  const passLabel=cam.sim?`Pasada ${scan.pass+1} de ${s.passes}`:'Resultado final';
  if($('passInfo').textContent!==passLabel)$('passInfo').textContent=passLabel;
  const state=cam.sim&&cam.hit?`La manija choca con ${clashNames[cam.hit]}`:scan.block?`Exclusión: ${names[scan.block]}`:scan.state==='mark'?'Marca':'Traslado sin marca';
  $('position').textContent=cam.sim?`${p===1?'Fin':state} · ${m.lines?'Trazo':'Fila'} ${scan.row+1}/${steps()} · ${fmt(scan.depth)} mm · ${fmt(scan.angle)}°`:`${steps()} ${stepName(steps())} · ${fmt(m.minutes)} min teóricos`;
  const label=cam.playing?'Pausar':p>0&&p<1?'Continuar':'Simular recorrido';
  if($('play').textContent!==label)$('play').textContent=label;
}
function clashInfo(){
  const box=$('clash'),hit=valid&&m.turn.hit;box.hidden=!hit;if(!hit)return;
  const deg=n=>fmt(Math.round(Medidas.normalize(n)))+'°',free=m.turn.free.map(f=>`de ${deg(f.lo)} a ${deg(f.lo+f.span)}`);
  $('clashTitle').textContent=`La manija choca con ${clashNames[hit]}`;
  $('clashText').textContent=free.length?`El diseño va de ${deg(s.shift-s.arc/2)} a ${deg(s.shift+s.arc/2)}. Con este montaje se puede grabar ${free.join(' o ')}.`:'Con este montaje el termo no puede girar. Probá con rodillos más altos o más separados, y revisá las medidas de la manija.';
  $('clashFix').hidden=!free.length;
}
function lineInfo(){
  const nc=photos.nc,d=nc?.data;
  $('ncInfo').textContent=d?`${nc.name}: ${fmt(d.ancho)} × ${fmt(d.alto)} mm, ${d.lineas.length} ${d.lineas.length===1?'tramo':'tramos'} con láser${d.niveles>1?', con distintas potencias':''}. Se usan solo las líneas: la potencia máxima y la velocidad se eligen al grabar.${d.omitidas.length?` Se ignoró: ${d.omitidas.slice(0,6).join(', ')}.`:''}`:'Elegí un archivo .nc o .gcode hecho para láser (LaserGRBL, LightBurn, Inkscape). Se acomoda dentro del marco sin deformarse.';
  $('ncSize').disabled=!d||!valid;
  const svg=photos.art&&/^data:image\/svg/i.test(photos.art.url);
  $('methodInfo').textContent=$('method').value==='rows'?'':$('method').value==='center'?'Sirve para trazos finos. En letras gruesas o figuras llenas deforma las esquinas: ahí conviene el borde.':
    imageMode()&&svg?photos.art.lines?'Se usan las líneas originales del SVG.':'Este SVG tiene texto, recortes u otras partes que no son líneas. Se sigue el borde de lo que se ve.':'Graba el borde de cada figura, sin rellenar.';
}
$('ncSize').onclick=()=>{
  const d=photos.nc?.data;if(!d||!valid)return;
  const turn=Math.abs(Number($('rotation').value))%180===90,wide=turn?d.alto:d.ancho,tall=turn?d.ancho:d.alto;
  const arc=Math.ceil(Math.max(1,wide)/m.circ*3600)/10,mark=Math.ceil(Math.max(1,tall)*10)/10;
  if(arc>360||mark>s.height){$('status').textContent=`No entra en este termo: el dibujo mide ${fmt(wide)} × ${fmt(tall)} mm.`;return}
  place({arc,mark,offset:Math.min(s.offset,+(s.height-mark).toFixed(1)),artZoom:100});$('status').textContent='El marco tiene el tamaño del archivo.';
};
function place(values){
  for(const [id,v] of Object.entries(values)){$(id).value=v;feedback($(id))}
  update();
}
const widthField=$('frameWidth');
function widthError(message=''){
  $('frameError').textContent=message;$('frameError').hidden=!message;
  widthField.setAttribute('aria-invalid',String(!!message));
  widthField.setAttribute('aria-describedby',message?'frameHint frameError':'frameHint');
  if(message)widthField.focus();
}
$('resizeFrame').oninput=()=>widthError();
function applyFrame(frame){
  settle();place(frame);settle();
  $('status').textContent=`Marco: ${fmt(m.arc)} × ${fmt(s.mark)} mm. Desde la boca: ${fmt(s.offset)} mm.`;
}
$('resizeFrame').onsubmit=e=>{
  e.preventDefault();
  if(widthField.disabled||busy)return;
  const width=widthField.valueAsNumber;
  if(!widthField.validity.valid)return widthError('Ingresá un ancho positivo con hasta dos decimales.');
  const target=width===+m.arc.toFixed(2)?m.arc:width;
  const frame=Medidas.resizeFrame(s,target,$('scaleHeight').checked);
  if(!frame)return widthError($('scaleHeight').checked?'El marco no entra con esa proporción. Reducí el ancho o desmarcá el ajuste de alto.':'El ancho debe corresponder a un arco entre 1° y 360°.');
  applyFrame(frame);
};
$('moveToFlat').onclick=()=>{
  const frame=Medidas.flatFrame(s);
  if(frame&&!busy){applyFrame(frame);$('offset').focus()}
};
function frameTools(ready){
  widthError();
  for(const el of $('resizeFrame').elements)el.disabled=!ready;
  widthField.value=ready?+m.arc.toFixed(2):'';
  $('frameHint').textContent=ready?`Arco de ${fmt(s.arc)}°. Una vuelta mide ${fmt(m.circ)} mm en el centro del marco. El ajuste redondea a 0,1°.`:'Revisá las medidas para calcular el ancho.';
  $('lensProfile').hidden=!ready||!s.step||!m.drop;
  $('lensRows').replaceChildren();
  if($('lensProfile').hidden)return;
  const points=['Inicio','Centro','Fin'];
  for(const [i,{y,drop}] of Medidas.focusProfile(s).entries()){
    const row=$('lensRows').insertRow(),head=document.createElement('th');
    head.scope='row';head.textContent=points[i];row.append(head);
    for(const value of [fmt(y),'+'+fmt(drop),s.gap>0?fmt(s.gap+drop):'Sin medir'])row.insertCell().textContent=value;
  }
  const canMove=!!Medidas.flatFrame(s);
  $('moveToFlat').hidden=!canMove;
  $('lensNote').textContent=(s.gap>0?'Estimación respecto de la parte pareja.':'Medí «Lente a pieza» en la parte pareja y cargalo en Montaje.')+' Z no compensa el cambio. '+(canMove?'Podés mover el marco sin reducir el alto ni el ancho central.':'El marco no cabe en la parte pareja con estas medidas.');
}
$('clashFix').onclick=()=>{const to=Medidas.settle(s,m);if(to){place(to);$('status').textContent='Diseño acomodado donde la manija no toca. Con Deshacer volvés atrás.'}};
$('clashShow').onclick=()=>{
  $('angle').value='cut';view('machine');stop();cam.sim=true;
  // Por líneas el dibujo puede no llegar al borde del marco: si no toca, se muestra el extremo.
  for(let i=0;i<=1500;i++){p=i/1500/(m.lines?1:m.rows)/s.passes;if(m.turn.at(position(p).angle))break}
  paint();scene.scrollIntoView({block:'center'});
};
$('fillArea').onclick=()=>{
  if(!valid)return;
  const all=Medidas.widest(s);
  if(!all){$('status').textContent='Con este montaje la manija no deja girar el termo.';return}
  place(all);$('status').textContent=all.arc>=360?`El marco cubre ${s.step?'toda la parte pareja':'todo el alto'} y la vuelta completa.`:`El marco cubre ${s.step?'toda la parte pareja':'todo el alto'} y los ${fmt(all.arc)}° que la manija deja girar.`;
};
for(const [id,turn] of [['turnLeft',-90],['turnRight',90]])$(id).onclick=()=>place({rotation:Math.round(Medidas.normalize(Number($('rotation').value)+turn))});
$('artFill').onclick=()=>{place({artStretch:'fill',artScaleX:100,artScaleY:100,artZoom:100});$('status').textContent='Imagen estirada para llenar todo el marco.'};
$('artReset').onclick=()=>{place({artStretch:'fit',artScaleX:100,artScaleY:100,artZoom:100,rotation:0,artOffsetX:0,artOffsetY:0,artSkewX:0,cropTop:0,cropBottom:0,cropLeft:0,cropRight:0,flip:false});$('status').textContent='Ajustes de imagen restablecidos.'};
function stop(){cam.playing=false;cancelAnimationFrame(raf);stamp=0}
function restart(){stop();cam.sim=false;p=0;paint()}
function syncSliders(){
  for(const range of panel.querySelectorAll('input[type=range]')){
    const el=$(range.dataset.for);range.disabled=el.disabled;
    if(el.id==='offset')range.max=Math.max(0,$('height').value-$('mark').value);
    if(el.id==='mark')range.max=Math.max(1,$('height').value-$('offset').value);
    if(el.validity.valid)range.value=el.value;
  }
}
/** Resumen de cada paso debajo de su nombre. */
function summaries(section){
  const missing=['clearance','gap'].filter(id=>$(id).value==='').length;
  const out={Piece:s?`Ø ${s.step?fmt(s.dia)+' a '+fmt(s.base):fmt(s.dia)} × ${fmt(s.height)}`:'',Art:{text:'Texto',image:'Imagen',shape:'Forma',both:'Imagen y texto',table:'Tabla de prueba',gcode:'G-code'}[$('kind').value],
    Rig:missing?missing===1?'Falta 1 medida':'Faltan 2 medidas':'Completo',Path:m&&!m.error&&!section?`${steps()} ${stepName(steps())}`:''};
  const bad={pieceSettings:'Piece',artSettings:'Art',rigSettings:'Rig',pathSettings:'Path'}[section];
  if(bad)out[bad]='Revisar';
  for(const [key,text] of Object.entries(out))$('sum'+key).textContent=text;
}
function update(){
  stop();cam.sim=false;p=0;
  if(placing){placing=null;scene.style.cursor='default';$('note').textContent=notes.plan}
  syncSliders();
  $('words').hidden=!['text','both'].includes($('kind').value);$('pictures').hidden=!imageMode();$('shapes').hidden=$('kind').value!=='shape';
  const byLines=lineMode(),tone=byLines?'bw':$('tone').value,own=(box,on)=>{$(box).hidden=!on;for(const el of $(box).querySelectorAll('input,select'))el.disabled=!on};
  own('thresholdBox',imageMode()&&tone==='bw');own('ditherBox',imageMode()&&tone==='dither');own('testTable',$('kind').value==='table');
  const solid=outlined()&&!byLines;
  own('solid',solid);own('strokeBox',solid&&$('fill').value==='outline');
  $('toneBox').hidden=byLines;$('gcodeFile').hidden=!fileMode();$('adjust').hidden=!imageMode()&&!fileMode();$('cropBox').hidden=fileMode();
  $('styleImage').hidden=!imageMode();$('noTransformHint').hidden=imageMode()||fileMode();
  $('methodBox').hidden=fileMode()||$('kind').value==='table';$('rowOptions').hidden=byLines;
  $('pathInfo').textContent=(byLines?'El cabezal sigue cada línea: se mueven a la vez el cabezal y el rodillo.':'El cabezal avanza de boca a base. El rodillo alterna el sentido en cada fila.')+' Simular no mueve la máquina.';
  for(const [id,sign] of [['prevRow','−'],['nextRow','+']])$(id).textContent=sign+(byLines?' Trazo':' Fila');
  own('stepBox',$('step').checked);
  $('grip').hidden=!$('handle').checked;
  for(const el of $('grip').querySelectorAll('input')){
    el.disabled=false;
    if($('grip').hidden&&!el.validity.valid){el.value=defaults[el.id];feedback(el)}
    el.disabled=$('grip').hidden;
  }
  const bad=fields.find(el=>!el.validity.valid&&!el.disabled)||$('zoneList').querySelector(':invalid');
  let error='';
  if(!bad){
    s=values();if(!Number.isInteger(s.threshold)||s.threshold<0||s.threshold>255)s.threshold=140;
    if(byLines)s.tone='bw';
    m=Medidas.compute(s);error=m.error||Medidas.checkZones(s,zones);
    if(!error){m.zones=zones;m.sections=Medidas.sections(s,zones);m.avoid=Medidas.zonesFor(s,zones);m.turn=Medidas.swing(s,m);build();
      m.orders=m.lines?Vectores.ordenes(m.path,s.passes):Trazos.ordenes(ink,m.rows,s.passes,m.arc,Trazos.conTonos(s),s.oneWay);
      if(m.lines)m.minutes=m.path.total*s.passes/(Math.PI*s.roller*s.rpm);}
    if(!error&&s.kind==='table'&&(s.testPowerMin>s.testPowerMax||s.testFeedMin>s.testFeedMax))error='En la tabla de prueba, el mínimo no puede superar al máximo.';
    if(!error&&imageMode()&&!photos.art)error='Elegí una imagen para el diseño.';
    if(!error&&!$('words').hidden&&!s.text.trim())error='Escribí el texto del diseño.';
    if(!error&&fileMode()&&!photos.nc)error='Elegí un archivo G-code para el diseño.';
    if(!error&&m.lines&&m.units.reduce((n,l)=>n+(l.length-1)/2,0)>Vectores.maxPuntos)error='El dibujo tiene demasiado detalle para seguir sus líneas. Achicá el marco o grabalo por filas.';
    if(!error&&empty)error='El diseño quedó vacío. Cambiá el umbral o invertí el contraste.';
    $('circ').textContent=fmt(m.circ)+' mm';$('size').textContent=m.arc>0?`${fmt(m.arc)} × ${fmt(s.mark)} mm`:'Sin calcular';$('margin').textContent=fmt(m.margin)+' mm';
    $('edges').textContent=m.margin<0?'El marco no cabe.':`Ancho de arco arriba: ${fmt(m.width(s.offset))} mm. Abajo: ${fmt(m.width(s.offset+s.mark))} mm.`;
    $('mount').textContent=error&&m.error?'Revisá el montaje.':`Altura aproximada del cuerpo: ${fmt(m.top)} mm. `+(s.clearance===null?'Falta medir la luz del pórtico.':`Margen a la viga: ${fmt(s.clearance-m.top)} mm. No incluye el cabezal.`);
    $('estimate').textContent=m.error?'Sin estimación.':m.lines?`Recorrido teórico: ${fmt(m.minutes)} min, ${steps()} ${stepName(steps())} por pasada, ${fmt(m.path.total)} mm con traslados y unas ${fmt(m.orders)} órdenes. Sin deslizamiento ni aceleración. La animación es ilustrativa.`:`Barrido teórico: ${fmt(m.minutes)} min, ${m.rows} filas por pasada (${fmt(1/s.pitch)} líneas por mm), unas ${fmt(m.orders)} órdenes. Sin deslizamiento, retornos ni aceleración. La animación es ilustrativa.`;
    $('exportInfo').textContent=error?'':`Vuelta completa · ${fmt(m.circ)} × ${fmt(s.height)} mm`;
  }
  valid=!bad&&!error;
  frameTools(!bad&&!m.error);
  for(const id of ['png','play','progress','save','summary','prevRow','nextRow','export'])$(id).disabled=!valid||busy||(masked&&id==='png');
  $('noInk').hidden=!masked;
  $('issue').hidden=valid;
  if(!valid){
    scene.getContext('2d').clearRect(0,0,scene.width,scene.height);
    $('progress').value=0;$('percent').value='0 %';$('passInfo').textContent='Vista pendiente';$('play').textContent='Simular recorrido';$('exportInfo').textContent='';$('position').textContent='';
    if(bad)for(const id of ['circ','size','margin','edges','mount','estimate'])$(id).textContent='Sin calcular';
  }else paint();
  const alerts=[];
  if(valid&&masked)alerts.push('Las exclusiones cubren todo el diseño. Mové el marco o ajustá las zonas.');
  if(valid&&(s.handle||zones.some(z=>z.kind==='rise'))){
    const extra=Math.max(s.handle?s.handleOut:0,...zones.map(z=>z.kind==='rise'?z.amount:0));
    alerts.push(s.handle&&!m.turn.hit?'La manija no toca nada en este recorrido, según tus medidas. Giralo a mano antes de iniciar.':zones.some(z=>z.kind==='rise')?`Hay partes salientes: pueden tocar los rodillos o el cabezal. Altura estimada al girar: ${fmt(m.top+extra)} mm.`:'');
  }
  if(valid&&m.avoid.length)alerts.push('El plano muestra en ámbar las zonas sin marca.');
  if(valid&&s.handle&&s.band)alerts.push('Comprobá que la abrazadera quede fuera del apoyo y del recorrido del cabezal.');
  if(valid&&m.drop>0)alerts.push(`Parte angosta: la distancia a la lente aumenta hasta ${fmt(m.drop)} mm respecto de la parte pareja. Revisá el foco.`);
  if(valid&&Medidas.tips(s))alerts.push('La parte pareja no pasa la mitad del cuerpo: sobre los rodillos puede volcar.');
  if(valid&&s.base!==s.dia&&!s.step)alerts.push('Cuerpo cónico: el plano usa el diámetro central. Revisá apoyo y distorsión.');
  if(valid&&s.height>s.length&&!s.step)alerts.push('El cuerpo sobresale del rodillo. Revisá los apoyos.');
  if(valid&&s.clearance===null)alerts.push('Luz del pórtico sin medir.');
  if(valid&&s.power===0)alerts.push('Potencia anotada en cero. La vista muestra solo el diseño.');
  if(valid&&m.orders>28000)alerts.push(`El recorrido necesita unas ${fmt(m.orders)} órdenes y el máximo es 30 000. ${m.lines?'Achicá el marco o las pasadas.':'Achicá el marco o aumentá el paso de fila.'}`);
  lineInfo();clashInfo();
  let wrong='';
  $('info').hidden=!valid;
  $('info').textContent=alerts.filter(Boolean).join(' ')||'Verificá el montaje físico antes de grabar.';
  if(!valid){
    const target=bad||(m.error?(m.error.startsWith('Revisá la parte angosta')?$('straight'):m.margin<0?$('offset'):s.height+s.lid>400?$('height'):s.clearance!==null&&m.top>=s.clearance?$('clearance'):$('spacing')):
      Medidas.checkZones(s,zones)?(error.includes('manija')?$('handleHeight'):$('zoneList').querySelector('input')):s.kind==='table'?$('testPowerMin'):fileMode()?$('nc'):imageMode()?$('art'):$('text'));
    wrong=target?.closest('section[id]')?.id;
    const field=target?.labels?.[0]?.firstChild.textContent.trim();
    $('reason').textContent=bad?`Revisá ${field||'el campo indicado'}. Usá un valor entre ${bad.min} y ${bad.max}.`:error;
    $('fix').onclick=()=>{
      expand(false);chooseSection(target?.closest('section[id]')?.id||'pieceSettings');
      const tab=target?.closest('.artTab');if(tab)chooseArtTab(tab.id);
      const group=target?.closest('details');if(group)group.open=true;
      target?.focus();target?.scrollIntoView({block:'center'});
    };
  }
  $('info').className=valid&&!masked&&!s.handle&&!zones.length?'':'warning';
  $('fileName').textContent=photos.art?.name||'Sin imagen seleccionada.';
  summaries(wrong);
  $('photo').hidden=$('removeRef').hidden=!photos.ref;
  if(photos.ref){if($('photo').getAttribute('src')!==photos.ref.url)$('photo').src=photos.ref.url}else $('photo').removeAttribute('src');
  document.dispatchEvent(new Event('taller:cambio'));
}
function feedback(el){
  if(el.type!=='number')return;
  const msg=$('error-'+el.id),show=!el.validity.valid&&!el.disabled;
  el.setAttribute('aria-invalid',String(show));msg.hidden=!show;
  if(show)el.setAttribute('aria-describedby',msg.id);else el.removeAttribute('aria-describedby');
}
for(const el of fields){
  if(el.type==='number'){
    const msg=document.createElement('span');msg.id='error-'+el.id;msg.hidden=true;msg.className='error';msg.textContent=`Usá un valor de ${el.min} a ${el.max}, en pasos de ${el.step||1}.`;el.after(msg);el.setAttribute('aria-invalid','false');el.onblur=()=>feedback(el);
  }
  el.oninput=()=>{if(el.validity.valid)feedback(el);$('status').textContent='';update()};
  if('slider' in el.dataset){
    const range=document.createElement('input');
    Object.assign(range,{type:'range',min:el.min,max:el.max,step:Math.max(+el.step||1,(el.max-el.min)>100?.5:.1),value:el.value});
    range.dataset.for=el.id;range.setAttribute('aria-label',el.labels[0].firstChild.textContent.trim()+', deslizar');
    range.oninput=()=>{el.value=range.value;el.oninput()};
    el.after(range);
  }
}
function printableZone(st=s,me=m){
  let top=0;
  for(const z of zones)if(z.kind==='avoid'&&z.span>=359&&z.top<=top+1)top=Math.max(top,z.top+z.height);
  if(st.handle&&st.band)top=Math.max(top,st.handleTop+st.handleThick*1.75);
  const bottom=Medidas.useful(st),free=me?.turn?.free||[{lo:-180,span:360}];
  const room=Medidas.room(st,free)||{lo:-180,span:360};
  const zeroFits=!st.handle||free.some(f=>f.span>=360||(((0-f.lo)%360+360)%360>=st.arc/2&&((0-f.lo)%360+360)%360<=f.span-st.arc/2));
  return {top,bottom,lo:room.lo,hi:room.lo+room.span,span:room.span,centerY:(top+bottom)/2,centerA:zeroFits?0:Medidas.normalize(room.lo+room.span/2)};
}
function centerInSafe(){
  if(!s||!m)return;
  const sf=printableZone(),offset=Math.max(0,Math.min(s.height-s.mark,sf.centerY-s.mark/2));
  place({offset:+offset.toFixed(1),shift:+sf.centerA.toFixed(1)});
  $('status').textContent=`Centrado en la zona imprimible (${fmt(sf.top)}–${fmt(sf.bottom)} mm, ${fmt(sf.centerA)}°).`;
}
$('center').onclick=centerInSafe;
$('fitSafe').onclick=()=>{
  if(!s||!m)return;
  const sf=printableZone(),hFree=Math.max(1,sf.bottom-sf.top-1),wFreeDeg=Math.max(1,sf.span>=360?360:sf.span-0.5);
  const wFreeMm=Math.PI*m.diameter(sf.centerY)*wFreeDeg/360;
  let mark=hFree,arc=wFreeDeg;
  if(imageMode()&&photos.art){
    const part=croppedPart(photos.art,photos.art.img.width,photos.art.img.height);
    const rad=s.rotation*Math.PI/180,ratio=(part.w*Math.abs(Math.cos(rad))+part.h*Math.abs(Math.sin(rad)))/Math.max(1e-6,part.w*Math.abs(Math.sin(rad))+part.h*Math.abs(Math.cos(rad)));
    if(wFreeMm/hFree>ratio)arc=Math.max(1,Math.floor(hFree*ratio/(Math.PI*m.diameter(sf.centerY))*3600)/10);
    else mark=Math.max(1,Math.floor(wFreeMm/ratio*10)/10);
  }
  const offset=Math.max(0,Math.min(s.height-mark,sf.centerY-mark/2));
  const free=m.turn?.free||[{lo:-180,span:360}],room=Medidas.room({...s,arc},free)||{lo:-180,span:360};
  const zeroFits=!s.handle||free.some(f=>f.span>=360||(((0-f.lo)%360+360)%360>=arc/2&&((0-f.lo)%360+360)%360<=f.span-arc/2));
  const shift=zeroFits?0:Medidas.normalize(room.lo+room.span/2);
  place({arc:+arc.toFixed(1),mark:+mark.toFixed(1),offset:+offset.toFixed(1),shift:+shift.toFixed(1)});
  $('status').textContent=`Ajustado al máximo libre: ${fmt(mark)} mm de alto × ${fmt(arc)}°.`;
};
function fit(){
  const machine=cam.view==='machine',mode=$('angle').value;
  if(machine&&mode==='free')$('angle').value='iso';
  cam.detail=machine&&mode==='detail';cam.cut=machine&&mode==='cut';
  [cam.yaw,cam.tilt]=machine?({front:[0,0],top:[0,Math.PI/2],side:[-Math.PI/2,0],detail:[-.26,.38]}[mode]||[-.57,.55]):[0,.12];
  cam.zoom=1;if(valid)paint();
}
const notes={piece:'Arrastrá o usá las flechas para girar · Alto total con tapa',machine:'Montaje ilustrativo · Área útil 400 × 400 mm',plan:'Arrastrá para mover · Tiradores blancos para agrandar o estirar · Doble clic para centrar'};
function view(name){
  placing=null;
  cam.view=name;$('angles').hidden=name!=='machine';$('zoomControls').hidden=name==='plan';
  for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===name));
  $('note').textContent=notes[name];
  scene.setAttribute('aria-label',$('note').textContent);scene.style.cursor=name==='plan'?'default':'grab';scene.style.touchAction='none';
  fit();
}
for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>view(b.dataset.view);
$('angle').onchange=fit;$('fit').onclick=()=>{if(cam.view==='machine')$('angle').value='iso';fit()};
for(const id of ['grid','dims'])$(id).onchange=()=>{if(valid)paint()};
function rotate(dx,dy){
  if(cam.view==='plan'||cam.cut||!valid)return;
  cam.yaw+=dx;cam.tilt=Math.max(0,Math.min(cam.view==='piece'?.7:Math.PI/2,cam.tilt+dy));
  if(cam.view==='machine')$('angle').value='free';
  if(!pending&&!cam.playing)pending=requestAnimationFrame(()=>{pending=0;if(valid)paint()});
}
function zoom(f){if(valid&&cam.view!=='plan'){cam.zoom=Math.min(4,Math.max(.5,cam.zoom*f));paint()}}
$('plus').onclick=()=>zoom(1.2);$('minus').onclick=()=>zoom(1/1.2);
let grab=null;
function planHandle(e){
  if(!valid||!cam.plane||cam.sim)return '';
  const {x,y,sw,sh}=cam.plane,rect=scene.getBoundingClientRect();
  const px=(e.clientX-rect.left)*scene.width/rect.width,py=(e.clientY-rect.top)*scene.height/rect.height;
  const rx=x+sw*(.5+s.shift/360)-sw*s.arc/720,ry=y+sh*s.offset/s.height,rw=sw*s.arc/360,rh=sh*s.mark/s.height;
  const pts={nw:[rx,ry],n:[rx+rw/2,ry],ne:[rx+rw,ry],e:[rx+rw,ry+rh/2],se:[rx+rw,ry+rh],s:[rx+rw/2,ry+rh],sw:[rx,ry+rh],w:[rx,ry+rh/2]};
  const hit=Math.max(12,12*scene.width/rect.width);
  for(const [k,[hx,hy]] of Object.entries(pts))if(Math.hypot(px-hx,py-hy)<=hit)return k;
  return '';
}
const handleCursors={nw:'nwse-resize',se:'nwse-resize',ne:'nesw-resize',sw:'nesw-resize',n:'ns-resize',s:'ns-resize',e:'ew-resize',w:'ew-resize'};
scene.ondblclick=e=>{if(cam.view==='plan'&&!placing&&valid){centerInSafe()}};
scene.onpointerdown=e=>{
  if(cam.view==='plan'){
    if(placing)return;
    const h=planHandle(e);
    if(!h&&!overDesign(e))return;
    const [u,v]=planPoint(e);
    grab={kind:h||'move',u,v,offset:s.offset,shift:s.shift,arc:s.arc,mark:s.mark};
    scene.setPointerCapture(e.pointerId);return;
  }
  drag=e;cam.moving=true;scene.setPointerCapture(e.pointerId);
};
scene.onpointermove=e=>{
  if(cam.view==='plan'&&!placing){
    if(!grab){
      const h=planHandle(e);
      scene.style.cursor=h?handleCursors[h]:overDesign(e)?'move':'default';
      return;
    }
    if(!valid)return;
    const [u,v]=planPoint(e),da=(u-grab.u)*360,dy=(v-grab.v)*s.height;
    if(grab.kind==='move'){
      const sf=printableZone();
      let no=grab.offset+dy,ns=Medidas.normalize(grab.shift+da);
      cam.snapX=null;cam.snapY=null;
      if(Math.abs(ns-sf.centerA)<2){ns=sf.centerA;cam.snapX=sf.centerA}
      if(Math.abs((no+s.mark/2)-sf.centerY)<2){no=sf.centerY-s.mark/2;cam.snapY=sf.centerY}
      moveDesign(no,ns);return;
    }
    cam.snapX=cam.snapY=null;
    let {offset,shift,arc,mark}=grab;
    const k=grab.kind,isCorner=k.length===2;
    if(isCorner){
      const sx=k.includes('e')?1:-1,sy=k.includes('s')?1:-1;
      const ratio=Math.max((arc+sx*da)/arc,(mark+sy*dy)/mark);
      const scale=Math.max(.1,Math.min(360/arc,s.height/mark,ratio));
      const na=Math.max(1,arc*scale),nm=Math.max(1,mark*scale);
      shift+=sx*(na-arc)/2;if(sy<0)offset-=(nm-mark);
      arc=na;mark=nm;
    }else{
      if(k==='e'){const na=Math.max(1,Math.min(360,arc+da));shift+=(na-arc)/2;arc=na}
      if(k==='w'){const na=Math.max(1,Math.min(360,arc-da));shift-=(na-arc)/2;arc=na}
      if(k==='s'){mark=Math.max(1,Math.min(s.height-offset,mark+dy))}
      if(k==='n'){const nm=Math.max(1,Math.min(offset+mark,mark-dy));offset-=(nm-mark);mark=nm}
    }
    offset=Math.max(0,Math.min(s.height-mark,offset));
    place({arc:+arc.toFixed(1),mark:+mark.toFixed(1),offset:+offset.toFixed(1),shift:+Medidas.normalize(shift).toFixed(1)});
    return;
  }
  if(drag&&drag.pointerId===e.pointerId){rotate((e.clientX-drag.clientX)*.012,(e.clientY-drag.clientY)*.007);drag=e}
};
scene.onlostpointercapture=()=>{drag=null;grab=null;cam.moving=false;cam.snapX=cam.snapY=null;if(valid&&!cam.playing)paint()};
scene.onkeydown=e=>{
  if(e.key==='Escape'&&placing){e.preventDefault();view('plan');return}
  const dir={ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,.1],ArrowDown:[0,-.1]}[e.key];
  if(dir&&cam.view==='plan'){e.preventDefault();if(valid)moveDesign(s.offset-Math.sign(dir[1]),s.shift+Math.sign(dir[0]))}
  else if(dir){e.preventDefault();rotate(...dir)}else if(e.key==='+'||e.key==='-')zoom(e.key==='+'?1.2:1/1.2);
};
new ResizeObserver(()=>{if(valid)paint()}).observe(scene);
function tick(time){
  if(!cam.playing)return;
  const dt=stamp?time-stamp:0;stamp=time;p=Math.min(1,p+dt*Number($('speed').value)/(10000*s.passes));
  // La primera vez que la manija toca algo, la simulación se detiene ahí.
  const hit=m.turn.at(position(p).angle);
  if(hit&&!cam.crash){cam.crash=true;stop();$('status').textContent=`Simulación detenida: la manija choca con ${clashNames[hit]}. Con «Continuar» la muestra sigue igual.`}
  if(p>=1)stop();paint();if(cam.playing)raf=requestAnimationFrame(tick);
}
$('play').onclick=()=>{
  if(placing)view('plan');
  if(cam.playing){stop();paint();return}
  if(p>=1)p=0;if(!p)cam.crash=false;cam.sim=true;
  if(cam.view==='piece'){$('angle').value=m.turn.hit?'cut':'detail';view('machine')}
  cam.playing=true;raf=requestAnimationFrame(tick);
};
$('reset').onclick=()=>{if(valid)restart()};
$('progress').oninput=e=>{stop();cam.sim=true;p=+e.target.value/100000;paint()};
for(const [id,step] of [['prevRow',-1],['nextRow',1]])$(id).onclick=()=>{
  stop();const n=steps(),count=n*s.passes,here=position(p);
  const row=Math.min(count-1,Math.max(0,cam.sim?here.pass*n+here.row+step:0));
  // En un trazo se muestra su comienzo; en una fila, el centro.
  p=m.lines?(Math.floor(row/n)+Math.min(1,(m.path.starts[row%n]+.01)/m.path.total))/s.passes:(row+.5)/count;cam.sim=true;paint();
};
document.onvisibilitychange=()=>{if(document.hidden&&cam.playing){stop();paint()}};
function download(name,blob){
  if($('downloads').open)$('downloads').close();
  if(!blob){$('status').textContent='No se pudo crear el archivo.';return}
  const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
  $('status').textContent=`Archivo preparado: ${name}.`;
}
$('png').onclick=()=>{
  const png=document.createElement('canvas');png.width=Math.round(m.circ*8);png.height=Math.round(s.height*8);
  const c=png.getContext('2d');wrap(c,layer);c.globalCompositeOperation='source-in';c.fillStyle='black';c.fillRect(0,0,png.width,png.height);
  png.toBlob(blob=>download('diseno-termo.png',blob));
};
$('summary').onclick=()=>{
  const lines=['Phecda 10 W · Simulación de termo','Medidas en mm. Sin órdenes de máquina.',`Cuerpo: ${s.height}, tapa: ${s.lid}, Ø boca/base: ${s.dia}/${s.base}${s.step?`. Parejo hasta ${s.straight} y angosto desde ${s.narrow}`:''}`,
    `Diseño: ${$('kind').selectedOptions[0].text}`,!$('words').hidden?`Texto: ${s.text.replaceAll('\n',' / ')} (${s.font}${s.bold?', negrita':''})`:'',imageMode()?`Imagen: ${photos.art.name}, ${$('tone').selectedOptions[0].text.toLowerCase()}${s.tone==='bw'?', umbral '+s.threshold:''}, negativo ${s.negative?'sí':'no'}`:'',fileMode()?`Archivo G-code: ${photos.nc.name}`:'',s.kind!=='table'&&!fileMode()?`Grabado: ${$('method').selectedOptions[0].text.toLowerCase()}`:'',s.kind==='table'?`Tabla: potencias ${Trazos.tabla(s).potencias.join(', ')} %; velocidades ${Trazos.tabla(s).avances.join(', ')} mm/min`:'',s.kind==='shape'?s.shape:'',
    `Espejo: ${s.mirror?'sí':'no'}. Colores: ${s.bodyColor} / ${s.ink}`,`Marco: ${s.arc}° × ${s.mark}. Desde la boca: ${s.offset}. Giro: ${s.shift}°. Inicio: ${s.start}°.`,
    imageMode()?`Ajustes de imagen: brillo ${s.brightness}, contraste ${s.contrast} %, ajuste ${s.artStretch}, escala ${s.artScaleX}×${s.artScaleY} %, zoom ${s.artZoom} %, rotación ${s.rotation}°, desplazamiento ${s.artOffsetX}/${s.artOffsetY} %, inclinación ${s.artSkewX}°, recorte ${s.cropTop}/${s.cropBottom}/${s.cropLeft}/${s.cropRight} %.`:'',
    s.handle?`Manija ${s.handleAngle}°, desde ${s.handleTop}, alto ${s.handleHeight}, saliente ${s.handleOut}, ancho ${s.handleWidth}, espesor ${s.handleThick}.`:'Sin manija.',
    ...zones.map(z=>`${names[z.kind]}: desde ${z.top}, alto ${z.height}, centro ${z.angle}°, arco ${z.span}°${z.kind==='avoid'?'':', magnitud '+z.amount+' mm'}.`),
    `Margen sin grabar: ${s.safety} mm. Inicio por ${s.reverse?'derecha':'izquierda'}.`,
    `PNG: ${$('exportInfo').textContent}, 8 px/mm. Arco central ${fmt(m.arc)} mm.`,$('edges').textContent,
    ...Medidas.focusProfile(s).map(({y,drop})=>`A ${fmt(y)} mm de la boca: +${fmt(drop)} mm de separación respecto de la parte pareja${s.gap>0?`, distancia estimada a la lente ${fmt(s.gap+drop)} mm`:''}.`),
    `Rodillos: Ø ${s.roller}, largo ${s.length}, centros ${s.spacing}, eje ${s.axis}. Elevadores: ${s.riser}.`,`Luz: ${s.clearance??'sin medir'}. Foco: ${s.gap??'sin medir'}.`,$('mount').textContent,
    `Material: ${s.material}. Potencia: ${s.power===null?'sin definir':s.power+' %'}. Rodillo: ${s.rpm} rpm. Paso: ${s.pitch}. Pasadas: ${s.passes}.`,$('estimate').textContent,$('info').textContent,'Medidas de ejemplo hasta verificarlas. Calibración física pendiente.'];
  download('ficha-termo.txt',new Blob([lines.filter(Boolean).join('\r\n')],{type:'text/plain;charset=utf-8'}));
};
const exportPhoto=ph=>ph&&({name:ph.name,url:ph.url});
function projectData(){return {version:8,name:$('projectName').value.trim(),settings:values(),zones,art:exportPhoto(photos.art),ref:exportPhoto(photos.ref),nc:photos.nc&&{name:photos.nc.name,text:photos.nc.text}}}
$('save').onclick=()=>{
  const file=($('projectName').value.trim().replace(/[^\p{L}\p{N} _-]/gu,'')||'termo')+'.phecda.json';
  download(file,new Blob([JSON.stringify(projectData())],{type:'application/json'}));
};
async function decode(ph=null){
  if(ph===null)return null;
  if(typeof ph?.name!=='string'||ph.name.length>300||typeof ph.url!=='string'||ph.url.length>11500000||!/^data:image\/(png|jpeg|webp|svg\+xml|bmp|gif);base64,/i.test(ph.url))throw Error('Usá imágenes PNG, JPG, WebP, SVG, BMP o GIF de hasta 8 MB.');
  const img=new Image();img.src=ph.url;await img.decode();
  if(!img.width||!img.height)throw Error('Ese SVG no indica su tamaño. Guardalo con ancho y alto, o exportalo como PNG.');
  if(img.width*img.height>32000000)throw Error('Reducí la foto a menos de 32 megapíxeles.');
  return {img,name:ph.name,url:ph.url};
}
function decodeGcode(nc){
  if(!nc)return null;
  if(typeof nc.name!=='string'||nc.name.length>300)throw Error('El proyecto contiene un G-code no válido.');
  return {name:nc.name,text:nc.text,data:Vectores.gcode(nc.text)};
}
async function loadProject(file){
  if(file.size>24000000)throw Error('El proyecto supera los 24 MB.');
  await applyProject(JSON.parse(await file.text()));
}
async function applyProject(data){
  const v=data?.settings;
  if(!v||![3,4,5,6,7,8].includes(data.version))throw Error('Elegí un proyecto de Phecda 3D versión 3 a 8.');
  if(data.version===3){for(const key of Object.keys(defaults))if(key.startsWith('handle')||key==='safety'||key==='reverse')v[key]=defaults[key];data.zones=[]}
  for(const key of Object.keys(defaults))if(v[key]===undefined)v[key]=defaults[key];
  for(const el of fields){
    const x=v[el.id],probe=el.cloneNode(true);
    if(el.type==='checkbox'){if(typeof x==='boolean')continue}
    else if(el.type==='number'){
      probe.disabled=false;probe.value=x??'';
      if((x===null&&!el.required||Number.isFinite(x))&&probe.validity.valid)continue;
    }else if(typeof x==='string'&&x.length<=(el.maxLength>0?el.maxLength:60)){probe.value=x;if(probe.value===x)continue}
    throw Error('El proyecto contiene un campo no válido: '+el.labels[0].firstChild.textContent);
  }
  const error=Medidas.checkZones(v,data.zones);if(error)throw Error(error);
  const [art,ref]=await Promise.all([decode(data.art),decode(data.ref)]);
  restore({settings:v,zones:data.zones,art,ref,nc:decodeGcode(data.nc)});
  $('projectName').value=typeof data.name==='string'?data.name.slice(0,60):'';
}
function restore(snap){
  zones=structuredClone(snap.zones);zoneControls();
  for(const el of fields){el.disabled=false;if(el.type==='checkbox')el.checked=snap.settings[el.id];else el.value=snap.settings[el.id]??'';feedback(el)}
  Object.assign(photos,{art:snap.art,ref:snap.ref,nc:snap.nc||null});$('nc').value=$('art').value=$('ref').value='';
}

$('open').onclick=()=>$('project').click();
for(const id of ['art','ref','project','nc'])$(id).onchange=e=>readFile(id,e.target.files[0]);
async function readFile(id,file){
  if(!file||busy)return;
  busy=true;stop();$('status').textContent='Leyendo el archivo…';
  for(const b of ['save','play','progress','png','summary','open','export','prevRow','nextRow'])$(b).disabled=true;
  panel.inert=true;
  try{
    if(id==='project')await loadProject(file);
    else if(id==='nc'){
      if(file.size>4000000)throw Error('Elegí un archivo G-code de hasta 4 MB.');
      photos.nc=decodeGcode({name:file.name,text:await file.text()});
    }
    else{
      if(file.size>8388608)throw Error('Elegí una imagen de hasta 8 MB.');
      const url=await new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=reject;r.onload=()=>resolve(r.result);r.readAsDataURL(file)});
      photos[id]=await decode({name:file.name,url});
    }
    $('status').textContent='Se cargó '+file.name;
  }catch(err){$('status').textContent=err instanceof SyntaxError||err instanceof DOMException?'No se pudo leer el archivo. Revisá el formato.':err.message||'No se pudo cargar el archivo.'}
  finally{panel.inert=false;$(id).value='';busy=false;$('open').disabled=false;doneState={};update();if(id==='project'){view('piece');$('projects').close()}}
}
document.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()});
document.addEventListener('drop',e=>{
  const file=e.dataTransfer?.files[0];if(!file||document.querySelector('dialog[open]'))return e.preventDefault();
  e.preventDefault();
  if(file.name.endsWith('.json'))readFile('project',file);
  else if(/\.(nc|gcode|gc|ngc|tap|cnc)$/i.test(file.name)){$('kind').value='gcode';chooseSection('artSettings');readFile('nc',file)}
  else if(/^image\/(png|jpeg|webp|svg\+xml|bmp|gif)$/.test(file.type)){
    if(!imageMode())$('kind').value='image';
    chooseSection('artSettings');readFile('art',file);
  }else $('status').textContent='Soltá una imagen PNG, JPG, WebP, SVG, BMP o GIF, un G-code o un proyecto guardado.';
});
$('removeRef').onclick=()=>{photos.ref=null;$('status').textContent='Foto retirada.';update()};

/* Deshacer, rehacer y guardado automático en este navegador. */
const past=[],future=[];
let settled=null,historyTimer,saveTimer,replaying=false,ready=false;
const capture=()=>({settings:values(),zones:structuredClone(zones),art:photos.art,ref:photos.ref,nc:photos.nc});
const sameState=(a,b)=>a.art===b.art&&a.ref===b.ref&&a.nc===b.nc&&JSON.stringify([a.settings,a.zones])===JSON.stringify([b.settings,b.zones]);
function historyButtons(){$('undo').disabled=!past.length;$('redo').disabled=!future.length}
function settle(){
  clearTimeout(historyTimer);
  const now=capture();
  if(settled&&!sameState(settled,now)){past.push(settled);if(past.length>60)past.shift();future.length=0}
  settled=now;historyButtons();
}
function travel(from,to){
  settle();if(!from.length||busy)return;
  to.push(settled);settled=from.pop();
  replaying=true;restore(settled);update();replaying=false;historyButtons();
}
$('undo').onclick=()=>travel(past,future);$('redo').onclick=()=>travel(future,past);
document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey||document.querySelector('dialog[open]')||e.target.matches('input[type=text],input[type=number],textarea'))return;
  const key=e.key.toLowerCase();
  if(key==='z'||key==='y'){e.preventDefault();$(key==='y'||e.shiftKey?'redo':'undo').click()}
});
const draftStore=new Promise((resolve,reject)=>{
  const open=indexedDB.open('phecda-taller',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('borrador');
  open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);
});
draftStore.catch(()=>{$('autosaveInfo').textContent='Este navegador no permite el guardado automático. Guardá el proyecto antes de cerrar.'});
async function draft(value){
  const db=await draftStore,store=db.transaction('borrador',value===undefined?'readonly':'readwrite').objectStore('borrador');
  const ask=value===undefined?store.get('actual'):store.put(value,'actual');
  return new Promise((resolve,reject)=>{ask.onsuccess=()=>resolve(ask.result);ask.onerror=()=>reject(ask.error)});
}
function saveDraft(){clearTimeout(saveTimer);if(ready&&valid&&!busy)return draft(projectData()).catch(()=>{$('autosaveInfo').textContent='No se pudo guardar automáticamente. Descargá el archivo antes de cerrar.'})}
document.addEventListener('taller:cambio',()=>{
  clearTimeout(saveTimer);saveTimer=setTimeout(saveDraft,900);
  if(replaying||busy)return;
  clearTimeout(historyTimer);historyTimer=setTimeout(settle,450);
});
$('projectName').addEventListener('input',()=>{clearTimeout(saveTimer);saveTimer=setTimeout(saveDraft,900)});
window.addEventListener('pagehide',saveDraft);
$('fresh').onclick=()=>{
  settle();restore({settings:defaults,zones:[],art:null,ref:null,nc:null});$('projectName').value='';update();settle();
  view('piece');chooseSection('pieceSettings',false);$('projects').close();
  $('status').textContent='Empezaste un diseño nuevo. Con Deshacer volvés al anterior.';
};
$('library').onclick=()=>$('projects').showModal();
$('network').textContent=location.protocol==='file:'?'Abriste el editor como archivo: sirve para diseñar en esta computadora. Para usarlo en toda la casa y grabar, abrí «Iniciar Phecda.cmd».':'';
if(!('closedBy' in HTMLDialogElement.prototype)){
  const outside=(e,d)=>{const r=d.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom};
  for(const d of document.querySelectorAll('dialog[closedby=any]')){
    let pressed=false;
    d.addEventListener('pointerdown',e=>{pressed=outside(e,d)});
    d.addEventListener('pointerup',e=>{if(pressed&&outside(e,d))d.close()});
  }
}

/* Recorrido guiado por la pantalla. */
const tourStops=[
  ['.group','Tres vistas del mismo diseño','Termo muestra cómo queda, Máquina muestra el montaje sobre los rodillos y Plano la vuelta completa desplegada.'],
  ['#steps','Los ajustes van en orden','Seguí los cuatro pasos. Debajo de cada nombre ves el resumen o lo que falta completar.'],
  ['#simulation','Probá antes en pantalla','Simular recorrido muestra fila por fila cómo va a pasar el láser. No mueve la máquina.'],
  ['#library','Tus proyectos','El diseño se guarda solo en este navegador. Desde acá lo guardás con nombre o abrís otro.'],
  ['#physical','Grabar de verdad','Abre el control de la Phecda. Primero se prueba el recorrido con el láser apagado y recién después se habilita el grabado.']];
let tourAt=-1;
function showTour(i){
  document.querySelector('.tourTarget')?.classList.remove('tourTarget');
  tourAt=i;$('tour').hidden=i<0||i>=tourStops.length;
  try{localStorage.setItem('phecda-recorrido','visto')}catch{}
  if($('tour').hidden){tourAt=-1;$('about').focus();return}
  const [where,title,text]=tourStops[i],target=document.querySelector(where);
  target.classList.add('tourTarget');target.scrollIntoView({block:'center'});
  $('tourCount').textContent=`${i+1} de ${tourStops.length}`;$('tourTitle').textContent=title;$('tourText').textContent=text;
  $('tourBack').disabled=!i;$('tourNext').textContent=i===tourStops.length-1?'Terminar':'Siguiente';
  placeTour();$('tourTitle').focus({preventScroll:true});
}
function placeTour(){
  if(tourAt<0)return;
  const card=$('tour'),r=document.querySelector('.tourTarget').getBoundingClientRect(),h=card.offsetHeight,w=card.offsetWidth;
  const below=r.bottom+12+h<=innerHeight,top=below?r.bottom+12:Math.max(12,r.top-h-12);
  card.style.insetBlockStart=top+'px';card.style.insetInlineStart=Math.max(12,Math.min(innerWidth-w-12,r.left+r.width/2-w/2))+'px';
}
window.addEventListener('resize',placeTour);document.addEventListener('scroll',placeTour,true);
$('startTour').onclick=()=>{$('help').close();expand(false);showTour(0)};
$('tourSkip').onclick=()=>showTour(-1);$('tourBack').onclick=()=>showTour(tourAt-1);$('tourNext').onclick=()=>showTour(tourAt+1);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&tourAt>=0){e.preventDefault();showTour(-1)}},true);

update();view('piece');chooseSection('pieceSettings',false);settle();
(async()=>{
  const saved=await draft().catch(()=>null);
  if(saved)try{
    await applyProject(saved);update();settle();past.length=0;historyButtons();
    $('status').textContent='Seguís con el último diseño de este equipo.';
  }catch{/* Un borrador ilegible no impide empezar de cero. */}
  ready=true;
  let seen=true;try{seen=!!localStorage.getItem('phecda-recorrido')}catch{}
  if(!saved&&!seen)showTour(0);
})();
