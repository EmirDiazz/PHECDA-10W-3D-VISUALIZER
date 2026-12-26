// QR en modo byte, corrección L, versiones 1 a 5: alcanza para una dirección de hasta 106 caracteres.
const tabla=[,[19,7],[34,10],[55,15],[80,20],[108,26]];
const exp=[],log=[];
for(let i=0,x=1;i<255;i++){exp[i]=x;log[x]=i;x<<=1;if(x&256)x^=0x11d}
const por=(a,b)=>a&&b?exp[(log[a]+log[b])%255]:0;

function correccion(datos,n){
  let gen=[1];
  for(let i=0;i<n;i++){
    const next=Array(gen.length+1).fill(0);
    gen.forEach((g,j)=>{next[j]^=g;next[j+1]^=por(g,exp[i])});gen=next;
  }
  const resto=[...datos,...Array(n).fill(0)];
  for(let i=0;i<datos.length;i++){const f=resto[i];if(f)gen.forEach((g,j)=>{resto[i+j]^=por(g,f)})}
  return resto.slice(datos.length);
}
const mascaras=[(y,x)=>(y+x)%2,(y)=>y%2,(y,x)=>x%3,(y,x)=>(y+x)%3,(y,x)=>((y>>1)+Math.floor(x/3))%2,
  (y,x)=>y*x%2+y*x%3,(y,x)=>(y*x%2+y*x%3)%2,(y,x)=>((y+x)%2+y*x%3)%2];

function castigo(m){
  const n=m.length;let total=0,oscuros=0;
  for(const get of [(a,b)=>m[a][b],(a,b)=>m[b][a]])for(let a=0;a<n;a++){
    let run=0,last=-1,linea='';
    for(let b=0;b<n;b++){
      const v=get(a,b);linea+=v;
      if(v===last)run++;else{if(run>=5)total+=run-2;run=1;last=v}
    }
    if(run>=5)total+=run-2;
    for(const p of ['10111010000','00001011101'])for(let i=linea.indexOf(p);i>=0;i=linea.indexOf(p,i+1))total+=40;
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    oscuros+=m[y][x];
    if(y&&x&&m[y][x]===m[y-1][x]&&m[y][x]===m[y][x-1]&&m[y][x]===m[y-1][x-1])total+=3;
  }
  return total+10*Math.floor(Math.abs(oscuros*20/(n*n)-10));
}

/** Devuelve una matriz de 0 y 1, sin margen. */
export function qr(texto){
  const bytes=[...Buffer.from(texto)],version=tabla.findIndex(t=>t&&bytes.length<=t[0]-2);
  if(version<0)throw Error('La dirección es demasiado larga para el QR.');
  const [capacidad,ec]=tabla[version],n=17+4*version;
  let bits='0100'+bytes.length.toString(2).padStart(8,'0')+bytes.map(b=>b.toString(2).padStart(8,'0')).join('')+'0000';
  bits=bits.slice(0,capacidad*8);bits=bits.padEnd(Math.ceil(bits.length/8)*8,'0');
  const datos=bits.match(/.{8}/g).map(b=>parseInt(b,2));
  for(let i=0;datos.length<capacidad;i++)datos.push(i%2?0x11:0xec);
  const flujo=[...datos,...correccion(datos,ec)].map(b=>b.toString(2).padStart(8,'0')).join('');
  const base=Array.from({length:n},()=>Array(n).fill(null));
  const buscador=(cy,cx)=>{
    for(let y=-4;y<=4;y++)for(let x=-4;x<=4;x++){
      const d=Math.max(Math.abs(y),Math.abs(x));
      if(base[cy+y]?.[cx+x]!==undefined)base[cy+y][cx+x]=d===2||d===4?0:1;
    }
  };
  buscador(3,3);buscador(3,n-4);buscador(n-4,3);
  if(version>1)for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)base[n-7+y][n-7+x]=Math.max(Math.abs(y),Math.abs(x))===1?0:1;
  for(let i=8;i<n-8;i++)base[6][i]=base[i][6]=1-i%2;
  const formato=(m,mask)=>{
    const d=(1<<3)|mask;let r=d<<10;
    for(let i=14;i>=10;i--)if(r>>i&1)r^=0x537<<(i-10);
    const f=((d<<10)|r)^0x5412,bit=i=>f>>i&1;
    for(let i=0;i<6;i++)m[i][8]=bit(i);
    m[7][8]=bit(6);m[8][8]=bit(7);m[8][7]=bit(8);
    for(let i=9;i<15;i++)m[8][14-i]=bit(i);
    for(let i=0;i<8;i++)m[8][n-1-i]=bit(i);
    for(let i=8;i<15;i++)m[n-15+i][8]=bit(i);
    m[n-8][8]=1;
  };
  formato(base,0);
  let mejor=null,menor=Infinity;
  mascaras.forEach((mascara,k)=>{
    const m=base.map(f=>[...f]);let at=0;
    for(let col=n-1,sube=true;col>0;col-=2,sube=!sube){
      if(col===6)col--;
      for(let i=0;i<n;i++)for(const x of [col,col-1]){
        const y=sube?n-1-i:i;
        if(m[y][x]===null)m[y][x]=Number(flujo[at++]||0)^(mascara(y,x)===0?1:0);
      }
    }
    formato(m,k);
    const p=castigo(m);if(p<menor){menor=p;mejor=m}
  });
  return mejor;
}
/** Trazo SVG con cuatro módulos de margen. */
export function qrTrazo(m){
  return {size:m.length+8,path:m.flatMap((f,y)=>f.map((v,x)=>v?`M${x+4} ${y+4}h1v1h-1z`:'')).join('')};
}
/** Texto para la consola: módulos claros llenos, porque el fondo es negro. */
export function qrConsola(m){
  const claro=(y,x)=>!(m[y]?.[x]===1),lineas=[];
  for(let y=-2;y<m.length+2;y+=2){
    let linea='';
    for(let x=-2;x<m.length+2;x++)linea+=claro(y,x)?claro(y+1,x)?'█':'▀':claro(y+1,x)?'▄':' ';
    lineas.push(linea);
  }
  return lineas.join('\n');
}
