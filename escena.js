'use strict';
const clashNames={roller:'el rodillo',table:'la mesa',gantry:'el pórtico',head:'el cabezal'};
function crearEscena(canvas) {
  const ctx=canvas.getContext('2d'), PI=Math.PI, TAU=2*PI;
  let W,H,k,scale,cy,ox,oy,cos,sin,ce,se,depth,pixels,frame;
  let cache,limit,edge,cut,reverse,center;
  const project=([x,y,z])=>{
    const d=z*cos-x*sin;
    return [ox+(x*cos+z*sin)*scale,oy-((y-cy)*ce-d*se)*scale,(y-cy)*se+d*ce];
  };
  function triangle(a,b,c,rgb,light,tex) {
    const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-dy*ex;
    if(Math.abs(det)<.001)return;
    const left=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),right=Math.min(W-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    const first=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),last=Math.min(H-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    const red=(rgb>>16)*light,green=((rgb>>8)&255)*light,blue=(rgb&255)*light;
    const du=ey/det,dv=-dy/det;
    for(let y=first;y<=last;y++){
      const line=y+.5;
      const ab=dy?(line-a[1])/dy:-1,ac=ey?(line-a[1])/ey:-1,bc=ey!==dy?(line-b[1])/(ey-dy):-1;
      let low=Infinity,high=-Infinity;
      if(ab>=0&&ab<=1)low=high=a[0]+dx*ab;
      if(ac>=0&&ac<=1){const x=a[0]+ex*ac;low=Math.min(low,x);high=Math.max(high,x)}
      if(bc>=0&&bc<=1){const x=b[0]+(ex-dx)*bc;low=Math.min(low,x);high=Math.max(high,x)}
      const start=Math.max(left,Math.ceil(low-.50001)),end=Math.min(right,Math.floor(high-.49999));
      let u=((start+.5-a[0])*ey-(line-a[1])*ex)/det,v=((line-a[1])*dx-(start+.5-a[0])*dy)/det;
      for(let x=start;x<=end;x++,u+=du,v+=dv){
        const i=y*W+x,z=a[2]+(b[2]-a[2])*u+(c[2]-a[2])*v;
        if(z<depth[i])continue;
        depth[i]=z;
        let r=red,g=green,h=blue;
        if(tex){
          const fu=a[3]+u*(b[3]-a[3])+v*(c[3]-a[3]),fv=a[4]+u*(b[4]-a[4])+v*(c[4]-a[4]);
          const px=Math.floor((fu-Math.floor(fu))*tex.width),py=Math.min(tex.height-1,Math.max(0,Math.floor(fv*tex.height)));
          const j=4*(py*tex.width+px);
          let alpha=fv<limit?tex.data[j+3]/255:0;
          if(alpha&&fv>=edge){const t=fu-center;if(((t-Math.floor(t+.5))>cut)!==reverse)alpha=0}
          r+=(tex.data[j]*light-r)*alpha;g+=(tex.data[j+1]*light-g)*alpha;h+=(tex.data[j+2]*light-h)*alpha;
        }
        pixels[4*i]=r;pixels[4*i+1]=g;pixels[4*i+2]=h;pixels[4*i+3]=255;
      }
    }
  }
  function quad(a,b,c,d,color,l=1,t){triangle(a,b,c,color,l,t);triangle(a,c,d,color,l,t)}
  function box(x,y,z,w,h,d,color){
    const pts=Array.from({length:8},(_,i)=>project([x+(i&1?w:-w)/2,y+(i&2?h:-h)/2,z+(i&4?d:-d)/2]));
    function face(a,b,c,d,f){quad(pts[a],pts[b],pts[c],pts[d],color,f)}
    face(2,3,7,6,1.23);face(0,1,5,4,.5);face(0,2,6,4,1.05);face(1,3,7,5,.64);face(0,2,3,1,.78);face(4,6,7,5,.89);
  }
  function drum(point,r0,r1,color,rot=0,tex=null,metal=false,knurl=false,n=96){
    const centers=[project(point(0,0,0)),project(point(1,0,0))];
    function vertex(t,a){
      const r=t?r1:r0;
      return [...project(point(t,r*Math.sin(a),r*Math.cos(a))),.5+(a-rot)/TAU,t];
    }
    let a=vertex(0,0),b=vertex(1,0);
    for(let i=1;i<=n;i++){
      const angle=TAU*i/n,m=angle-PI/n,c=vertex(1,angle),d=vertex(0,angle);
      const f=Math.cos(m+sin*1.15+.55);
      let light=.57+.54*Math.max(0,f)+.13*Math.cos(2*m+.3);
      if(metal)light+=.68*Math.pow(Math.abs(Math.cos(3*m+.3)),8);
      if(knurl && i%2)light*=.7;
      quad(a,b,c,d,color,light,tex);
      triangle(centers[0],a,d,color,1.08);triangle(centers[1],c,b,color,.76);
      a=d;b=c;
    }
  }
  function tag(x,y,text){
    ctx.font=`600 ${Math.round(13*k)}px Segoe UI, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
    const w=ctx.measureText(text).width+12*k;
    x=Math.min(W-w/2-2,Math.max(w/2+2,x));y=Math.min(H-14*k,Math.max(14*k,y));
    ctx.fillStyle='#f5f6f2';ctx.fillRect(x-w/2,y-11*k,w,22*k);ctx.fillStyle='#19312c';ctx.fillText(text,x,y);
  }
  function dimension(a,b,label){
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    if(len<34*k)return;
    const nx=dy/len*5*k,ny=-dx/len*5*k;
    ctx.strokeStyle='#52605c';ctx.lineWidth=k;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);
    for(const p of [a,b]){ctx.moveTo(p[0]-nx,p[1]-ny);ctx.lineTo(p[0]+nx,p[1]+ny)}ctx.stroke();
    tag((a[0]+b[0])/2,(a[1]+b[1])/2,label);
  }
  /** Corte del montaje visto desde la base: lo que puede tocar la manija al girar. */
  function section(s,m,cam,scan){
    ctx.clearRect(0,0,W,H);
    const R=Math.max(s.dia,s.base)/2,out=s.handle?s.handleOut:0,head=s.head/2,lens=m.top+(s.gap||12);
    const high=Math.max(s.clearance??0,lens+45,m.axis+R+out)+12,wide=Math.max(R+out,s.spacing/2+s.roller/2,head)*2+50;
    const z=Math.min((W-90*k)/wide,(H-60*k)/(high+14))*cam.zoom,cx=W/2,floor=H/2+(high-14)*z/2;
    const X=v=>cx-v*z,Y=v=>floor-v*z,now=cam.sim?scan.angle:s.shift-s.start;
    const circle=(v,y,r,fill)=>{ctx.beginPath();ctx.arc(X(v),Y(y),r*z,0,TAU);ctx.fillStyle=fill;ctx.fill();ctx.stroke()};
    const hot=what=>cam.hit===what?'#e0341f':null;
    ctx.lineWidth=1.5*k;ctx.strokeStyle='#19312c';
    ctx.fillStyle=hot('table')||'#9aaba4';ctx.fillRect(cx-wide*z/2,Y(0),wide*z,10*z);
    if(s.clearance!==null){ctx.fillStyle=hot('gantry')||'#768687';ctx.fillRect(cx-wide*z/2,Y(s.clearance+9),wide*z,9*z)}
    ctx.fillStyle=hot('head')||'#424f52';ctx.fillRect(X(head),Y(lens+40),2*head*z,40*z);
    ctx.strokeStyle='#de6026';ctx.beginPath();ctx.moveTo(cx,Y(lens));ctx.lineTo(cx,Y(m.top));ctx.stroke();ctx.strokeStyle='#19312c';
    if(s.handle){
      const at=(phi,r,t)=>{const a=phi*PI/180;return [X(r*Math.sin(a)+t*Math.cos(a)),Y(m.axis+r*Math.cos(a)-t*Math.sin(a))]};
      const bar=(phi,color)=>{
        ctx.beginPath();for(const [r,t] of [[R-1,-1],[R+out,-1],[R+out,1],[R-1,1]])ctx.lineTo(...at(phi,r,t*s.handleWidth/2));
        ctx.closePath();ctx.fillStyle=color;ctx.fill();
      };
      // Sombra de la manija en los dos extremos del diseño.
      ctx.globalAlpha=.25;for(const a of [s.shift-s.arc/2,s.shift+s.arc/2])bar(s.handleAngle-a,m.turn.at(a)?'#e0341f':s.handleColor);ctx.globalAlpha=1;
      bar(s.handleAngle-now,cam.hit?'#e0341f':s.handleColor);ctx.stroke();
    }
    for(const side of [-1,1])circle(side*s.spacing/2,s.axis,s.roller/2,hot('roller')||'#49565a');
    circle(0,m.axis,R,s.bodyColor);
    // Diseño sobre la superficie.
    ctx.strokeStyle=s.ink;ctx.lineWidth=5*k;ctx.beginPath();
    const turn=a=>-PI/2-(a-now)*PI/180;ctx.arc(cx,Y(m.axis),R*z-3*k,turn(s.shift+s.arc/2),turn(s.shift-s.arc/2));ctx.stroke();
    tag(cx,Y(lens+20),'Cabezal');tag(cx,Y(m.axis),'Termo');
    if(s.spacing>s.roller+4)tag(X(-s.spacing/2)+(s.roller/2+4)*z+34*k,Y(s.axis),'Rodillo');
    if(s.clearance!==null)tag(cx+wide*z/2-34*k,Y(s.clearance+4),'Viga');
    if(cam.hit)tag(cx,Y(0)+5*z,`La manija choca con ${clashNames[cam.hit]}`);
  }
  function render(s,m,cam,texture,scan){
    const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
    k=Math.min(cam.playing||cam.moving?1:2,Math.max(1.4,devicePixelRatio||1),1600/w,1100/h);
    W=Math.round(w*k);H=Math.round(h*k);
    if(canvas.width!==W||canvas.height!==H||!frame){
      canvas.width=W;canvas.height=H;frame=ctx.createImageData(W,H);depth=new Float32Array(W*H);pixels=frame.data;
    }
    if(cam.view==='machine'&&cam.cut)return section(s,m,cam,scan);
    const upright=cam.view==='piece', machine=cam.view==='machine', d=Medidas.machine;
    const L=s.height,R=s.dia/2,B=s.base/2,maxR=Math.max(R,B)+Math.max(s.handle?s.handleOut:0,...m.zones.map(z=>z.kind==='rise'?z.amount:0)),total=L+s.lid;
    const angle=cam.yaw,tilt=cam.tilt;cos=Math.cos(angle);sin=Math.sin(angle);ce=Math.cos(tilt);se=Math.sin(tilt);
    ox=W/2;oy=H/2;cy=upright?s.lid/2:cam.detail?m.axis:((d.height+s.riser)/2);
    const halfWidth=cam.detail?Math.max(total,s.length+95)/2:d.width/2;
    const halfDepth=cam.detail?Math.max(maxR+15,s.spacing/2+s.roller):d.depth/2;
    const spanX=2*(halfWidth*Math.abs(cos)+halfDepth*Math.abs(sin));
    const spanY=2*(halfDepth*Math.abs(cos)+halfWidth*Math.abs(sin))*se+(cam.detail?Math.max(200,2*m.top):d.height+s.riser)*ce;
    const room=W-(w<480?72:120)*k;
    scale=cam.zoom*(upright?Math.min(room/(maxR*2+25),(H-74*k)/(total*ce+2*maxR*se)):Math.min(room/spanX,(H-70*k)/spanY));
    const lid=0x343d41,steel=0xb3bbba,carbon=0x313c40,aluminum=0x768687,orange=0xde6026;
    if(cam.view==='plan'){
      ctx.clearRect(0,0,W,H);
      const z=Math.min((W-68*k)/m.circ,(H-65*k)/L)*cam.zoom,sw=m.circ*z,sh=L*z,x=ox-sw/2,y=oy-sh/2;
      cam.plane={x,y,sw,sh};
      ctx.fillStyle=s.bodyColor;ctx.fillRect(x,y,sw,sh);
      if(cam.sim&&(scan.pass===0||s.power===0)){
        ctx.globalAlpha=.28;ctx.drawImage(texture,x,y,sw,sh);ctx.globalAlpha=1;
        if(m.lines){if(s.power!==0)ctx.drawImage(cam.done?.canvas||texture,x,y,sw,sh)}
        else if(s.power!==0){
          const back=Medidas.backwards(s,scan.row),lineY=y+sh*(s.offset+s.mark*scan.row/m.rows)/L,lineH=sh*s.mark/m.rows/L;
          ctx.save();ctx.beginPath();ctx.rect(x,y,sw,lineY-y);
          for(const j of [-1,0,1]){
            const width=sw*s.arc/360,left=ox+sw*(s.shift/360+j)-width/2;
            ctx.rect(left+(back?width*scan.across:0),lineY,width*(back?1-scan.across:scan.across),lineH);
          }
          ctx.clip();ctx.drawImage(texture,x,y,sw,sh);ctx.restore();
        }
      }else ctx.drawImage(texture,x,y,sw,sh);
      ctx.strokeStyle=s.ink;ctx.lineWidth=k;ctx.setLineDash([5*k,4*k]);ctx.save();ctx.beginPath();ctx.rect(x,y,sw,sh);ctx.clip();
      for(const step of [-1,0,1])ctx.strokeRect(ox+sw*(s.shift/360+step)-m.arc*z/2,y+s.offset*z,m.arc*z,s.mark*z);
      ctx.setLineDash([]);
      for(const {lo,span} of m.turn?.blocked||[])for(const [a,b] of Medidas.intervals({angle:lo+span/2,span})){
        const left=ox+sw*a/360,wide=sw*(b-a)/360;
        ctx.save();ctx.beginPath();ctx.rect(left,y,wide,sh);ctx.clip();
        ctx.fillStyle='#a3241930';ctx.fillRect(left,y,wide,sh);ctx.strokeStyle='#ffb4a8';ctx.lineWidth=1.5*k;ctx.beginPath();
        for(let d=left-sh;d<left+wide;d+=14*k){ctx.moveTo(d,y+sh);ctx.lineTo(d+sh,y)}
        ctx.stroke();ctx.strokeRect(left,y,wide,sh);ctx.restore();
        if(wide>90*k)tag(left+wide/2,y+sh-18*k,'Acá la manija choca');
      }
      for(const z of m.avoid)for(const [lo,hi] of Medidas.intervals(z)){
        const a=ox+sw*lo/360,h=z.height;
        const top=y+sh*z.top/L,wide=sw*(hi-lo)/360,tall=sh*h/L;
        ctx.fillStyle='#ffb75580';ctx.fillRect(a,top,wide,tall);ctx.strokeStyle='#fff2ca';ctx.strokeRect(a,top,wide,tall);
        if(tall>22*k&&wide>85*k)tag(a+wide/2,top+tall/2,{dip:'Depresión',rise:'Elevación',handle:'Manija',avoid:'Sin marca'}[z.kind]);
      }
      if(!cam.sim&&cam.safe){
        const sf=cam.safe,sy=y+sf.top*z,sh2=(sf.bottom-sf.top)*z;
        ctx.save();ctx.strokeStyle='#006552aa';ctx.lineWidth=1.5*k;ctx.setLineDash([6*k,4*k]);
        for(const [lo,hi] of Medidas.intervals({angle:(sf.lo+sf.hi)/2,span:sf.span})){
          const sx=ox+sw*lo/360,sw2=sw*(hi-lo)/360;
          ctx.strokeRect(sx,sy,sw2,sh2);
        }
        ctx.restore();
      }
      if(cam.snapX!==null&&cam.snapX!==undefined){
        const sx=ox+sw*cam.snapX/360;
        ctx.save();ctx.strokeStyle='#006552';ctx.lineWidth=1.5*k;ctx.setLineDash([4*k,4*k]);
        ctx.beginPath();ctx.moveTo(sx,y);ctx.lineTo(sx,y+sh);ctx.stroke();ctx.restore();
      }
      if(cam.snapY!==null&&cam.snapY!==undefined){
        const sy=y+cam.snapY*z;
        ctx.save();ctx.strokeStyle='#006552';ctx.lineWidth=1.5*k;ctx.setLineDash([4*k,4*k]);
        ctx.beginPath();ctx.moveTo(x,sy);ctx.lineTo(x+sw,sy);ctx.stroke();ctx.restore();
      }
      if(!cam.sim){
        const rx=ox+sw*s.shift/360-m.arc*z/2,ry=y+s.offset*z,rw=m.arc*z,rh=s.mark*z;
        ctx.strokeStyle='#006552';ctx.lineWidth=2*k;ctx.setLineDash([]);
        ctx.strokeRect(rx,ry,rw,rh);
        const hr=5.5*k;
        ctx.fillStyle='#ffffff';ctx.strokeStyle='#006552';ctx.lineWidth=2*k;
        for(const [hx,hy] of [[rx,ry],[rx+rw/2,ry],[rx+rw,ry],[rx+rw,ry+rh/2],[rx+rw,ry+rh],[rx+rw/2,ry+rh],[rx,ry+rh],[rx,ry+rh/2]]){
          ctx.beginPath();ctx.arc(hx,hy,hr,0,TAU);ctx.fill();ctx.stroke();
        }
      }
      if(cam.sim){
        const py=y+sh*scan.depth/L,px=ox+sw*scan.angle/360;
        ctx.strokeStyle='#ffffff';ctx.lineWidth=k;ctx.beginPath();
        for(const j of [-1,0,1]){const x0=ox+sw*(s.shift/360+j);ctx.moveTo(x0-sw*s.arc/720,py);ctx.lineTo(x0+sw*s.arc/720,py)}ctx.stroke();
        ctx.beginPath();ctx.arc(px,py,6*k,0,TAU);ctx.fillStyle=scan.state==='mark'?'#ff521c':scan.state==='skip'?'#8b3409':'#19312c';ctx.fill();ctx.stroke();
      }
      ctx.restore();ctx.setLineDash([]);
      if(cam.dims){dimension([x,y-15*k],[x+sw,y-15*k],`${fmt(m.circ)} mm`);dimension([x-10*k,y],[x-10*k,y+sh],`${fmt(L)} mm`)}
      return;
    }
    const tex=cam.done?.data||m.texture,partial=!m.lines&&cam.sim&&scan.pass===0&&scan.part<1;
    edge=partial?(s.offset+s.mark*scan.row/m.rows)/L:2;
    limit=partial?edge+s.mark/m.rows/L:2;
    if(cam.sim&&s.power===0)limit=0;
    reverse=Medidas.backwards(s,scan.row);center=.5+s.shift/360;cut=(scan.across-.5)*s.arc/360;
    const rotation=machine? -PI/2-(cam.sim?s.shift+(scan.across-.5)*s.arc:s.shift-s.start)*PI/180:s.start*PI/180;
    const crash=machine&&cam.hit;let contact;
    const mount=machine?m.axis:0;
    function band(from,to,r1,r2,color,metal=false,rib=false,art=null){
      drum((t,u,v)=>{const pos=L/2-from-t*(to-from);return upright?[u,pos,v]:[pos,mount-u,v]},r1,r2,color,rotation,art,metal,rib,144);
    }
    function piece(){
    const color=parseInt(s.bodyColor.slice(1),16),rad=PI/180;
    function point(y,a,r,side=0){
      const t=a*rad+rotation,u=r*Math.sin(t)+side*Math.cos(t),v=r*Math.cos(t)-side*Math.sin(t);
      return project(upright?[u,L/2-y,v]:[L/2-y,mount-u,v]);
    }
    if(!m.sections)band(0,L,R,B,color,false,false,tex);
    else{
      const vertex=(y,a,delta)=>[...point(y,a,m.diameter(y)/2+delta),.5+a/360,y/L];
      for(const {top,bottom,parts} of m.sections){
        let last=parts.at(-1).delta;
        for(const {lo,hi,delta,prior} of parts){
          const a=vertex(top,lo,delta),b=vertex(bottom,lo,delta),c=vertex(bottom,hi,delta),d=vertex(top,hi,delta);
          const t=(lo+hi)*rad/2+rotation;
          const light=.57+.54*Math.max(0,Math.cos(t+sin*1.15+.55))+.13*Math.cos(2*t+.3);
          quad(a,b,c,d,color,light*(delta<0?.79:delta>0?1.12:1),tex);
          if(last!==delta)quad(a,b,vertex(bottom,lo,last),vertex(top,lo,last),color,.53);
          if(top===0)triangle(point(top,0,0),a,d,color,1.08);
          else if(prior!==delta)quad(a,d,vertex(top,hi,prior),vertex(top,lo,prior),color,delta>prior?1.55:.48);
          if(bottom===L)triangle(point(L,0,0),b,c,color,.76);
          last=delta;
        }
      }
    }
    if(s.handle){
      const top=s.handleTop,end=top+s.handleHeight,t=s.handleThick,angle=s.handleAngle;
      const baseCol=parseInt(s.handleColor.slice(1),16);
      const col=crash?0xe0341f:baseCol;
      if(s.band){
        const r=m.diameter(top)/2+3;
        const tint=crash?col:((Math.min(255,((baseCol>>16)+45))<<16)|(Math.min(255,(((baseCol>>8)&255)+65))<<8)|Math.min(255,(baseCol&255)+65));
        band(top,Math.min(L,top+t*1.75),r,r,tint);
      }
      const outside=Math.max(m.diameter(top),m.diameter(end))/2+s.handleOut;
      function prism(corners){
        const v=corners.map(([y,r])=>[-1,1].map(side=>point(y,angle,r,side*s.handleWidth/2))).flat();
        // v: [y0r0-, y0r0+, y1r0-, y1r0+, y1r1-, y1r1+, y0r1-, y0r1+]
        for(const [a,b,c,d,f] of [[0,2,4,6,.82],[1,3,5,7,1.17],[0,6,7,1,1.36],[2,4,5,3,.55],[0,2,3,1,.68],[6,4,5,7,1]])quad(v[a],v[b],v[c],v[d],col,f);
      }
      function rail(y0,y1,r0,r1){
        prism([[y0,r0],[y1,r0],[y1,r1],[y0,r1]]);
      }
      const armTop=s.band?top+Math.min(4,t*.25):top;
      rail(armTop,armTop+t,Math.min(m.diameter(armTop),m.diameter(armTop+t))/2-2,outside);
      if(s.band){
        // Manija abierta tipo J: baja recta y curva hacia adentro sin volver a tocar el cuerpo.
        const bodyEnd=m.diameter(end)/2,inner=outside-t,bend=Math.max(armTop+t,end-t*1.9);
        const tipR=Math.min(inner-2,Math.max(bodyEnd+12,bodyEnd+(outside-bodyEnd)*.22));
        rail(armTop+t,bend,inner,outside);
        prism([[bend,inner],[end-t*.55,tipR],[end,tipR+t*.45],[bend,outside]]);
      }else{
        rail(end-t,end,Math.min(m.diameter(end-t),m.diameter(end))/2-2,outside);
        rail(armTop+t,end-t,outside-t,outside);
      }
      contact=point((top+end)/2,angle,outside);
    }
    if(s.lid>0){
      band(-s.lid,0,R*.95,R,lid,false,true);band(-s.lid,-s.lid*.82,R*.94,R*.96,carbon);
      band(-s.lid*.21,0,R*1.002,R,steel,true);
      band(-s.lid,-s.lid*.99,R*.76,R*.76,0x182326);
    }
    if(!m.sections)band(L-Math.min(4,L*.03),L,B*1.004,B*.998,steel,true);
    }
    const key=[W,H,cam.yaw,cam.tilt,cam.detail,cam.zoom,cam.grid].join('/');
    const reuse=machine&&cache?.m===m&&cache.key===key;
    if(reuse){depth.set(cache.depth);pixels.set(cache.pixels)}else{depth.fill(-Infinity);pixels.fill(0)}
    if(machine){
      const a=d.width/2,b=d.depth/2,level=42+s.riser;
      const gantry=s.clearance??(d.height+s.riser-40),beamY=gantry+15;
      const col=0x566367;
      if(!reuse){
      if(!cam.detail){
        for(const sign of [-1,1]){
          const x=sign*(a-19),z=sign*(b-19);
          for(const edge of [-1,1]){
            box(x,level/2,edge*(b-19),36,level,36,carbon);
            box(x,4,edge*(b-19),38,8,38,0x242a2b);
          }
          box(x,level,0,38,36,d.depth,col);box(0,level,z,d.width-76,36,38,col);
          box(x,level+19,0,8,2,d.depth-14,steel);box(x-10*sign,level+19,0,5,3,d.depth-16,carbon);
          box(0,level+18,z,d.width-90,2,4,steel);
          for(let pos=-290;pos<300;pos+=10)box(pos,level+19,z+8,pos%50===0?2:1,1,pos%50===0?9:5,carbon);
          box(x,level+30,-42,36,22,94,carbon);
          box(x,(beamY+level+20)/2,-40,31,Math.max(8,beamY-level-20),59,aluminum);
          box(x,beamY,-42,36,36,56,carbon);
        }
        if(cam.grid){
          for(let i=-200;i<=200;i+=50){const color=Math.abs(i)===200?0x007463:0x9db3aa,weight=Math.abs(i)===200?2.6:1.25;
            box(i,0,0,weight,.6,d.area,color);box(0,0,i,d.area,.6,weight,color)}
        }
        box(0,beamY,-43,d.width-52,30,34,aluminum);box(0,beamY+4,-25,d.width-72,6,3,steel);
        box(0,beamY-7,-25,d.width-72,4,3,carbon);
        for(let j=-295;j<296;j+=9)box(j,beamY+17,-47,8,6,13,carbon);
        box(209,level+15,b-31,144,54,61,carbon);box(192,level+43,b-31,80,3,45,0x142326);
        box(192,level+45,b-31,65,2,32,0x448079);box(257,level+46,b-32,18,8,20,orange);
        for(let i=0;i<3;i++)box(161+i*21,level+13,b-.6,12,6,1,0x131a19);
      }
      const half=s.length/2,sep=s.spacing/2,rr=s.roller/2;
      box(0,3,0,s.length+32,6,s.spacing+s.roller+25,carbon);
      for(const sign of [-1,1]){
        box(sign*(half+6),s.axis/2,0,12,s.axis,s.spacing+s.roller+10,aluminum);
        const roller=(t,u,v)=>[(t-.5)*s.length,s.axis+u,sign*sep+v];
        drum(roller,rr,rr,0x49565a,0,null,false,true,56);
        for(const side of [-1,1])drum((t,u,v)=>[side*(half+14*t),s.axis+u,sign*sep+v],rr*.52,rr*.52,steel,0,null,true,false,32);
      }
      box(-half-32,s.axis,-sep,37,36,38,carbon);box(-half-50,s.axis,-sep,4,34,36,steel);
      if(!cam.moving)cache={key,m,depth:depth.slice(),pixels:pixels.slice()};
      }
      const hx=L/2-scan.depth,hy=m.axis+m.diameter(scan.depth)/2,tip=hy+(s.gap??12);
      box(hx,beamY,-22,67,45,12,carbon);box(hx,tip+53,0,54,76,46,0x424f52);
      box(hx,tip+10,0,49,20,42,orange);box(hx,tip+88,0,50,7,45,steel);
      for(let i=0;i<8;i++)box(hx,tip+29+i*7,24,43,3,3,0x1c2425);
      box(hx,tip+20,24,46,6,4,steel);
      if(cam.sim&&scan.state==='mark'&&scan.part<1)box(hx,(hy+tip)/2,0,1.5,tip-hy,1.5,0xff521c);
    }
    piece();
    ctx.putImageData(frame,0,0);
    if(crash&&contact){
      ctx.strokeStyle='#a32419';ctx.lineWidth=3*k;ctx.beginPath();ctx.arc(contact[0],contact[1],16*k,0,TAU);ctx.stroke();
      tag(contact[0],contact[1]+32*k,`Choca con ${clashNames[cam.hit]}`);
    }
    if(!cam.dims)return;
    if(upright){
      const side=maxR*scale+38*k;
      dimension([ox-side,oy-total*ce*scale/2],[ox-side,oy+total*ce*scale/2],`${fmt(total)} mm`);
      const bottom=oy+(total*ce/2+B*se)*scale+16*k;
      dimension([ox-B*scale,bottom],[ox+B*scale,bottom],`Ø ${fmt(s.base)}`);
    }else if(cam.detail){
      dimension(project([-L/2,0,halfDepth+14]),project([L/2,0,halfDepth+14]),`${fmt(L)} mm`);
    }else{
      const x=d.width/2,z=d.depth/2;
      dimension(project([-x,0,z+18]),project([x,0,z+18]),'673 mm');
      dimension(project([x+20,0,-z]),project([x+20,0,z]),'660 mm');
      if(se<.65)dimension(project([-x-16,0,-z]),project([-x-16,d.height+s.riser,-z]),`${fmt(d.height+s.riser)} mm`);
    }
  }
  return render;
}
