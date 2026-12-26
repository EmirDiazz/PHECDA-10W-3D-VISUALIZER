'use strict';
const Medidas = (() => {
  const machine = Object.freeze({width:673, depth:660, height:190, area:400});
  /** Diámetro a cierta distancia de la boca. Con `step`, el cuerpo es parejo, se angosta en un tramo y sigue angosto. */
  const diameterAt=(s,y)=>s.dia+(s.base-s.dia)*(s.step?Math.max(0,Math.min(1,(y-s.straight)/(s.narrow-s.straight))):y/s.height);
  /** Alto donde se puede grabar: todo el cuerpo o solo su parte pareja. */
  const useful=s=>s.step?s.straight:s.height;
  /** La parte pareja apoya en los rodillos: si no pasa la mitad del cuerpo, puede volcar. */
  const tips=s=>!!s.step&&s.straight<s.height/2+10;
  const tenth=n=>Math.round(n*10)/10;
  function resizeFrame(s,width,proportional){
    const middle=s.offset+s.mark/2,original=Math.PI*diameterAt(s,middle)*s.arc/360;
    const mark=proportional?tenth(s.mark*width/original):s.mark;
    const offset=proportional?tenth(middle-mark/2):s.offset;
    if(!(mark>=1&&offset>=0&&offset+mark<=s.height+1e-8))return null;
    const angle=width*360/(Math.PI*diameterAt(s,offset+mark/2));
    if(!(angle>=1-1e-8&&angle<=360+1e-8))return null;
    return {arc:tenth(angle),mark,offset};
  }
  function focusProfile(s){
    if(!s.step)return [];
    return [s.offset,s.offset+s.mark/2,s.offset+s.mark].map(y=>({y,drop:+((s.dia-diameterAt(s,y))/2).toFixed(6)}));
  }
  function flatFrame(s){
    if(!s.step||s.mark>s.straight||s.offset+s.mark<=s.straight+1e-8)return null;
    return resizeFrame({...s,offset:tenth(s.straight-s.mark)},compute(s).arc,false);
  }
  function compute(s) {
    const diameter = y => diameterAt(s,y);
    const width = y => Math.PI*diameter(y)*s.arc/360;
    const middle = s.offset+s.mark/2, end = s.offset+s.mark;
    const circ = Math.PI*diameter(middle), arc = width(middle);
    const drop=s.step&&end>s.straight+1e-8?(s.dia-diameter(end))/2:0;
    const driveArc=s.step?width(0):arc;
    const radius = Math.max(s.dia,s.base)/2;
    const supported = s.spacing>=s.roller && s.spacing<(s.step?s.dia:Math.min(s.dia,s.base))+s.roller && s.axis>=s.roller/2;
    const axis = s.axis+Math.sqrt(Math.max(0,(radius+s.roller/2)**2-(s.spacing/2)**2));
    const top = axis+radius;
    const rows = Math.ceil(s.mark/s.pitch);
    const minutes = driveArc*rows*s.passes*(s.oneWay?2:1)/(Math.PI*s.roller*s.rpm);
    const error = s.step&&!(s.base<s.dia&&s.straight<s.narrow&&s.narrow<=s.height) ? 'Revisá la parte angosta: tiene que empezar después de la pareja, terminar dentro del cuerpo y ser más fina que la boca.' :
      end>s.height+1e-8 ? 'El diseño sale del cuerpo. Reducí el alto o acercalo a la boca.' :
      !supported || axis<=radius ? 'Revisá el diámetro, la separación y la altura de los rodillos: no hay apoyo válido.' :
      s.height+s.lid>machine.area ? 'El largo total supera el área de referencia de 400 mm.' :
      s.clearance!==null && top>=s.clearance ? 'La pieza alcanza o supera la luz indicada del pórtico.' : '';
    return {diameter,width,circ,arc,driveArc,drop,axis,top,rows,minutes,error,margin:s.height-end};
  }
  /** Sentido de una fila: alternado, o siempre el mismo con «un solo sentido». */
  const backwards=(s,row)=>s.oneWay?!!s.reverse:Boolean(row%2)!==!!s.reverse;
  function scan(s,m,p) {
    const pass=Math.min(s.passes-1,Math.floor(p*s.passes));
    const part=p*s.passes-pass, row=Math.min(m.rows-1,Math.floor(part*m.rows));
    const x=part*m.rows-row;
    return {pass,part,row,across:row%2&&!s.oneWay?1-x:x,depth:s.offset+s.mark*(row+.5)/m.rows};
  }
  const normalize=a=>((a+180)%360+360)%360-180;
  function intervals(z){
    if(z.span>=360)return [[-180,180]];
    const lo=normalize(z.angle-z.span/2),hi=lo+z.span;
    return hi<=180?[[lo,hi]]:[[-180,hi-360],[lo,180]];
  }
  const inside=(z,y,a)=>y>=z.top&&y<=z.top+z.height&&Math.abs(normalize(a-z.angle))<=z.span/2;
  function profile(zones,y,a){
    let delta=0;
    for(const z of zones)if(inside(z,y,a)){
      if(z.kind==='dip')delta-=z.amount;
      if(z.kind==='rise')delta+=z.amount;
    }
    return delta;
  }
  function checkZones(s,zones){
    if(!Array.isArray(zones)||zones.length>12)return 'Se admiten hasta 12 zonas.';
    const diameter=Math.min(s.dia,s.base);
    for(const [i,z] of zones.entries()){
      const bad='Revisá las medidas de la zona '+(i+1)+'.';
      if(!z||!['rise','dip','avoid'].includes(z.kind)||!['top','height','angle','span','amount'].every(key=>Number.isFinite(z[key])))return bad;
      if(z.top<0||z.height<.1||z.top+z.height>s.height+1e-8||Math.abs(z.angle)>180||z.span<1||z.span>360||z.amount<.1||z.amount>60)return bad;
      if(z.kind==='dip'&&z.amount>=diameter/2)return 'La depresión alcanza el eje del termo.';
      if(z.kind!=='avoid'&&zones.slice(0,i).some(v=>v.kind!=='avoid'&&Math.min(v.top+v.height,z.top+z.height)>Math.max(v.top,z.top)+1e-8&&Math.abs(normalize(z.angle-v.angle))<(z.span+v.span)/2))return 'Dos relieves se superponen. Separalos en altura o ángulo.';
    }
    if(s.handle&&(s.handleTop+s.handleHeight>s.height+1e-8||s.handleThick*2>=s.handleHeight||s.handleThick>=s.handleOut||s.handleWidth>=diameter))return 'Revisá la manija: debe caber en el cuerpo y tener espacio interior.';
    return '';
  }
  function zonesFor(s,zones){
    const pad=s.safety||0,thin=(top,height)=>Math.min(diameterAt(s,top),diameterAt(s,Math.min(s.height,top+height)));
    const all=zones.slice();
    if(s.handle)all.push({kind:'handle',top:s.handleTop,height:s.handleHeight,angle:s.handleAngle,span:360/Math.PI*Math.asin(Math.min(1,s.handleWidth/thin(s.handleTop,s.handleHeight))),amount:s.handleOut});
    return all.map(z=>{
      const top=Math.max(0,z.top-pad);
      return {...z,top,height:Math.min(s.height,z.top+z.height+pad)-top,span:Math.min(360,z.span+720*pad/(Math.PI*thin(z.top,z.height)))};
    });
  }
  function route(s,m,p,ink,zones){
    const r=scan(s,m,p);
    if(s.reverse)r.across=1-r.across;
    r.angle=normalize(s.shift+(r.across-.5)*s.arc);
    const x=Math.min(ink.width-1,Math.floor(r.across*ink.width));
    const y=Math.floor((r.row+.5)*ink.height/m.rows);
    const blocked=zones.find(z=>inside(z,r.depth,r.angle));
    r.state=blocked?'skip':s.power!==0&&ink.data[4*(y*ink.width+x)+3]>0?'mark':'travel';
    r.block=blocked?.kind;
    return r;
  }
  /**
   * Qué toca la manija cuando está a `phi` grados de la vertical (0 = hacia el cabezal).
   * Corte transversal: la manija es un rectángulo radial y cada rodillo un círculo.
   * Supone la pieza centrada a lo largo de los rodillos, como en el dibujo.
   */
  function touches(s,m,phi){
    const a=phi*Math.PI/180,sin=Math.sin(a),cos=Math.cos(a),gap=s.handleGap??5,half=s.handleWidth/2;
    const top=s.handleTop,end=top+s.handleHeight,ends=[diameterAt(s,top)/2,diameterAt(s,end)/2];
    const r0=Math.min(...ends),r1=Math.max(...ends)+s.handleOut,over=(lo,hi)=>end>lo-gap&&top<hi+gap;
    if(over((s.height-s.length)/2,(s.height+s.length)/2))for(const side of [-1,1]){
      const z=side*s.spacing/2,y=s.axis-m.axis,r=y*cos+z*sin,t=z*cos-y*sin;
      if(Math.hypot(Math.max(r0-r,0,r-r1),Math.max(Math.abs(t)-half,0))-s.roller/2<gap)return 'roller';
    }
    const corners=[[r0,-half],[r1,-half],[r1,half],[r0,half]].map(([r,t])=>[r*sin+t*cos,m.axis+r*cos-t*sin]);
    if(Math.min(...corners.map(c=>c[1]))<gap)return 'table';
    if(s.clearance!==null&&s.clearance!==undefined&&Math.max(...corners.map(c=>c[1]))>s.clearance-gap)return 'gantry';
    const wide=(s.head??60)/2;
    if(over(s.offset-wide,s.offset+s.mark+wide)){
      const edge=wide+gap,lens=m.top+(s.gap||12)-gap;
      for(let i=0;i<4;i++){
        const [z0,y0]=corners[i],[z1,y1]=corners[(i+1)%4];
        if(Math.abs(z0)<=edge&&y0>lens)return 'head';
        for(const limit of [-edge,edge])if((z0-limit)*(z1-limit)<0&&y0+(y1-y0)*(limit-z0)/(z1-z0)>lens)return 'head';
      }
    }
    return '';
  }
  /** Ángulos de la pieza que pueden quedar bajo el láser sin que la manija toque nada. */
  function swing(s,m){
    if(!s.handle)return {at:()=>'',free:[{lo:-180,span:360}],blocked:[],hit:''};
    const at=angle=>touches(s,m,normalize(s.handleAngle-angle)),free=[],step=.5,count=360/step;
    const ok=Array.from({length:count},(_,i)=>!at(-180+i*step));
    const first=ok.indexOf(false);
    if(first<0)free.push({lo:-180,span:360});
    else for(let i=1,run=0;i<=count;i++){
      if(ok[(first+i)%count])run++;
      else{if(run>1)free.push({lo:normalize(-180+(first+i-run)*step),span:(run-1)*step});run=0}
    }
    const sorted=free.toSorted((a,b)=>a.lo-b.lo);
    const blocked=first<0?[]:sorted.length?sorted.map((f,i)=>{
      const next=sorted[(i+1)%sorted.length],lo=f.lo+f.span;
      return {lo:normalize(lo),span:((next.lo-lo)%360+360)%360};
    }):[{lo:-180,span:360}];
    return {at,free,blocked,hit:sweep(s,at,s.shift-s.arc/2,s.arc)};
  }
  /** Primer contacto al recorrer un arco. */
  function sweep(s,at,lo,span){
    const steps=Math.max(1,Math.ceil(span/.5));
    for(let i=0;i<=steps;i++){const what=at(lo+span*i/steps);if(what)return what}
    return '';
  }
  /** Tramo libre que contiene al diseño, o el más cercano si choca. Null si la manija no deja girar. */
  function room(s,free){
    if(free.some(f=>f.span>=360))return {lo:s.shift-180,span:360};
    let best=null,score=Infinity;
    for(const f of free){
      const from=((s.shift-f.lo)%360+360)%360,half=Math.min(s.arc,f.span)/2;
      const move=Math.min(...[from,from-360].map(v=>Math.abs(v-Math.max(half,Math.min(f.span-half,v)))));
      const cost=move+2*Math.max(0,s.arc-f.span);
      if(cost<score){score=cost;best=f}
    }
    return best;
  }
  /** Marco igual o parecido al actual, corrido lo mínimo para que la manija no toque. */
  function settle(s,m){
    const f=room(s,swing(s,m).free);
    if(!f||f.span<2)return null;
    if(f.span>=360)return {arc:s.arc,shift:s.shift};
    const arc=Math.floor(Math.min(s.arc,f.span-.4)*10)/10,from=((s.shift-f.lo)%360+360)%360,half=arc/2+.2;
    const near=[from,from-360].map(v=>Math.max(half,Math.min(f.span-half,v))).sort((a,b)=>Math.abs(normalize(f.lo+a-s.shift))-Math.abs(normalize(f.lo+b-s.shift)))[0];
    return {arc,shift:Math.round(normalize(f.lo+near)*10)/10};
  }
  /** El marco más grande que se puede recorrer: todo el alto y todo el giro que permite la manija. */
  function widest(s){
    const mark=useful(s),all={...s,offset:0,mark},m=compute(all);
    const f=swing(all,m).free.sort((a,b)=>b.span-a.span)[0];
    if(!f||f.span<2)return null;
    if(f.span>=360)return {offset:0,mark,arc:360,shift:s.shift};
    return {offset:0,mark,arc:Math.floor((f.span-.4)*10)/10,shift:Math.round(normalize(f.lo+f.span/2)*10)/10};
  }
  function sections(s,zones){
    const relief=zones.filter(z=>z.kind!=='avoid');
    if(!relief.length&&!s.step)return null;
    const sorted=arr=>[...new Set(arr)].sort((a,b)=>a-b);
    const ys=sorted([0,s.height,...(s.step?[s.straight,s.narrow]:[]),...relief.flatMap(z=>[z.top,Math.min(s.height,z.top+z.height)])]);
    const angles=sorted([...Array.from({length:97},(_,i)=>i*3.75-180),...relief.flatMap(z=>intervals(z).flat())]);
    const prior=new Float64Array(angles.length);
    return ys.slice(1).map((bottom,j)=>{
      const top=ys[j];
      const parts=angles.slice(1).map((hi,i)=>{
        const lo=angles[i],delta=profile(relief,(bottom+top)/2,(hi+lo)/2);
        const part={lo,hi,delta,prior:prior[i]};prior[i]=delta;return part;
      });
      return {top,bottom,parts};
    });
  }
  return {diameterAt,useful,tips,resizeFrame,focusProfile,flatFrame,backwards,touches,swing,sweep,room,settle,widest,machine,compute,scan,profile,intervals,checkZones,zonesFor,route,normalize,sections};
})();
if(typeof module!=='undefined') module.exports=Medidas;
