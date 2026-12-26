'use strict';
/** Convierte dibujos en tinta: el canal alfa indica la fuerza, de 0 (nada) a 255 (máxima). */
const Trazos=(()=>{
  const niveles=[0,2,4,6,9,11,13,15];
  const bayer=[0,32,8,40,2,34,10,42,48,16,56,24,50,18,58,26,12,44,4,36,14,46,6,38,60,28,52,20,62,30,54,22,3,35,11,43,1,33,9,41,51,19,59,27,49,17,57,25,15,47,7,39,13,45,5,37,63,31,55,23,61,29,53,21];
  /** Reparto del error: columna, fila y peso. */
  const difusion={
    floyd:[[1,0,7/16],[-1,1,3/16],[0,1,5/16],[1,1,1/16]],
    atkinson:[[1,0,1/8],[2,0,1/8],[-1,1,1/8],[0,1,1/8],[1,1,1/8],[0,2,1/8]]};
  /** Claridad de un píxel, de 0 a 255, con los ajustes. Lo transparente cuenta como blanco. */
  function claridad(data,j,s){
    const a=data[j+3]/255,raw=(data[j]*.299+data[j+1]*.587+data[j+2]*.114)*a+255*(1-a);
    return (raw-128)*s.contrast/100+128+s.brightness;
  }
  function umbral(data,s){
    for(let j=0;j<data.length;j+=4){
      const light=(data[j]*.299+data[j+1]*.587+data[j+2]*.114-128)*s.contrast/100+128+s.brightness;
      if((light<s.threshold)===s.negative)data[j+3]=0;
    }
  }
  /** Puntos (dither) o grises (gray), con una celda por fila del recorrido y columnas igual de anchas. */
  function tonos(data,w,h,s,cols,rows){
    const sum=new Float64Array(cols*rows),count=new Uint32Array(cols*rows),shown=new Uint8Array(cols*rows);
    const cell=(x,y)=>Math.min(rows-1,Math.floor(y*rows/h))*cols+Math.min(cols-1,Math.floor(x*cols/w));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=4*(y*w+x),c=cell(x,y);sum[c]+=claridad(data,j,s);count[c]++;if(data[j+3])shown[c]=1;
    }
    const dark=new Float64Array(cols*rows),out=new Uint8Array(cols*rows);
    for(let c=0;c<dark.length;c++){
      const light=Math.max(0,Math.min(255,count[c]?sum[c]/count[c]:255));
      dark[c]=shown[c]?s.negative?light:255-light:0;
    }
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const c=y*cols+x;
      if(!shown[c])continue;
      if(s.tone==='gray')out[c]=17*niveles[Math.round(Math.max(0,Math.min(255,dark[c]))*7/255)];
      else if(s.dither==='bayer')out[c]=dark[c]>(bayer[(y%8)*8+x%8]+.5)*4?255:0;
      else{
        const on=dark[c]>=128;out[c]=on?255:0;
        const error=dark[c]-(on?255:0);
        for(const [dx,dy,part] of difusion[s.dither])if(x+dx>=0&&x+dx<cols&&y+dy<rows)dark[c+dy*cols+dx]+=error*part;
      }
    }
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)data[4*(y*w+x)+3]=out[cell(x,y)];
  }
  /** Deja solo una franja de `width` píxeles pegada al borde de cada figura. */
  function contorno(data,w,h,width){
    const far=new Float32Array(w*h),at=(x,y)=>x<0||y<0||x>=w||y>=h?0:far[y*w+x];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)far[y*w+x]=data[4*(y*w+x)+3]>127?Math.min(at(x-1,y)+1,at(x,y-1)+1,at(x-1,y-1)+1.414,at(x+1,y-1)+1.414):0;
    for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){
      const i=y*w+x;
      if(far[i])far[i]=Math.min(far[i],at(x+1,y)+1,at(x,y+1)+1,at(x+1,y+1)+1.414,at(x-1,y+1)+1.414);
      if(!far[i]||far[i]>Math.max(1,width))data[4*i+3]=0;
    }
  }
  /** Rectángulo que contiene lo que no es blanco ni transparente, o null si está vacío. */
  function recorte(data,w,h){
    let x0=w,y0=h,x1=-1,y1=-1;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=4*(y*w+x);
      if(data[j+3]>12&&data[j]+data[j+1]+data[j+2]<720){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
    }
    return x1<0?null:{x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};
  }
  const escala=(lo,hi,n)=>Array.from({length:n},(_,i)=>Math.round(n===1?lo:lo+(hi-lo)*i/(n-1)));
  const tabla=s=>({potencias:escala(s.testPowerMin,s.testPowerMax,s.testPowers),avances:escala(s.testFeedMin,s.testFeedMax,s.testFeeds)});
  /** Celdas de la tabla: una columna por potencia y una franja por velocidad, debajo de la de rótulos. */
  function celdas(t,w,h){
    const side=w*.17,cw=(w-side)/t.potencias.length,ch=h/(t.avances.length+1);
    return {side,cw,ch,rects:t.avances.flatMap((_,j)=>t.potencias.map((_,i)=>({level:i+1,x:side+cw*(i+.08),y:ch*(j+1.1),w:cw*.84,h:ch*.8})))};
  }
  /** Los rótulos ya dibujados pasan a la potencia del medio y cada celda recibe su nivel. */
  function rellenarTabla(data,w,h,t){
    const label=17*Math.ceil(t.potencias.length/2);
    for(let j=3;j<data.length;j+=4)data[j]=data[j]>127?label:0;
    for(const r of celdas(t,w,h).rects)for(let y=Math.round(r.y);y<Math.min(h,r.y+r.h);y++)for(let x=Math.round(r.x);x<Math.min(w,r.x+r.w);x++)data[4*(y*w+x)+3]=17*r.level;
  }
  const conTonos=s=>s.kind==='table'||s.tone==='gray'&&['image','both'].includes(s.kind);
  const nivel=(alpha,tones)=>tones?Math.round(alpha/17):alpha?15:0;
  /** Órdenes de movimiento que va a necesitar el recorrido, con los tramos de hasta 20 mm. */
  function ordenes(ink,rows,passes,dy,tones,oneWay){
    let total=0;const step=dy/ink.width,cost=n=>Math.ceil(n*step/20);
    for(let row=0;row<rows;row++){
      const base=4*Math.floor((row+.5)*ink.height/rows)*ink.width+3;
      let last=nivel(ink.data[base],tones),run=0;
      for(let x=0;x<ink.width;x++){
        const now=nivel(ink.data[base+4*x],tones);
        if(now!==last){total+=cost(run);run=0;last=now}
        run++;
      }
      total+=cost(run)+(oneWay?cost(ink.width):1);
    }
    return total*passes+20;
  }
  return {umbral,tonos,contorno,recorte,tabla,celdas,rellenarTabla,conTonos,nivel,ordenes};
})();
if(typeof module!=='undefined')module.exports=Trazos;
