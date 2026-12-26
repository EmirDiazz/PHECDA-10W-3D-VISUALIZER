import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {mismaRed,nombreLocal} from './red.mjs';
import {trayecto} from './trayecto.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const loopback='127.0.0.1';
const mime={html:'text/html',js:'text/javascript',css:'text/css'};
const maxTrabajo=1100000,maxProyecto=25000000;
const intentos=8,espera=60000;
const politica="default-src 'none'; style-src 'self'; script-src 'self'; img-src data: blob:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";

/** G-code del diseño para abrirlo en LaserGRBL u otro programa. No toca la máquina. */
export function programa({input,laser}){
  const {gcode,plan,...r}=trayecto(input,{work:[0,0,0],machine:[0,0,0]},laser);
  return {gcode:['; Phecda 3D: X de boca a base, Y gira el rodillo','; Empieza en la esquina del marco (X0 Y0). Marco: '+r.dx+' x '+Number(r.dy.toFixed(3))+' mm de maquina',
    '; Avance medido: '+r.scale+' mm de superficie por cada 10 mm de Y','G21','G90','G94',...gcode.split('\n'),'M5',''].join('\r\n'),lineas:gcode.split('\n').length};
}

/**
 * Sirve el editor, los proyectos compartidos y el panel de la Phecda.
 * En la propia PC no pide código. Desde las redes que devuelve `redes()` lo exige en cada
 * consulta de control o de proyectos, y nunca lo entrega dentro de las páginas.
 */
