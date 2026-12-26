'use strict';
/**
 * Dibujos hechos de líneas. Un trazo es {nivel, pts}: fuerza de 1 a 15 y puntos [x0,y0,x1,y1…] en mm,
 * con x a lo ancho del arco e y desde la boca. No depende de la página, así se puede probar aparte.
 */
const Vectores=(()=>{
  const maxPuntos=30000,maxTexto=4000000;

  /* Matrices [a,b,c,d,e,f], como en SVG. */
  const por=(m,n)=>[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
  const mover=(x,y)=>[1,0,0,1,x,y],escalar=(x,y=x)=>[x,0,0,y,0,0];
  const girar=deg=>{const a=deg*Math.PI/180;return [Math.cos(a),Math.sin(a),-Math.sin(a),Math.cos(a),0,0]};
  function aplicar(m,pts){
    const out=new Array(pts.length);
    for(let i=0;i<pts.length;i+=2){out[i]=m[0]*pts[i]+m[2]*pts[i+1]+m[4];out[i+1]=m[1]*pts[i]+m[3]*pts[i+1]+m[5]}
    return out;
  }
  function transformacion(text){
    let m=[1,0,0,1,0,0];
    for(const [,name,args] of (text||'').matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)){
      const v=(args.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)||[]).map(Number);
      const n={matrix:()=>v,translate:()=>mover(v[0],v[1]||0),scale:()=>escalar(v[0],v[1]??v[0]),
        rotate:()=>v.length>2?por(por(mover(v[1],v[2]),girar(v[0])),mover(-v[1],-v[2])):girar(v[0]),
        skewX:()=>[1,0,Math.tan(v[0]*Math.PI/180),1,0,0],skewY:()=>[1,Math.tan(v[0]*Math.PI/180),0,1,0,0]}[name]?.();
      if(!n||n.length!==6||!n.every(Number.isFinite))throw Error('El SVG tiene una transformación que no se entiende.');
      m=por(m,n);
    }
    return m;
  }

  /** Quita puntos que no cambian la forma más de `tolerancia` (Douglas-Peucker). */
  function simplificar(pts,tolerancia){
    const n=pts.length/2;if(n<3)return pts;
    const keep=new Uint8Array(n),todo=[[0,n-1]];keep[0]=keep[n-1]=1;
    while(todo.length){
      const [a,b]=todo.pop(),ax=pts[2*a],ay=pts[2*a+1],dx=pts[2*b]-ax,dy=pts[2*b+1]-ay,len=dx*dx+dy*dy;
      let far=-1,best=tolerancia*tolerancia;
      for(let i=a+1;i<b;i++){
        const px=pts[2*i]-ax,py=pts[2*i+1]-ay,t=len?Math.max(0,Math.min(1,(px*dx+py*dy)/len)):0,d=(px-t*dx)**2+(py-t*dy)**2;
        if(d>best){best=d;far=i}
      }
      if(far>0){keep[far]=1;todo.push([a,far],[far,b])}
    }
    const out=[];for(let i=0;i<n;i++)if(keep[i])out.push(pts[2*i],pts[2*i+1]);
    return out;
  }
  const largo=pts=>{let n=0;for(let i=2;i<pts.length;i+=2)n+=Math.hypot(pts[i]-pts[i-2],pts[i+1]-pts[i-1]);return n};

  /* Curvas */
  function curva(pts,grado,q){
    const [x0,y0]=pts.slice(-2),steps=32;
    for(let i=1;i<=steps;i++){
      const t=i/steps,u=1-t;
      if(grado===2)pts.push(u*u*x0+2*u*t*q[0]+t*t*q[2],u*u*y0+2*u*t*q[1]+t*t*q[3]);
      else pts.push(u*u*u*x0+3*u*u*t*q[0]+3*u*t*t*q[2]+t*t*t*q[4],u*u*u*y0+3*u*u*t*q[1]+3*u*t*t*q[3]+t*t*t*q[5]);
    }
  }
  /** Arco elíptico de SVG: de extremos a centro. */
  function arco(pts,rx,ry,phi,large,sweep,x,y){
    const [x0,y0]=pts.slice(-2);
    if(!rx||!ry||(x0===x&&y0===y)){pts.push(x,y);return}
    rx=Math.abs(rx);ry=Math.abs(ry);
    const a=phi*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=(x0-x)/2,dy=(y0-y)/2,p=c*dx+s*dy,q=c*dy-s*dx;
    const over=p*p/rx/rx+q*q/ry/ry;if(over>1){rx*=Math.sqrt(over);ry*=Math.sqrt(over)}
    const k=(large===sweep?-1:1)*Math.sqrt(Math.max(0,(rx*rx*ry*ry-rx*rx*q*q-ry*ry*p*p)/(rx*rx*q*q+ry*ry*p*p)));
    const cp=k*rx*q/ry,cq=-k*ry*p/rx,cx=c*cp-s*cq+(x0+x)/2,cy=s*cp+c*cq+(y0+y)/2;
    const from=Math.atan2((q-cq)/ry,(p-cp)/rx);let turn=Math.atan2((-q-cq)/ry,(-p-cp)/rx)-from;
    if(sweep&&turn<0)turn+=2*Math.PI;if(!sweep&&turn>0)turn-=2*Math.PI;
    const steps=Math.max(4,Math.ceil(Math.abs(turn)*20));
    for(let i=1;i<steps;i++){const t=from+turn*i/steps,u=rx*Math.cos(t),v=ry*Math.sin(t);pts.push(cx+c*u-s*v,cy+s*u+c*v)}
    pts.push(x,y);
  }
  /** Convierte el atributo «d» de un trazo SVG en una lista de recorridos. */
  function trazado(d){
    const out=[];let pts=null,x=0,y=0,sx=0,sy=0,cx=0,cy=0,last='',at=0,cmd='';
    const fail=()=>{throw Error('El SVG tiene un trazo que no se entiende.')};
    const skip=()=>{while(/[\s,]/.test(d[at]||''))at++};
    const num=()=>{skip();const m=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(d.slice(at,at+40));if(!m)fail();at+=m[0].length;return Number(m[0])};
    const flag=()=>{skip();const c=d[at++];if(c!=='0'&&c!=='1')fail();return c==='1'};
    const open=()=>{if(!pts){pts=[x,y];out.push(pts)}};
    for(;;){
      skip();if(at>=d.length)break;
      if(/[a-zA-Z]/.test(d[at]))cmd=d[at++];else if(!cmd||/z/i.test(cmd))fail();
      const rel=cmd===cmd.toLowerCase(),C=cmd.toUpperCase(),X=()=>num()+(rel?x:0),Y=()=>num()+(rel?y:0);
      if(C==='M'){const a=X(),b=Y();x=sx=a;y=sy=b;pts=null;cmd=rel?'l':'L'}
      else if(C==='Z'){if(pts&&(x!==sx||y!==sy))pts.push(sx,sy);x=sx;y=sy;pts=null}
      else if('LHV'.includes(C)){open();const a=C==='V'?x:X(),b=C==='H'?y:Y();x=a;y=b;pts.push(x,y)}
      else if(C==='C'||C==='S'){
        open();let a,b;if(C==='C'){a=X();b=Y()}else{const smooth='CS'.includes(last);a=smooth?2*x-cx:x;b=smooth?2*y-cy:y}
        const c=X(),e=Y(),f=X(),g=Y();curva(pts,3,[a,b,c,e,f,g]);cx=c;cy=e;x=f;y=g;
      }else if(C==='Q'||C==='T'){
        open();let a,b;if(C==='Q'){a=X();b=Y()}else{const smooth='QT'.includes(last);a=smooth?2*x-cx:x;b=smooth?2*y-cy:y}
        const f=X(),g=Y();curva(pts,2,[a,b,f,g]);cx=a;cy=b;x=f;y=g;
      }else if(C==='A'){
        open();const rx=num(),ry=num(),phi=num(),big=flag(),sweep=flag(),f=X(),g=Y();arco(pts,rx,ry,phi,big,sweep,f,g);x=f;y=g;
      }else fail();
      last=C;
    }
    return out.filter(p=>p.length>=4);
  }
  /**
   * Líneas de un SVG ya analizado como XML, en píxeles de la imagen. Solo lee geometría.
   * Devuelve null si hay partes que no se pueden leer: mejor trazar el contorno que perder algo en silencio.
   */
  function svg(root,width,height){
    const out=[],num=(el,name,other=0)=>{
      const v=el.getAttribute(name);if(v===null||v==='')return other;
      if(!/^\s*[+-]?[\d.]+(e[+-]?\d+)?(px)?\s*$/i.test(v))throw Error('unidad');
      return parseFloat(v);
    };
    const nothing=new Set(['defs','title','desc','metadata','style','symbol','clippath','mask','marker','pattern','lineargradient','radialgradient','filter','script','namedview']);
    const view=(root.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
    let base=[1,0,0,1,0,0];
    if(view.length===4&&view.every(Number.isFinite)&&view[2]>0&&view[3]>0){
      const fit=(root.getAttribute('preserveAspectRatio')||'xMidYMid meet').trim();
      if(fit==='none')base=por(escalar(width/view[2],height/view[3]),mover(-view[0],-view[1]));
      else if(/^xMidYMid( meet)?$/.test(fit)){
        const k=Math.min(width/view[2],height/view[3]);
        base=por(mover((width-k*view[2])/2,(height-k*view[3])/2),por(escalar(k),mover(-view[0],-view[1])));
      }else return null;
    }
    function walk(el,m){
      for(const child of el.children){
        const tag=child.localName.toLowerCase();
        if(nothing.has(tag))continue;
        const style=child.getAttribute('style')||'';
        if(child.getAttribute('display')==='none'||child.getAttribute('visibility')==='hidden'||/display\s*:\s*none|visibility\s*:\s*hidden/.test(style))continue;
        if(child.hasAttribute('clip-path')||child.hasAttribute('mask')||/clip-path|mask/.test(style))throw Error('recorte');
        const own=por(m,transformacion(child.getAttribute('transform')));
        if(tag==='g'||tag==='a'){walk(child,own);continue}
        let paths;
        if(tag==='path')paths=trazado(child.getAttribute('d')||'');
        else if(tag==='line')paths=[[num(child,'x1'),num(child,'y1'),num(child,'x2'),num(child,'y2')]];
        else if(tag==='polyline'||tag==='polygon'){
          const pts=(child.getAttribute('points')||'').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)?.map(Number)||[];
          if(pts.length%2)pts.pop();if(tag==='polygon'&&pts.length)pts.push(pts[0],pts[1]);paths=[pts];
        }else if(tag==='circle'||tag==='ellipse'){
          const rx=num(child,tag==='circle'?'r':'rx'),ry=tag==='circle'?rx:num(child,'ry'),cx=num(child,'cx'),cy=num(child,'cy');
          paths=rx>0&&ry>0?trazado(`M${cx-rx} ${cy}A${rx} ${ry} 0 0 1 ${cx+rx} ${cy}A${rx} ${ry} 0 0 1 ${cx-rx} ${cy}Z`):[];
        }else if(tag==='rect'){
          const x=num(child,'x'),y=num(child,'y'),w=num(child,'width'),h=num(child,'height');
          let rx=num(child,'rx',NaN),ry=num(child,'ry',NaN);if(isNaN(rx))rx=isNaN(ry)?0:ry;if(isNaN(ry))ry=rx;
          rx=Math.min(rx,w/2);ry=Math.min(ry,h/2);
          paths=!(w>0&&h>0)?[]:rx>0&&ry>0?trazado(`M${x+rx} ${y}H${x+w-rx}A${rx} ${ry} 0 0 1 ${x+w} ${y+ry}V${y+h-ry}A${rx} ${ry} 0 0 1 ${x+w-rx} ${y+h}H${x+rx}A${rx} ${ry} 0 0 1 ${x} ${y+h-ry}V${y+ry}A${rx} ${ry} 0 0 1 ${x+rx} ${y}Z`):[[x,y,x+w,y,x+w,y+h,x,y+h,x,y]];
        }else throw Error('parte');
        for(const p of paths)if(p.length>=4)out.push({nivel:15,pts:aplicar(own,p)});
      }
    }
    // El navegador ya aplica el transform de la raíz al mostrarla; es muy raro y no se intenta.
    if(root.hasAttribute('transform'))return null;
    try{walk(root,base)}catch{return null}
    return out.length&&out.every(l=>l.pts.every(Number.isFinite))?out:null;
  }

  /* G-code */
  /** Lee los tramos con láser de un archivo G-code. X va a lo ancho e Y hacia la boca. */
  function gcode(text){
    if(typeof text!=='string'||text.length>maxTexto)throw Error('El archivo G-code supera los 4 MB.');
    const own=/^; Phecda 3D/.test(text.replace(/^\uFEFF/,'')),scale=own?Number(text.match(/Avance medido: ([\d.]+)/)?.[1])||10:10;
    const lines=[],skipped=new Set();
    let x=0,y=0,ox=0,oy=0,unit=1,absolute=true,motion=null,laser=false,power=0,sawLaser=false,sawPower=false,stroke=null,points=0;
    const add=(nx,ny,on)=>{
      if(on&&(nx!==x||ny!==y)){
        if(!stroke||stroke.power!==power){stroke={power,pts:[x,y]};lines.push(stroke)}
        stroke.pts.push(nx,ny);if(++points>400000)throw Error('El archivo G-code es demasiado largo.');
      }else if(nx!==x||ny!==y)stroke=null;
      x=nx;y=ny;
    };
    for(const [i,raw] of text.split(/\r\n?|\n/).entries()){
      const line=raw.replace(/\([^)]*\)/g,'').replace(/;.*/,'').trim().toUpperCase();
      if(!line||line==='%'||line.startsWith('$'))continue;
      const words=[...line.matchAll(/([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/g)].map(w=>[w[1],Number(w[2])]);
      if(!words.length||line.replace(/([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/g,'').trim())throw Error(`No se entiende la línea ${i+1} del G-code: «${raw.trim().slice(0,40)}».`);
      const get=l=>words.findLast(w=>w[0]===l)?.[1];
      let dwell=false,shift=false;
      for(const [l,v] of words){
        if(l==='G'){
          if([0,1,2,3].includes(v))motion=v;
          else if(v===20)unit=25.4;else if(v===21)unit=1;else if(v===90)absolute=true;else if(v===91)absolute=false;
          else if(v===4)dwell=true;else if(v===92)shift=true;
          else if(v===18||v===19)throw Error(`La línea ${i+1} usa un plano que no es XY.`);
          else if(v===28||v===30)throw Error(`La línea ${i+1} vuelve al origen de la máquina. Quitala y probá de nuevo.`);
          else if(![17,40,49,54,80,94,64,61,91.1].includes(v))skipped.add('G'+v);
        }else if(l==='M'){
          if(v===3||v===4){laser=true;sawLaser=true}else if(v===5)laser=false;else if(![0,1,2,7,8,9,30].includes(v))skipped.add('M'+v);
        }else if(l==='S'){power=Math.max(0,v);if(v>0)sawPower=true}
        else if(l==='Z')skipped.add('Z');
        else if(!'XYFIJRNPTK'.includes(l))skipped.add(l);
      }
      if(dwell)continue;
      const wx=get('X'),wy=get('Y');
      if(shift){if(wx!==undefined)ox=x-wx*unit;if(wy!==undefined)oy=y-wy*unit;continue}
      if(wx===undefined&&wy===undefined&&(motion<2||get('I')===undefined&&get('J')===undefined))continue;
      if(motion===null)continue;
      const nx=wx===undefined?x:absolute?wx*unit+ox:x+wx*unit,ny=wy===undefined?y:absolute?wy*unit+oy:y+wy*unit,on=motion>0&&laser&&power>0;
      if(motion<2){add(nx,ny,on);continue}
      let cx,cy;const r=get('R');
      if(r!==undefined){
        const dx=nx-x,dy=ny-y,d=Math.hypot(dx,dy),R=Math.abs(r)*unit;
        if(!d||d>2*R+.02)throw Error(`El arco de la línea ${i+1} no es válido.`);
        const h=Math.sqrt(Math.max(0,R*R-d*d/4))*((motion===2)===(r>0)?1:-1);
        cx=(x+nx)/2+h*dy/d;cy=(y+ny)/2-h*dx/d;
      }else{cx=x+(get('I')||0)*unit;cy=y+(get('J')||0)*unit}
      const R=Math.hypot(x-cx,y-cy);if(!(R>0)||Math.abs(Math.hypot(nx-cx,ny-cy)-R)>Math.max(.2,R*.02))throw Error(`El arco de la línea ${i+1} no es válido.`);
      const from=Math.atan2(y-cy,x-cx);let turn=Math.atan2(ny-cy,nx-cx)-from;
      if(motion===2&&turn>=-1e-9)turn-=2*Math.PI;if(motion===3&&turn<=1e-9)turn+=2*Math.PI;
      const steps=Math.max(2,Math.ceil(Math.abs(turn)/Math.acos(Math.max(.7,1-.02/R))/2));
      for(let k=1;k<steps;k++){const a=from+turn*k/steps;add(cx+R*Math.cos(a),cy+R*Math.sin(a),on)}
      add(nx,ny,on);
    }
    if(!lines.length)throw Error(!sawLaser?'El archivo no enciende el láser: no tiene M3 ni M4.':!sawPower?'El archivo no indica potencia: no tiene ninguna S mayor que cero.':'El archivo no tiene ningún tramo con el láser encendido.');
    const max=lines.reduce((n,l)=>Math.max(n,l.power),0);
    const list=lines.map(l=>({nivel:Math.max(1,Math.round(15*l.power/max)),pts:own?aplicar([0,1,scale/10,0,0,0],l.pts):aplicar([1,0,0,-1,0,0],l.pts)}));
    const box=caja(list);
    return {lineas:list.map(l=>({...l,pts:aplicar(mover(-box[0],-box[1]),l.pts)})),ancho:box[2]-box[0],alto:box[3]-box[1],omitidas:[...skipped],niveles:new Set(list.map(l=>l.nivel)).size};
  }
  function caja(lines){
    const box=[Infinity,Infinity,-Infinity,-Infinity];
    for(const {pts} of lines)for(let i=0;i<pts.length;i+=2){box[0]=Math.min(box[0],pts[i]);box[1]=Math.min(box[1],pts[i+1]);box[2]=Math.max(box[2],pts[i]);box[3]=Math.max(box[3],pts[i+1])}
    return box;
  }

  /* De imagen a líneas */
  const casos={1:'LT',2:'TR',3:'LR',4:'RB',5:'LTRB',6:'TB',7:'LB',8:'BL',9:'BT',10:'TRBL',11:'BR',12:'RL',13:'RT',14:'TL'};
  /** Borde de cada figura, a mitad de la transición del alfa (cuadrados marchantes). */
  function contornos(data,w,h,ppm){
    const W=w+2,next=new Map(),at=(x,y)=>x<0||y<0||x>=w||y>=h?0:data[4*(y*w+x)+3];
    const edge={T:(x,y)=>2*((y+1)*W+x+1),B:(x,y)=>2*((y+2)*W+x+1),L:(x,y)=>2*((y+1)*W+x+1)+1,R:(x,y)=>2*((y+1)*W+x+2)+1};
    for(let y=-1;y<h;y++)for(let x=-1;x<w;x++){
      const code=(at(x,y)>127?1:0)|(at(x+1,y)>127?2:0)|(at(x+1,y+1)>127?4:0)|(at(x,y+1)>127?8:0),way=casos[code];
      if(way)for(let i=0;i<way.length;i+=2)next.set(edge[way[i]](x,y),edge[way[i+1]](x,y));
    }
    const point=id=>{
      const cell=id>>1,x=cell%W-1,y=Math.floor(cell/W)-1,down=id&1,a=at(x,y),b=down?at(x,y+1):at(x+1,y),t=(a-127.5)/(a-b);
      return [(x+.5+(down?0:t))/ppm,(y+.5+(down?t:0))/ppm];
    };
    const out=[];
    while(next.size){
      const start=next.keys().next().value,pts=[...point(start)];
      for(let id=start;next.has(id);){const to=next.get(id);next.delete(id);pts.push(...point(to));id=to}
      const line=simplificar(cerrado(pts),.06);
      if(largo(line)>.4)out.push({nivel:15,pts:line});
    }
    return out;
  }
  /** Gira el punto de partida al más lejano, para que simplificar no aplaste un recorrido cerrado. */
  function cerrado(pts){
    const n=pts.length/2-1;if(n<4||pts[0]!==pts[2*n]||pts[1]!==pts[2*n+1])return pts;
    let far=0,best=-1;for(let i=1;i<n;i++){const d=(pts[2*i]-pts[0])**2+(pts[2*i+1]-pts[1])**2;if(d>best){best=d;far=i}}
    const a=simplificar(pts.slice(0,2*far+2),.06),b=simplificar(pts.slice(2*far),.06);
    return a.concat(b.slice(2));
  }
  /** Alisa el escalonado de los píxeles sin mover las puntas de un trazo abierto. */
  function alisar(pts){
    const n=pts.length/2,loop=n>4&&pts[0]===pts[2*n-2]&&pts[1]===pts[2*n-1];
    for(let pass=0;pass<4;pass++){
      const old=pts.slice(),at=(i,k)=>old[2*(loop?(i+n-1)%(n-1):i)+k];
      for(let i=loop?0:1;i<n-1;i++)for(const k of [0,1])pts[2*i+k]=(at(i-1,k)+2*at(i,k)+at(i+1,k))/4;
      if(loop){pts[2*n-2]=pts[0];pts[2*n-1]=pts[1]}
    }
    return pts;
  }
  /** Afina las figuras hasta un píxel (Zhang-Suen) y recorre lo que queda. */
  function centro(data,w,h,ppm){
    const W=w+2,on=new Uint8Array(W*(h+2));let list=[];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[4*(y*w+x)+3]>127){const i=(y+1)*W+x+1;on[i]=1;list.push(i)}
    const round=[-W,-W+1,1,W+1,W,W-1,-1,-W-1];
    for(let changed=true;changed;){
      changed=false;
      for(const step of [0,1]){
        const drop=[];
        for(const i of list){
          let count=0,turns=0;for(let k=0;k<8;k++){const v=on[i+round[k]];count+=v;if(!v&&on[i+round[(k+1)%8]])turns++}
          if(count<2||count>6||turns!==1)continue;
          const [n,,e,,s,,o]=round.map(d=>on[i+d]);
          if(step?n&&e&&o||n&&s&&o:n&&e&&s||e&&s&&o)continue;
          drop.push(i);
        }
        if(drop.length){changed=true;for(const i of drop)on[i]=0;list=list.filter(i=>on[i])}
      }
    }
    // Una diagonal solo cuenta si no se llega ya por un lado.
    const near=i=>round.filter((d,k)=>on[i+d]&&!(k%2&&(on[i+round[k-1]]||on[i+round[(k+1)%8]]))).map(d=>i+d);
    const links=new Map(list.map(i=>[i,near(i)])),node=i=>links.get(i).length!==2,used=new Set(),raw=[];
    const key=(a,b)=>a<b?a*W*(h+2)+b:b*W*(h+2)+a;
    function follow(a,b){
      const path=[a];let from=a,now=b;
      while(!used.has(key(from,now))){
        used.add(key(from,now));path.push(now);
        if(node(now)||now===a)break;
        const to=links.get(now).find(i=>i!==from);if(to===undefined)break;
        from=now;now=to;
      }
      if(path.length>1)raw.push(path);
    }
    for(const i of list)if(node(i))for(const j of links.get(i))if(!used.has(key(i,j)))follow(i,j);
    for(const i of list)for(const j of links.get(i))if(!used.has(key(i,j)))follow(i,j);
    const out=[];
    for(const path of raw){
      const pts=path.flatMap(i=>[(i%W-.5)/ppm,(Math.floor(i/W)-.5)/ppm]),ends=[path[0],path.at(-1)].map(i=>links.get(i).length);
      // Rebabas: ramitas cortas que salen de un cruce y terminan en nada.
      if(largo(pts)<1&&ends.includes(1)&&Math.max(...ends)>2)continue;
      const line=simplificar(cerrado(alisar(pts)),.05);if(largo(line)>.3)out.push({nivel:15,pts:line});
    }
    return unir(out);
  }
  /** Une trazos que se tocan en las puntas, para no levantar el láser sin motivo. */
  function unir(lines){
    const ends=new Map(),id=(l,e)=>e?l.pts.slice(-2).join():l.pts.slice(0,2).join();
    const put=l=>{for(const e of [0,1])ends.set(id(l,e),[...(ends.get(id(l,e))||[]),l])},live=new Set(lines);
    lines.forEach(put);
    for(const l of lines){
      if(!live.has(l))continue;
      for(let grown=true;grown;){
        grown=false;const tail=id(l,1);if(tail===id(l,0))break;
        const other=(ends.get(tail)||[]).find(o=>o!==l&&live.has(o)&&o.nivel===l.nivel&&id(o,0)!==id(o,1));
        if(other){live.delete(other);const pts=id(other,0)===tail?other.pts:invertir(other.pts);l.pts=l.pts.concat(pts.slice(2));grown=true}
      }
    }
    return lines.filter(l=>live.has(l));
  }
  const invertir=pts=>{const out=[];for(let i=pts.length-2;i>=0;i-=2)out.push(pts[i],pts[i+1]);return out};
  /** Ordena los trazos para acortar los traslados. Los abiertos se pueden recorrer al revés. */
  function ordenar(lines){
    if(lines.length>5000)return lines;
    const left=lines.slice(),out=[];let x=0,y=0;
    while(left.length){
      let best=0,back=false,score=Infinity;
      for(const [i,{pts}] of left.entries()){
        const a=(pts[0]-x)**2+(pts[1]-y)**2,b=(pts.at(-2)-x)**2+(pts.at(-1)-y)**2;
        if(a<score){score=a;best=i;back=false}if(b<score){score=b;best=i;back=true}
      }
      const [l]=left.splice(best,1);const pts=back?invertir(l.pts):l.pts;out.push({...l,pts});[x,y]=pts.slice(-2);
    }
    return out;
  }

  /* Recorte */
  /** Tramo [t0,t1] de un segmento dentro de un rectángulo, o null. */
  function dentro(x0,y0,x1,y1,[l,t,r,b]){
    let a=0,z=1;
    for(const [p,q] of [[x0-x1,x0-l],[x1-x0,r-x0],[y0-y1,y0-t],[y1-y0,b-y0]]){
      if(!p){if(q<0)return null}else if(p<0)a=Math.max(a,q/p);else z=Math.min(z,q/p);
    }
    return a<=z?[a,z]:null;
  }
  /** Deja lo que cae dentro de `marco` y fuera de `huecos`, cortando exacto en los bordes. */
  function recortar(lines,marco,huecos=[]){
    const out=[];
    for(const {nivel,pts} of lines){
      let now=null;
      for(let i=2;i<pts.length;i+=2){
        const [x0,y0,x1,y1]=[pts[i-2],pts[i-1],pts[i],pts[i+1]],inside=dentro(x0,y0,x1,y1,marco);
        let keep=inside&&inside[1]>inside[0]?[inside]:[];
        for(const hole of huecos){
          const cut=dentro(x0,y0,x1,y1,hole);if(!cut||cut[1]<=cut[0])continue;
          keep=keep.flatMap(([a,z])=>[[a,Math.min(z,cut[0])],[Math.max(a,cut[1]),z]].filter(([u,v])=>v-u>1e-9));
        }
        if(!keep.length)now=null;
        for(const [a,z] of keep){
          const at=t=>[x0+(x1-x0)*t,y0+(y1-y0)*t];
          if(!now||a>0){now={nivel,pts:at(a)};out.push(now)}
          now.pts.push(...at(z));if(z<1)now=null;
        }
      }
    }
    return out;
  }
  /** Zonas sin marca, en mm del marco. */
  function huecos(s,arc,avoid,intervals){
    const x=deg=>arc*(.5+(deg-s.shift)/s.arc);
    return avoid.flatMap(z=>intervals(z).flatMap(([lo,hi])=>[-360,0,360].map(turn=>[x(lo+turn),z.top-s.offset,x(hi+turn),z.top+z.height-s.offset])));
  }
  /** Pasa a centésimas de mm enteras: [nivel,x0,y0,x1,y1…]. Es lo que viaja al control. */
  function enteros(lines,width,height){
    const W=Math.round(width*100),H=Math.round(height*100),out=[];
    for(const {nivel,pts} of lines){
      const line=[nivel];
      for(let i=0;i<pts.length;i+=2){
        const x=Math.max(0,Math.min(W,Math.round(pts[i]*100))),y=Math.max(0,Math.min(H,Math.round(pts[i+1]*100)));
        if(line.length<3||x!==line.at(-2)||y!==line.at(-1))line.push(x,y);
      }
      if(line.length>=5)out.push(line);
    }
    return out;
  }
  const mm=([nivel,...pts])=>({nivel,pts:pts.map(n=>n/100)});

  /* Vista y estimaciones */
  /** Recorrido completo con traslados, desde la esquina del marco y de vuelta a ella. */
  function camino(lines){
    const segs=[],starts=[];let x=0,y=0,total=0;
    const go=(a,b,i,on)=>{const d=Math.hypot(a-x,b-y);if(d){segs.push({x,y,dx:a-x,dy:b-y,from:total,len:d,i,on});total+=d}x=a;y=b};
    lines.forEach(({pts},i)=>{go(pts[0],pts[1],i,false);starts.push(total);for(let k=2;k<pts.length;k+=2)go(pts[k],pts[k+1],i,true)});
    go(0,0,Math.max(0,lines.length-1),false);
    return {segs,starts,total};
  }
  function lugar(path,part){
    const d=Math.max(0,Math.min(1,part))*path.total;let lo=0,hi=path.segs.length-1;
    while(lo<hi){const mid=(lo+hi+1)>>1;if(path.segs[mid].from<=d)lo=mid;else hi=mid-1}
    const g=path.segs[lo],t=Math.min(1,(d-g.from)/g.len);
    return {seg:lo,t,x:g.x+g.dx*t,y:g.y+g.dy*t,i:g.i,on:g.on};
  }
  const ordenes=(path,passes)=>path.segs.reduce((n,g)=>n+Math.ceil(g.len/20),0)*passes+20;
  return {maxPuntos,por,mover,escalar,girar,aplicar,transformacion,simplificar,trazado,svg,gcode,contornos,centro,ordenar,recortar,huecos,enteros,mm,camino,lugar,ordenes,largo,caja};
})();
if(typeof module!=='undefined')module.exports=Vectores;
