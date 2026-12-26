import {readFileSync,writeFileSync} from 'node:fs';
import {randomInt} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {adaptador,Puesto} from './control.mjs';
import {atender,servidor,redireccion} from './puesto.mjs';
import {redesDeCasa,enlaceLaser,anunciar,nombreLocal} from './red.mjs';
import {Almacen} from './almacen.mjs';
import {Simulada} from './practica.mjs';
import {qr,qrTrazo,qrConsola} from './qr.mjs';

const practica=process.argv.includes('--practica'),abrir=process.argv.includes('--abrir');
const port=practica?8797:8787,puertoViejo=8788,local=`http://127.0.0.1:${port}/`;
const titulo=practica?'Phecda 3D · Práctica sin máquina':'Phecda 3D · Taller en red';

function codigo(){
  const valido=/^[A-Za-z0-9-]{6,40}$/,given=process.env.PHECDA_ACCESS_CODE?.trim();
  if(given&&valido.test(given))return given;
  const file=new URL('acceso-red.txt',import.meta.url);
  try{const saved=readFileSync(file,'utf8').trim();if(valido.test(saved))return saved}catch{}
  const letras='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code=Array.from({length:8},()=>letras[randomInt(letras.length)]).join('');
  writeFileSync(file,code+'\n',{encoding:'utf8'});
  return code;
}
function navegador(){
  if(abrir)spawn('rundll32',['url.dll,FileProtocolHandler',local],{detached:true,stdio:'ignore'}).unref();
}
const escuchar=(server,p,host)=>new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(p,host,()=>{server.off('error',reject);server.on('error',()=>{});resolve(server)});
});
async function yaAbierto(){
  try{return (await (await fetch(local+'estado.json',{signal:AbortSignal.timeout(1500)})).json()).app==='phecda-taller'}catch{return false}
}

async function puesto(){
  let modulos;
  try{modulos=await adaptador()}
  catch{
    console.error('No se encontró el adaptador de la Phecda (.dsh\\mcp\\phecda-laser en tu carpeta de usuario).\nEl editor funciona, pero sin control de la máquina.\n');
    return {};
  }
  const {PhecdaController,Esp3dClient}=modulos;
  if(practica){
    const simulada=new Simulada({ritmo:8});
    return {client:simulada,simulada,desk:new Puesto(simulada,PhecdaController)};
  }
  const client=new Esp3dClient(),ensure=client.ensureConnected.bind(client),enviar=client.request.bind(client);
  client.request=line=>{client.emit('enviada',line);return enviar(line)};
  client.ensureConnected=async()=>{
    if(!enlaceLaser())throw Error('Encendé la Phecda y conectá esta PC a la red wifi de la máquina.');
    return ensure();
  };
  return {client,desk:new Puesto(client,PhecdaController)};
}