export function atender(desk,{redes=()=>[],accessCode=null,almacen=null,estado=()=>({}),compartir=()=>null,simulada=null}={}){
  const scripts=['red.js',...(desk?['operador.js']:[])];
  const files=new Map(['editor.js','medidas.js','trazos.js','vectores.js','escena.js','taller.css',...scripts].map(name=>['/'+name,read(name)]));
  const secret=randomUUID(),arranque=randomUUID(),fallos=new Map();
  files.set('/index.html',read('index.html')
    .replace('</head>',`<meta name="puesto" content="${secret}"><meta name="arranque" content="${arranque}">${scripts.map(f=>`<script defer src="${f}"></script>`).join('')}</head>`)
    .replace('</body>',()=>(desk?read('operador.html'):'')+'</body>'));
  const sameCode=candidate=>typeof candidate==='string'&&typeof accessCode==='string'&&
    Buffer.byteLength(candidate)===Buffer.byteLength(accessCode)&&timingSafeEqual(Buffer.from(candidate),Buffer.from(accessCode));
  const acciones={
    ...(desk?{
      estado:()=>desk.status(),
      preparar:(owner,data)=>desk.prepare(owner,data),
      revisar:(owner,data)=>desk.engrave(owner,data),
      iniciar:(owner,data)=>desk.start(owner,data),
      supervisar:(owner,data)=>desk.progress(owner,data.id),
      detener:()=>desk.stop(),
      pausar:()=>desk.pausar(),
      seguir:()=>desk.seguir(),
      marcar:()=>desk.marcar(),
      registro:(owner,data)=>desk.registro(Number(data.desde)||0),
      mover:(owner,data)=>desk.manual(owner,data),
      'laser-preparar':(owner,data)=>desk.prepareLaser(owner,data),
      laser:(owner,data)=>desk.laser(owner,data),
      ajustes:()=>desk.readSettings(),
      origen:owner=>desk.home(owner),
      'fijar-origen':()=>desk.setOrigin(),
      desbloquear:owner=>desk.unlock(owner),
      reactivar:(owner,data)=>desk.reactivar(data),
      descartar:owner=>desk.discard(owner)
    }:{}),
    ...(simulada?{'practica-reiniciar':()=>{simulada.reiniciar();return {}}}:{}),
    ...(almacen?{
      proyectos:()=>almacen.lista(),
      'proyecto-guardar':(owner,data)=>almacen.guardar(data),
      'proyecto-abrir':(owner,data)=>almacen.abrir(data),
      'proyecto-borrar':(owner,data)=>almacen.borrar(data),
      'proyecto-copias':()=>almacen.copias(),
      'proyecto-recuperar':(owner,data)=>almacen.recuperar(data),
      valores:()=>almacen.valores(),
      'valor-guardar':(owner,data)=>almacen.guardarValor(data),
      'valor-borrar':(owner,data)=>almacen.borrarValor(data)
    }:{}),
    programa:(owner,data)=>programa(data),
    acceso:()=>({ok:true}),
    compartir:(owner,data,isLocal)=>compartir(isLocal)
  };
  return async(req,res)=>{
    const h=req.headers;
    const localAddress=(req.socket.localAddress||'').replace(/^::ffff:/,'');
    const remoteAddress=(req.socket.remoteAddress||'').replace(/^::ffff:/,'');
    const isLocal=localAddress===loopback;
    const isLan=!isLocal&&!!accessCode&&redes().some(r=>r.address===localAddress&&mismaRed(remoteAddress,r));
    const hosts=(isLocal?[loopback,'localhost']:[localAddress,nombreLocal]).map(name=>`${name}:${req.socket.localPort}`);
    res.setHeader('Content-Security-Policy',politica);
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Referrer-Policy','no-referrer');
    const reply=(status,value)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(value));
    const reject=()=>reply(403,{error:'Abrí el taller desde la dirección que muestra la PC, en la misma red.'});
    if((!isLocal&&!isLan)||!hosts.includes(h.host))return reject();
    if(req.method==='GET'||req.method==='HEAD'){
      const path=req.url.split('?')[0];
      if(path==='/estado.json')return reply(200,{app:'phecda-taller',arranque,control:!!desk,...estado(),...desk?.resumen()});
      const file=files.get(path==='/'?'/index.html':path);
      if(file===undefined)return reply(404,{});
      res.writeHead(200,{'Content-Type':(path==='/'?'text/html':mime[path.split('.').pop()])+'; charset=utf-8'});
      return res.end(req.method==='HEAD'?undefined:file);
    }
    const action=req.url.slice(9),owner=h['x-ventana'];
    if(req.method!=='POST'||h.origin!==`http://${h.host}`||h['x-puesto']!==secret||h['content-type']!=='application/json'||
      (h['sec-fetch-site']&&h['sec-fetch-site']!=='same-origin')||!req.url.startsWith('/control/')||
      !/^[\da-f-]{36}$/.test(owner)||!Object.hasOwn(acciones,action))
      return h['x-puesto']&&h['x-puesto']!==secret?reply(403,{error:'El taller se reinició. Recargá la página.',reload:true}):reject();
    if(!isLocal){
      const f=fallos.get(remoteAddress);
      if(f?.n>=intentos&&Date.now()<f.hasta)return reply(429,{error:'Demasiados códigos incorrectos. Esperá un minuto.',needCode:true});
      if(!sameCode(h['x-clave'])){
        if(h['x-clave'])fallos.set(remoteAddress,{n:f&&Date.now()<f.hasta?f.n+1:1,hasta:Date.now()+espera});
        return reply(403,{error:h['x-clave']?'El código no coincide. Miralo en la PC conectada a la Phecda.':'Ingresá el código de acceso que muestra la PC conectada a la Phecda.',needCode:true});
      }
      fallos.delete(remoteAddress);
    }
    const limite=action==='proyecto-guardar'?maxProyecto:maxTrabajo;
    if(!h['content-length']||Number(h['content-length'])>limite)return reply(413,{error:'El archivo o el trabajo supera el tamaño permitido.'});
    try{
      const parts=[];
      for await(const chunk of req)parts.push(chunk);
      const data=JSON.parse(Buffer.concat(parts).toString('utf8'));
      if(!data||typeof data!=='object'||Array.isArray(data))return reply(400,{error:'Datos no válidos.'});
      return reply(200,await acciones[action](owner,data,isLocal));
    }catch(e){return reply(409,{error:e instanceof SyntaxError?'Datos no válidos.':e.message})}
  };
}
export const servidor=handler=>createServer({requestTimeout:60000,headersTimeout:5000},handler);
export const servidorLocal=(desk,opciones)=>servidor(atender(desk,opciones));

/** Manda las direcciones cortas o viejas a la dirección única del taller. */
export function redireccion(port){
  return createServer({requestTimeout:5000,headersTimeout:5000},(req,res)=>{
    const name=(req.headers.host||'').split(':')[0];
    if(!/^[\w.-]+$/.test(name)||!['GET','HEAD'].includes(req.method))return res.writeHead(400).end();
    res.writeHead(302,{Location:`http://${name}:${port}/`,'Cache-Control':'no-store'}).end();
  });
}
