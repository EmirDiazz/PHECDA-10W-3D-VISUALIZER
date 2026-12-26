import {mkdir,readdir,readFile,rename,rmdir,lstat,unlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const fin='.phecda.json',maximo=200;
const reservado=/^(con|prn|aux|nul|com\d|lpt\d)$/i;

function ausente(e){if(e.code!=='ENOENT')throw e;return null}
const cambio='El proyecto cambió en la PC. Volvé a abrir Proyectos y revisalo antes de continuar.';
const revisionDe=info=>info&&`${info.ino}:${info.mtimeNs}:${info.size}`;
const consultar=ruta=>lstat(ruta,{bigint:true}).catch(ausente);
async function archivos(carpeta){
  const files=await readdir(carpeta,{withFileTypes:true}).catch(ausente)??[];
  const items=await Promise.all(files.filter(f=>f.isFile()&&f.name.endsWith(fin)).map(async f=>{
    const info=await consultar(join(carpeta,f.name));
    return info?.isFile()?{name:f.name.slice(0,-fin.length),saved:Number(info.mtimeMs),size:Number(info.size),revision:revisionDe(info)}:null;
  }));
  return items.filter(Boolean).sort((a,b)=>b.saved-a.saved);
}
function cambios(previo,actual){
  const keys=['dia','base','height','arc','mark','offset','shift','pitch','passes','power'];
  return keys.flatMap(key=>{
    const before=previo?.settings?.[key],after=actual.settings[key];
    return Number.isFinite(before)&&Number.isFinite(after)&&before!==after?[{key,before,after}]:[];
  });
}

export function nombreValido(texto){
  if(typeof texto!=='string')throw Error('Escribí un nombre para el proyecto.');
  const limpio=texto.normalize('NFC').replace(/[^\p{L}\p{N} _()-]/gu,' ').replace(/\s+/g,' ').trim().slice(0,60).trim();
  if(!limpio)throw Error('Escribí un nombre con letras o números.');
  return reservado.test(limpio)?limpio+' termo':limpio;
}

const campos=['nombre','material','potencia','minima','avance','paso','pasadas'];
const rango=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
function valorValido(v){
  return typeof v?.nombre==='string'&&!!v.nombre.trim()&&v.nombre.length<=60&&typeof v.material==='string'&&v.material.length<=40&&
    rango(v.potencia,1,100)&&rango(v.minima,1,v.potencia)&&rango(v.avance,100,10000)&&rango(v.paso,.05,5)&&rango(v.pasadas,1,10);
}

/** Proyectos guardados en la PC del taller. Borrar los mueve a «papelera». */
export class Almacen {
  #cola=Promise.resolve();
  constructor(carpeta){this.carpeta=carpeta}
  #modificar(fn){
    const turno=this.#cola.then(async()=>{
      await mkdir(this.carpeta,{recursive:true});
      const bloqueo=join(this.carpeta,'.guardando');
      try{await mkdir(bloqueo)}catch(e){
        if(e.code==='EEXIST')throw Error('Otro taller está guardando. Volvé a intentar en unos segundos.');
        throw e;
      }
      try{return await fn()}finally{await rmdir(bloqueo)}
    });
    this.#cola=turno.catch(()=>{});
    return turno;
  }
  ruta(nombre){return join(this.carpeta,nombreValido(nombre)+fin)}
  async #escribir(ruta,contenido){
    const temporal=join(this.carpeta,'.guardando','nuevo.tmp');
    try{await writeFile(temporal,contenido);await rename(temporal,ruta)}
    catch(e){await unlink(temporal).catch(ausente);throw e}
  }
  async lista(){return {projects:await archivos(this.carpeta)}}
  guardar(data){return this.#modificar(()=>this.#guardar(data))}
  async #guardar({name,project,replace,revision}){
    const nombre=nombreValido(name),ruta=this.ruta(nombre);
    if(![3,4,5,6,7,8].includes(project?.version)||!project.settings||typeof project.settings!=='object'||Array.isArray(project.settings))throw Error('El proyecto no es válido.');
    const previo=await consultar(ruta);
    if(replace===true&&(!previo||revision!==revisionDe(previo)))throw Error(cambio);
    const contenido=JSON.stringify(project);
    if(previo){
      if(!previo.isFile())throw Error('Elegí otro nombre para el proyecto.');
      const original=await readFile(ruta,'utf8');
      if(replace!==true){
        let anterior;
        try{anterior=JSON.parse(original)}catch{throw Error('No se pudo leer el proyecto anterior. Guardá con otro nombre.')}
        return {exists:true,name:nombre,revision:revisionDe(previo),changes:cambios(anterior,project)};
      }
      if(original===contenido)return {name:nombre};
      const carpeta=join(this.carpeta,'anteriores');
      await mkdir(carpeta,{recursive:true});
      await this.#escribir(join(carpeta,nombre+fin),original);
    }else if((await this.lista()).projects.length>=maximo)throw Error(`Ya hay ${maximo} proyectos guardados. Borrá alguno.`);
    await this.#escribir(ruta,contenido);
    return {name:nombre};
  }
  async copias(){
    const [anteriores,borrados]=await Promise.all(['anteriores','papelera'].map(d=>archivos(join(this.carpeta,d))));
    const copies=anteriores.map(p=>({kind:'anterior',id:`a:${p.name}:${p.revision}`,name:p.name,saved:p.saved}));
    for(const p of borrados){
      const match=/^(.+) (\d{13})$/.exec(p.name);
      if(match)copies.push({kind:'borrado',id:`b:${p.name}:${p.revision}`,name:match[1],saved:Number(match[2])});
    }
    return {copies:copies.sort((a,b)=>b.saved-a.saved)};
  }
  recuperar({id}){return this.#modificar(async()=>{
    const copia=(await this.copias()).copies.find(c=>c.id===id);
    if(!copia)throw Error('Esa copia ya no está disponible. Volvé a abrir la lista.');
    const {kind,name,saved}=copia;
    const ruta=kind==='anterior'?join(this.carpeta,'anteriores',name+fin):join(this.carpeta,'papelera',`${name} ${saved}${fin}`);
    let project;
    try{project=JSON.parse(await readFile(ruta,'utf8'))}catch{throw Error('No se pudo leer la copia. Revisala en la PC.')}
    let destino=nombreValido(name);
    for(let i=1;await consultar(this.ruta(destino));i++){
      if(i>maximo)throw Error('No hay lugar para otra copia.');
      const sufijo=i===1?' (copia)':` (copia ${i})`;
      destino=nombreValido(name.slice(0,60-sufijo.length).trimEnd()+sufijo);
    }
    return this.#guardar({name:destino,project});
  })}
  async abrir({name}){
    try{return {name:nombreValido(name),project:JSON.parse(await readFile(this.ruta(name),'utf8'))}}
    catch(e){throw Error(e.code==='ENOENT'?'Ese proyecto ya no está en la PC. Actualizá la lista.':'No se pudo leer ese proyecto.')}
  }
  /** Potencias y velocidades que ya dieron resultado, compartidas entre los equipos. */
  async valores(){
    try{
      const valores=JSON.parse(await readFile(join(this.carpeta,'valores.json'),'utf8'));
      if(Array.isArray(valores)&&valores.every(valorValido))return {valores};
    }catch(e){if(e.code==='ENOENT')return {valores:[]}}
    throw Error('No se pudieron leer los valores guardados. Revisá proyectos/valores.json en la PC.');
  }
  guardarValor(v){return this.#modificar(async()=>{
    if(!valorValido(v))throw Error('Poné un nombre y revisá la potencia, la velocidad, el paso y las pasadas.');
    const {valores}=await this.valores(),nombre=v.nombre.trim();
    const resto=valores.filter(x=>x.nombre.toLowerCase()!==nombre.toLowerCase());
    if(resto.length>=100)throw Error('Ya hay 100 valores guardados. Borrá alguno.');
    return this.#escribirValores([{...Object.fromEntries(campos.map(k=>[k,v[k]])),nombre},...resto]);
  })}
  borrarValor({nombre}){return this.#modificar(async()=>this.#escribirValores((await this.valores()).valores.filter(v=>v.nombre!==nombre)))}
  async #escribirValores(valores){
    await this.#escribir(join(this.carpeta,'valores.json'),JSON.stringify(valores,null,1));
    return {valores};
  }
  borrar({name,revision}){return this.#modificar(async()=>{
    const ruta=this.ruta(name);
    if(revision!==undefined&&revision!==revisionDe(await consultar(ruta)))throw Error(cambio);
    const papelera=join(this.carpeta,'papelera');
    await mkdir(papelera,{recursive:true});
    let fecha=Date.now();
    const destino=()=>join(papelera,`${nombreValido(name)} ${fecha}${fin}`);
    while(await consultar(destino()))fecha++;
    try{await rename(ruta,destino())}
    catch(e){if(e.code!=='ENOENT')throw Error('No se pudo borrar el proyecto.')}
    return this.lista();
  })}
}