async function run(){
  if(await yaAbierto()){console.log('El taller ya está abierto en esta PC: '+local);navegador();return}
  const fijos=[];
  if(!practica)try{fijos.push(await escuchar(redireccion(port),puertoViejo,'127.0.0.1'))}
  catch{
    console.error('Hay una versión anterior del taller abierta. Con la máquina quieta, usá «Detener Phecda.cmd» y volvé a iniciar.');
    process.exitCode=1;return;
  }
  const {client,desk,simulada}=await puesto(),accessCode=codigo();
  const enlaces=()=>redesDeCasa().filter(r=>activas.has(r.address)).map(r=>`http://${r.address}:${port}/`);
  const handler=atender(desk,{accessCode,simulada,redes:redesDeCasa,
    almacen:new Almacen(fileURLToPath(new URL('proyectos',import.meta.url))),
    estado:()=>({practica,wifi:practica||enlaceLaser()}),
    compartir:isLocal=>{
      const urls=enlaces();
      return {urls,name:`http://${nombreLocal}:${port}/`,
        ...(isLocal?{code:accessCode,qr:urls[0]?qrTrazo(qr(`${urls[0]}#clave=${accessCode}`)):null}:{})};
    }});
  const activas=new Map();
  try{fijos.push(await escuchar(servidor(handler),port,'127.0.0.1'))}
  catch(e){
    console.error(e.code==='EADDRINUSE'?`Otro programa usa el puerto ${port}. Cerralo y volvé a iniciar.`:e.message);
    for(const s of fijos)s.close();
    process.exitCode=1;return;
  }

  const avisadas=new Set();
  /** Sigue los cambios de red: router reiniciado, IP nueva o paso de cable a wifi. */
  async function sincronizar(){
    const redes=redesDeCasa();
    for(const [address,cerrar] of activas)if(!redes.some(r=>r.address===address)){
      cerrar();activas.delete(address);console.log(`Se perdió la red ${address}.`);
    }
    for(const red of redes)if(!activas.has(red.address)){
      const server=servidor(handler);
      try{await escuchar(server,port,red.address)}
      catch(e){
        if(!avisadas.has(red.address)){
          avisadas.add(red.address);
          console.error(e.code==='EADDRINUSE'?`La dirección ${red.address}:${port} está ocupada. Cerrá la versión anterior con «Detener Phecda.cmd».`:e.message);
        }
        continue;
      }
      const extras=[server];
      if(!practica)for(const p of [80,puertoViejo])try{extras.push(await escuchar(redireccion(port),p,red.address))}catch{}
      const callar=practica?()=>{}:anunciar(red);
      activas.set(red.address,()=>{callar();for(const s of extras){s.close();s.closeAllConnections()}});
      mostrar(red);
    }
  }
  function mostrar(red){
    const url=`http://${red.address}:${port}/`;
    console.log(`Desde celulares y otras computadoras de la casa (${red.name}):\n\n    ${url}${practica?'':`\n    http://${nombreLocal}/   (si tu equipo lo reconoce)`}\n    Código de acceso: ${accessCode}\n`);
    console.log(`Escaneá este QR para entrar con el código puesto:\n\n${qrConsola(qr(`${url}#clave=${accessCode}`))}\n`);
  }

  console.log(`${titulo}\n${'='.repeat(titulo.length)}\n\nEn esta PC: ${local}\n`);
  await sincronizar();
  if(!activas.size)console.log('La PC no está conectada a la red de la casa. Cuando se conecte, el taller se comparte solo.\n');
  if(practica)console.log('La máquina es simulada: nada de lo que hagas acá mueve ni enciende la Phecda.');
  else if(desk)console.log(enlaceLaser()?'Wifi de la Phecda: conectada.':'Sin conexión. Para grabar, conectá la PC a la wifi de tu Phecda.');
  console.log('Dejá esta ventana abierta. No la cierres durante un trabajo.\nAnte peligro, cortá la alimentación de la máquina.\n');
  navegador();

  let antes=enlaceLaser(),ocupado=false;
  const reloj=setInterval(async()=>{
    if(ocupado)return;
    ocupado=true;
    try{
      await sincronizar();
      const ahora=enlaceLaser();
      if(!practica&&ahora!==antes)console.log(ahora?'Wifi de la Phecda: conectada.':'Wifi de la Phecda: se perdió la conexión.');
      antes=ahora;
    }finally{ocupado=false}
  },4000);
  async function close(){
    clearInterval(reloj);
    if(desk?.laserActive)await desk.laserOff('Cierre del taller.').catch(()=>{});
    if(desk?.running||desk?.moving){console.error('Se pidió la parada. Verificá la máquina.');await desk.stop()}
    client?.close();
    for(const cerrar of activas.values())cerrar();
    for(const s of fijos){s.close();s.closeAllConnections()}
  }
  process.once('SIGINT',close);process.once('SIGTERM',close);process.once('SIGHUP',close);
}
run().catch(e=>{console.error('No se pudo iniciar el taller. '+e.message);process.exitCode=1});
