import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomInt} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {trayecto} from './trayecto.mjs';

export const carpetaAdaptador=join(homedir(),'.dsh','mcp','phecda-laser');
export async function adaptador(){
  const load=name=>import(pathToFileURL(join(carpetaAdaptador,name)).href);
  const [{PhecdaController},{Esp3dClient}]=await Promise.all([load('server.mjs'),load('esp3d.mjs')]);
  return {PhecdaController,Esp3dClient};
}
const names={vacio:'Mesa vacía',area:'Toda el área de la mesa',marco:'Contorno del diseño',cuerpo:'Todo el termo',barrido:'Recorrido completo, sin láser',grabado:'Grabado con láser'};
const normal=['present','clear','mount','protection','exclusive'];
const emission=['material','focus','extraction','fire'];
const ttl=120000;
/** Milisegundos de movimiento que se dejan en la cola de la máquina, y espera máxima de una respuesta. */
const cola=8000,respuesta=28000;
/** Bytes sin confirmar que se mandan a la vez. La placa informa 256 ($I); se deja lugar para las consultas. */
export const ventana=200;
/** Pocas órdenes al final: ya no conviene pausar. */
const minimoPausa=80;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const coords=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
const overrides=m=>m.raw?.match(/\|Ov:([^|>]+)/)?.[1];
function checkMotion(m){
  if(!['Idle','Run'].includes(m.state)||!coords(m.workPosition)||!coords(m.machinePosition)||m.pins?.some(p=>p!=='P'))
    throw Error('Estado, límites o coordenadas no aptos. Revisá la Phecda y sus sensores.');
  if(overrides(m)&&overrides(m)!=='100,100,100')throw Error('La máquina tiene correcciones de velocidad o potencia activas.');
}
function checkOrigin(m,ref=null){
  checkMotion(m);
  if(m.state!=='Idle'||m.spindle!==0||m.feed!==0)throw Error('La máquina debe estar en reposo y sin emisión.');
  const check=p=>p.slice(0,2).some(n=>n<0||n>400);
  if(ref){
    const rel=p=>p.map((v,i)=>v-ref.machine[i]);
    if(check(m.workPosition)||rel(m.machinePosition).slice(0,2).some(n=>n<-0.5||n>400.5))
      throw Error('El origen queda fuera del área de trabajo confirmada.');
    return;
  }
  if([m.workPosition,m.machinePosition].some(check))throw Error('El origen queda fuera del área de máquina o de trabajo.');
}
function frame(m,modal,settings,ref=null){
  checkOrigin(m,ref);
  if(modal.laser!=='M5'||!['G54','G21','G90','G94','M5'].every(code=>modal.tokens?.includes(code)))throw Error('Se requiere láser apagado (M5), G54, milímetros y avance absoluto por minuto.');
  const keys=[13,20,22,30,31,32,100,101,110,111,130,131];
  if(!keys.every(k=>Number.isFinite(settings[k]))||settings[13]!==0||settings[30]!==1000||settings[31]!==0||settings[32]!==1||
    settings[130]!==400||settings[131]!==400||Math.min(settings[100],settings[101],settings[110],settings[111])<=0)
    throw Error('La configuración GRBL no coincide con la Phecda de 400 × 400 mm en modo láser. No se cambió ningún ajuste.');
  return {work:m.workPosition,machine:m.machinePosition,pins:m.pins,settings:{...settings}};
}

/** Quita de cada movimiento lo que GRBL ya recuerda: G1, y la velocidad, la potencia o el eje que no cambian. */
export function compactador(){
  let antes=null;
  return line=>{
    if(!line.startsWith('G1 ')){antes=null;return line}
    const now=Object.fromEntries([...line.slice(3).matchAll(/([XYFS])(-?[\d.]+)/g)].map(m=>[m[1],m[2]]));
    if(!antes){antes=now;return line}
    let text='';
    for(const [k,v] of Object.entries(now))if(antes[k]!==v)text+=k+v;
    antes={...antes,...now};
    return /[XY]/.test(text)?text:line;
  };
}
class Canal extends EventEmitter {
  constructor(client){
    super();this.device=client;this.serial=Promise.resolve();
    this.vuelo=[];this.enVuelo=0;this.lote=[];this.compactar=compactador();
    client.on('line',line=>{if(line==='ok')this.confirmar()});
    client.on('disconnected',()=>{this.caida=true;this.abort?.('Se perdió el enlace con la Phecda.',true)});
    client.on('line',line=>{
      const reinicio=/^Grbl \d/.test(line);
      if(reinicio)this.caida=true;
      if(reinicio||/^(error:|ALARM:)/.test(line))this.abort?.('La controladora notificó un error o un reinicio.',reinicio);
    });
  }
  async queryStatus(){
    const m=await this.device.queryStatus();this.latest=m;
    if(this.streaming){
      this.vigilar();
      checkMotion(m);
      if(!Number.isFinite(m.spindle)||m.spindle<0||m.spindle>this.plan.power)throw Error('La potencia informada supera la prevista.');
      for(const key of ['work','machine']){
        const delta=m[key+'Position'].map((v,i)=>v-this.expected[key][i]);
        if(delta.some((v,i)=>v<(this.plan.min[i]??0)-.02||v>(this.plan.max[i]??0)+.02))throw Error('La posición informada sale del marco revisado.');
      }
    }else checkOrigin(m,this.originRef);
    // En pausa, o con órdenes sin confirmar, la máquina puede verse quieta sin haber terminado.
    return (this.anticipadas||this.vuelo.length)&&m.state==='Idle'?{...m,state:'Run'}:m;
  }
  async queryModal(){return this.modal=await this.device.queryModal()}
  async querySettings(){
    const settings=await this.device.querySettings();
    const before=frame(this.latest,this.modal,settings,this.originRef);
    if(this.guard){
      const deadline=Date.now()+25000;
      let current;
      for(let i=0;i<40&&Date.now()<deadline;i++){
        this.guard();
        current=await this.queryStatus();
        if(!same(before,frame(current,this.modal,settings,this.originRef)))throw Error('La posición cambió durante la comprobación.');
        if(overrides(current))break;
      }
      if(!current||!overrides(current))throw Error('GRBL no informó los ajustes de velocidad y potencia. Volvé a comprobar.');
    }
    if(this.expected&&!same(this.expected,before))throw Error('Cambió la posición o la configuración. Repetí la prueba.');
    this.guard?.();this.origin=before;
    return settings;
  }
  async snapshot(){await this.queryStatus();await this.queryModal();await this.querySettings();return this.origin}
  request(line){
    if(line==='!'){
      this.cancelled=true;
      return this.hold??=this.device.request('!');
    }
    this.streaming=true;
    const next=this.serial.then(async()=>{
      if(this.cancelled)throw Error('Se canceló el envío.');
      this.guard();
      if(!this.plan.power&&/M[34]|S[1-9]/.test(line))throw Error('Orden no permitida en una prueba.');
      if(/X.* S0$/.test(line)&&this.debePausar()){await this.hueco(ventana);await this.descansar();this.compactar=compactador()}
      await this.ritmo(line);
      const text=this.compactar(line);
      await this.hueco(text.length+1);
      if(!this.vuelo.length)this.ultimoOk=Date.now();
      this.vuelo.push(text.length+1);this.enVuelo+=text.length+1;this.lote.push(text);
      this.despachar();
      // El controlador cuenta órdenes aceptadas; las confirmaciones reales las sigue este canal.
      if(this.anticipadas)this.anticipadas--;else this.emit('line','ok');
    });
    this.serial=next.catch(()=>{this.cancelled=true});
    return next;
  }
  confirmar(){
    const bytes=this.vuelo.shift();
    if(bytes){this.enVuelo-=bytes;this.ultimoOk=Date.now()}
  }
  vigilar(){
    if(this.vuelo.length&&Date.now()-this.ultimoOk>respuesta)throw Error('La Phecda dejó de confirmar las órdenes.');
  }
  /** Espera a que la memoria de la placa tenga lugar. */
  async hueco(bytes){
    while(this.enVuelo+bytes>ventana){
      await pausa(6);
      if(this.cancelled)throw Error('Se canceló el envío.');
      this.guard();this.vigilar();
    }
  }
  /** Manda juntas las órdenes que se juntaron mientras viajaba la tanda anterior. */
  async despachar(){
    if(this.despachando)return;
    this.despachando=true;
    try{
      while(this.lote.length&&!this.cancelled){
        const reply=await this.device.request(this.lote.splice(0).join('\n'));
        if(/error/i.test(reply||''))throw Error('La placa no aceptó todas las órdenes.');
      }
    }catch(e){this.abort?.(e.message)}
    finally{this.despachando=false}
  }
  async esperar(ms){
    for(const fin=Date.now()+ms;Date.now()<fin;){
      await pausa(Math.min(50,fin-Date.now()));
      if(this.cancelled)throw Error('Se canceló el envío.');
      this.guard();
    }
  }
  /** GRBL contesta M5 recién cuando termina de moverse: no se le acumulan minutos de recorrido. */
  async ritmo(line){
    const resto=(this.fin||0)-Date.now()-cola;
    if(resto>0)await this.esperar(resto);
    if(!line.startsWith('G1 '))return;
    const at=l=>{const v=line.match(new RegExp(l+'(-?[\\d.]+)'));return v&&Number(v[1])};
    const from=this.punto??=[...this.expected.work],to=[at('X')??from[0],at('Y')??from[1]];
    this.fin=Math.max(Date.now(),this.fin||0)+Math.hypot(to[0]-from[0],to[1]-from[1])/at('F')*60000/(this.device.ritmo||1);
    this.punto=to;
  }
  /** Deja todo listo para enviar un trabajo nuevo. */
  empezar(plan,origin,descanso){
    Object.assign(this,{vuelo:[],enVuelo:0,lote:[],compactar:compactador(),plan,expected:origin,descanso,fin:0,punto:null,anticipadas:0,pedida:false,pausada:null,activoDesde:Date.now()});
  }
  debePausar(){
    if(this.pedida)return true;
    return !!this.descanso&&Date.now()-this.activoDesde>this.descanso.cada&&this.restantes()>minimoPausa;
  }
  /** Pausa entre dos filas: la máquina termina lo que tiene, apaga el láser y espera. */
  async descansar(){
    const sola=!this.pedida;
    this.pausada={desde:Date.now(),hasta:sola?Date.now()+this.descanso.durante:null,quieta:false};
    let aviso=Date.now();
    const seguirVivo=()=>{
      if(Date.now()-aviso<15000)return;
      // El controlador corta si pasa 30 s sin respuestas: se le adelanta una y se descuenta al reanudar.
      aviso=Date.now();this.anticipadas++;this.emit('line','ok');
    };
    if(this.plan.power)await this.device.command('M5 S0',{timeoutMs:respuesta});
    this.pausada.quieta=true;
    if(sola)this.pausada.hasta=Date.now()+this.descanso.durante;
    while(sola&&!this.pedida?Date.now()<this.pausada.hasta:this.pedida){await this.esperar(100);seguirVivo()}
    if(this.plan.power)await this.device.command('M4 S0',{timeoutMs:respuesta});
    this.pausada=null;this.activoDesde=Date.now();this.fin=0;
  }
}
/** Tiempo acumulado y posición de cada orden. Con muchos trazos cortos manda lo que tarda la placa en confirmar, no la velocidad. */
function tiempos(gcode,origin,demora){
  let [x,y]=origin.work,total=0;const compactar=compactador();
  return gcode.split('\n').map(line=>{
    const at=l=>{const v=line.match(new RegExp(l+'(-?[\\d.]+)'));return v&&Number(v[1])};
    const envio=(compactar(line).length+1)/ventana*demora/1000;
    if(line.startsWith('G1 ')){
      const a=at('X')??x,b=at('Y')??y;
      total+=Math.max(Math.hypot(a-x,b-y)/at('F')*60,envio);x=a;y=b;
    }
    return {t:total,x,y};
  });
}

export class Puesto {
  constructor(client,Controller){
    this.client=client;this.Controller=Controller;
    this.linkVersion=0;
    this.conectar();
    this.locked=false;this._blocked='';this.running=false;this.checking=false;
    this.reading=null;this.moving=false;this.last=null;
    this.laserMs=15000;this.laserActive=null;this.armed=null;
    this.demora=0;this.punto=null;this.corte=null;this.originRef=null;this.renglones=[];this.numero=0;
    client.on('enviada',text=>{for(const line of text.split('\n'))this.anotar('→',line)});client.on('line',line=>this.anotar('←',line));
    client.on('disconnected',()=>this.anotar('·','Enlace cerrado'));
  }
  /** Últimas órdenes y respuestas, para diagnosticar. Las consultas de estado se omiten. */
  anotar(sentido,line){
    if(line==='?'||line==='ok'||/^(<|PING|CURRENT_ID|ACTIVE_ID|\$\d)/.test(line))return;
    this.renglones.push({n:++this.numero,t:Date.now(),texto:`${sentido} ${String(line).slice(0,120)}`});
    if(this.renglones.length>400)this.renglones.shift();
  }
  registro(desde=0){return {lineas:this.renglones.filter(r=>r.n>desde)}}
  conectar(){
    if(this.channel)this.channel.abort=null;
    this.channel=new Canal(this.client);this.controller=new this.Controller({client:this.channel});
    this.channel.originRef=this.originRef||null;
    this.channel.abort=(reason,reinicio)=>{
      this.linkVersion++;this.armed=null;
      if(reinicio){
        this.punto=null;this.channel.originRef=this.originRef=null;
        if(!this.running)this.channel.expected=null;
      }
      if(this.running)void this.stop(reason);
      else{this.pending=null;this.receipt=null;this.controller.pending.clear()}
    };
  }
  get blocked(){return this._blocked}
  set blocked(reason){
    if(reason&&!this._blocked)this.channel.caida=false;
    this._blocked=reason;
  }
  checkLaserOff(){
    if(this.laserActive)throw Error('Hay un encendido manual de láser activo. Apagalo primero (M5).');
  }
  async exclusive(fn){
    while(this.reading)await this.reading.catch(()=>{});
    return this.ocupar(fn);
  }
  async ocupar(fn){
    if(this.locked||this.running)throw Error('Ya hay una operación en curso, quizás desde otro dispositivo. Esperá a que termine.');
    this.locked=true;
    try{return await fn()}finally{this.locked=false}
  }
  /** Datos ya conocidos: no consulta ni ocupa la máquina. */
  resumen(){
    const job=this.running?this.active:null,current=this.controller.activeJob;
    return {running:this.running,paused:!!job&&!!this.channel.pausada,moving:this.moving,blocked:!!this.blocked,laser:this.laserActive?.percent??0,name:job?.name??'',
      percent:job&&current?.id===job.id?Math.floor(100*current.acknowledged/job.summary.lineCount):0};
  }
  /** Varios dispositivos comparten la misma lectura; si hay otra operación, se devuelve la última conocida. */
  async status(){
    if(this.running)return this.progress();
    if(this.reading)return this.reading;
    if(this.locked)return {...this.last,busy:true,moving:this.moving,laserActive:this.laserActive?.percent??0,
      laserUntil:this.laserActive?.until??null,blocked:!!this.blocked,
      reason:this.blocked||(this.moving?'El cabezal se está moviendo.':'Hay otra operación en curso.')};
    this.reading=this.leer().then(data=>this.last=data).catch(e=>{
      if(e.name==='LaserConnectionError'){this.client.close();this.channel.caida=true}
      throw e;
    }).finally(()=>{this.reading=null});
    return this.reading;
  }
  leer(){
    return this.ocupar(async()=>{
      const m=await this.client.queryStatus();let modal,settings,reason=this.blocked;
      if(m.state==='Idle'){
        const antes=Date.now();
        modal=await this.client.queryModal();
        const tardo=Date.now()-antes;this.demora=this.demora?this.demora*.7+tardo*.3:tardo;
        settings=await this.client.querySettings();
        try{frame(m,modal,settings,this.originRef)}catch(e){
          reason=reason||(this.laserActive&&modal?.laser!=='M5'?'Láser manual encendido: usá «Apagar» (M5) antes de moverte o preparar trabajos.':e.message);
        }
      }else reason=reason||'La máquina no está en reposo.';
      return {state:m.state,work:m.workPosition,machine:m.machinePosition,pins:m.pins,laser:modal?.laser,spindle:m.spindle,
        feed:m.feed,homing:settings?.[22]===1,limits:settings?.[20]===1,originFixed:!!this.originRef,
        laserActive:this.laserActive?.percent??0,laserUntil:this.laserActive?.until??null,blocked:!!this.blocked,reason,
        punto:this.punto,corte:this.corte,area:areaUtil(m,this.originRef)};
    });
  }
  prepare(owner,input){return this.exclusive(async()=>{
    this.checkLaserOff();
    this.receipt=null;
    return this.review(owner,input,null,null);
  })}
  engrave(owner,options){return this.exclusive(async()=>{
    this.checkLaserOff();
    const r=this.receipt;
    if(!r||r.owner!==owner||options?.id!==r.id||Date.now()>r.until)throw Error('Primero completá el recorrido completo sin láser en esta pestaña.');
    if(!options||Object.keys(options).some(k=>!['id','feed','power','min','descanso'].includes(k)))throw Error('El diseño no puede modificarse después de la prueba.');
    const {id,descanso,...laser}=options;
    if(descanso!==undefined&&(!entero(descanso?.cada,1,60)||!entero(descanso?.durante,1,30)||Object.keys(descanso).length!==2))
      throw Error('El descanso va de 1 a 60 minutos de trabajo y de 1 a 30 minutos de pausa.');
    const review=await this.review(owner,r.input,laser,r.origin);
    this.pending.descanso=descanso&&{cada:descanso.cada*60000,durante:descanso.durante*60000};
    if(review.plan.preview!==r.plan.preview||review.summary.motionLines!==r.summary.motionLines){
      this.discard(owner);throw Error('El recorrido no coincide con la prueba. Repetí el barrido.');
    }
    return review;
  })}
  async review(owner,input,laser,expected){
    if(this.blocked)throw Error(this.blocked);
    this.checkLaserOff();
    const version=this.linkVersion;
    this.pending=null;this.controller.pending.clear();
    const channel=this.channel;channel.expected=expected;
    const m=await channel.queryStatus();
    const origin={work:m.workPosition,machine:this.originRef?m.machinePosition.map((v,i)=>v-this.originRef.machine[i]):m.machinePosition};
    const {gcode,guia,...plan}=trayecto(input,origin,laser,{supervisado:true});
    const job=await this.controller.prepare(gcode,names[plan.mode]),summary=job.summary;
    if(version!==this.linkVersion)throw Error('El enlace cambió durante la preparación. Repetí la prueba.');
    if(!same(m.workPosition,channel.origin.work)||!same(m.machinePosition,channel.origin.machine))throw Error('La posición cambió durante la preparación.');
    if(plan.feed>Math.min(channel.origin.settings[110],channel.origin.settings[111]))throw Error('La velocidad supera el máximo configurado.');
    if(!same(summary.start,summary.end)||summary.maxSWord!==plan.power||summary.maxPower!==plan.power||
       summary.emittingLines!==(laser?plan.marks:0)||summary.motionLines===0)throw Error('El programa no coincide con el recorrido previsto.');
    const phrase=(laser?'GRABAR ':'MOVER ')+randomInt(1000,10000);
    const review={id:job.id,name:job.name,phrase,summary,plan,origin:channel.origin,until:Date.now()+ttl};
    const reloj=tiempos(gcode,origin,this.client.ritmo?0:this.demora);
    review.segundos=reloj.at(-1).t/(this.client.ritmo||1);
    this.pending={...review,owner,input:structuredClone(input),guia,reloj};
    return review;
  }
  start(owner,data){return this.exclusive(async()=>{
    this.checkLaserOff();
    const job=this.pending,emit=job?.plan.mode==='grabado';
    if(this.blocked||!job||job.id!==data?.id||job.owner!==owner||Date.now()>job.until)throw Error('La revisión ya no es válida. Prepará el trabajo otra vez.');
    const checks=emit?normal.concat(emission):[...normal];
    if(job.plan.band)checks.push('band');
    if(job.plan.drop>0)checks.push('profile');
    if(!checks.every(k=>data.checks?.[k]===true)||data.phrase!==job.phrase)throw Error('Falta confirmar las condiciones físicas y la frase de este trabajo.');
    if(emit&&(!this.receipt||this.receipt.until<Date.now()))throw Error('Venció la prueba del diseño.');
    this.receipt=null;this.pending=null;this.active=job;this.checking=true;this.running=true;
    const ch=this.channel;
    ch.empezar(job.plan,job.origin,job.descanso);this.lastBeat=Date.now();job.inicio=Date.now();job.quieto=0;this.corte=null;
    ch.restantes=()=>job.summary.lineCount-(this.controller.activeJob?.acknowledged??0);
    ch.guard=()=>{
      if(ch.cancelled||!this.running||this.blocked||Date.now()-this.lastBeat>3500)throw Error('Se interrumpió la supervisión del puesto.');
      if(this.checking&&Date.now()>job.until)throw Error('Venció la revisión.');
    };
    try{
      await this.controller.start(job.id,true);
      this.checking=false;
      this.watch=setInterval(()=>this.monitor(),200);
      return this.progress();
    }catch(e){
      this.running=false;this.checking=false;this.active=null;ch.guard=null;
      throw e;
    }
  })}
  progress(owner,id){
    const job=this.active;
    if(!job)return {running:false,blocked:!!this.blocked,reason:this.blocked};
    const now=Date.now();
    if(this.running&&owner===job.owner&&id===job.id&&!this.blocked&&now-this.lastBeat<=3500)this.lastBeat=now;
    const current=this.controller.activeJob,ch=this.channel;
    return {running:this.running,id:job.id,name:job.name,blocked:!!this.blocked,reason:this.blocked,done:job.done===true,
      ...(this.running?this.avance(job,current):{}),
      pausa:this.running&&(ch.pausada||ch.pedida)?{pedida:!!ch.pedida,quieta:!!ch.pausada?.quieta,hasta:ch.pausada?.hasta??null}:null,
      progress:current?.id===job.id?{sent:current.sent,ack:current.acknowledged,total:job.summary.lineCount}:null,
      work:this.channel.latest?.workPosition,machine:this.channel.latest?.machinePosition,
      canEngrave:!!this.receipt&&this.receipt.owner===owner&&this.receipt.until>Date.now()};
  }
  /** Fila actual y tiempo que falta, corregido con lo que viene tardando de verdad. */
  avance(job,current){
    const ack=current?.id===job.id?current.acknowledged:0,i=Math.max(0,Math.min(job.guia.length-1,ack-7)),ch=this.channel;
    const total=job.reloj.at(-1).t,hecho=job.reloj[i].t,row=job.guia[i],quieto=(job.quieto||0)+(ch.pausada?Date.now()-ch.pausada.desde:0);
    const pasado=(Date.now()-job.inicio)/1000,real=pasado-quieto/1000;
    if(ch.pausada)job.enPausa=ch.pausada.desde;
    else if(job.enPausa){job.quieto=(job.quieto||0)+Math.max(0,ch.activoDesde-job.enPausa);job.enPausa=null}
    // Las órdenes aceptadas van adelantadas: la fila sale de dónde está el cabezal.
    const [x,y]=ch.latest?.workPosition||[],n=job.plan.rows;
    const fila=n&&job.plan.trazos?this.trazo(job,i,x,y):n&&Number.isFinite(x)?Math.max(job.plan.filas[0],Math.min(job.plan.filas[1],Math.floor((x-job.origin.work[0])/job.plan.max[0]*n+1e-3)+1)):0;
    const previsto=(total-hecho)/(this.client.ritmo||1);
    const falta=hecho>total*.05&&real>10?Math.max(previsto,(total-hecho)*real/hecho):previsto;
    return {pasado:Math.round(pasado),falta:Math.round(falta),
      ...(n?{trazos:job.plan.trazos,fila,filas:n,pasada:row?Math.floor((row-1)/n)+1:1,pasadas:job.plan.passes}:{})};
  }
  /** Trazo más cercano al cabezal entre las últimas órdenes aceptadas: la placa guarda hasta 63 y unas 20 más en viaje. */
  trazo(job,i,x,y){
    let best=i,score=Infinity;
    if(Number.isFinite(x))for(let j=i;j>=Math.max(1,i-95);j--){
      const a=job.reloj[j-1],b=job.reloj[j],dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/len)):0;
      const d=Math.hypot(a.x+dx*t-x,a.y+dy*t-y);
      if(d<score-.005){score=d;best=j}
    }
    const row=job.guia[best];return row?(row-1)%job.plan.rows+1:job.plan.filas[0];
  }
  pausar(){
    if(!this.running||this.checking||this.blocked)throw Error('No hay un trabajo para pausar.');
    if(this.channel.restantes()<=minimoPausa&&!this.channel.pausada)throw Error('Falta muy poco para terminar. Si necesitás frenar ya, usá Parar.');
    this.channel.pedida=true;return this.progress();
  }
  seguir(){
    if(!this.running||this.blocked)throw Error('No hay un trabajo en pausa.');
    this.channel.pedida=false;
    if(this.channel.pausada?.hasta)this.channel.pausada.hasta=0;
    return this.progress();
  }
  /** Punto para volver a ubicar el cabezal. Se pierde al apagar la máquina, igual que sus coordenadas. */
  marcar(){return this.exclusive(async()=>{
    if(this.blocked)throw Error(this.blocked);
    const version=this.linkVersion,{work}=await this.channel.snapshot();
    if(version!==this.linkVersion)throw Error('El enlace cambió. Volvé a guardar el punto.');
    this.punto=[...work];
    return {punto:this.punto};
  })}
  async monitor(){
    if(this.finishing)return;
    if(Date.now()-this.lastBeat>3500&&!this.blocked)await this.stop('Se perdió la supervisión de la pestaña.');
    const job=this.controller.activeJob;
    if(this.controller.isRunning()||this.finishing)return;
    this.finishing=true;clearInterval(this.watch);
    const ch=this.channel;ch.guard=null;ch.streaming=false;
    try{
      if(this.blocked)return;
      if(job.state!=='completed'||job.plan.lines.length!==job.acknowledged)throw Error(job.error||'GRBL no confirmó todo el trabajo.');
      await ch.snapshot();
      if(this.blocked)return;
      this.active.done=true;
      if(this.active.plan.mode==='barrido')this.receipt={...this.active,until:Date.now()+300000};
    }catch(e){await this.stop(e.message)}finally{this.running=false;this.finishing=false}
  }
  async stop(reason='Se pidió la parada.'){
    this.pending=null;this.receipt=null;
    if(!this.running&&!this.moving)return this.progress();
    this.blocked=reason+' Verificá la máquina, apagala y volvé a encenderla antes de continuar.';
    if(this.moving){
      try{await this.client.request('!')}
      catch{this.blocked='No se pudo confirmar la parada. Usá el interruptor físico ahora.'}
      return this.progress();
    }
    const job=this.active,donde=this.avance(job,this.controller.activeJob);
    if(donde.fila&&!this.checking)this.corte={trazos:job.plan.trazos,name:job.name,at:Date.now(),grabado:!!job.plan.power,fila:donde.fila,filas:donde.filas,pasada:donde.pasada,pasadas:donde.pasadas};
    this.channel.cancelled=true;
    try{
      if(this.controller.isRunning())await this.controller.stop(reason);
      else if(this.channel.streaming||this.finishing)await this.channel.request('!');
    }catch{this.blocked='No se pudo confirmar la parada. Usá el interruptor físico ahora.'}
    return this.progress();
  }
  manual(owner,data){return this.exclusive(async()=>{
    if(this.blocked)throw Error(this.blocked);
    this.checkLaserOff();
    const keys=Object.keys(data||{});
    const relative=keys.every(k=>['axis','delta','feed'].includes(k))&&['X','Y','Z'].includes(data?.axis);
    const absolute=keys.includes('feed')&&keys.includes('x')&&keys.includes('y')&&keys.every(k=>['x','y','z','feed'].includes(k));
    if((!relative&&!absolute)||!Number.isInteger(data?.feed)||data.feed<100||data.feed>10000)
      throw Error('Indicá un desplazamiento manual válido y una velocidad entera de 100 a 10 000 mm/min.');
    if(relative&&(data.delta!==0&&(typeof data.delta!=='number'||!Number.isFinite(data.delta)||Math.abs(data.delta)<.1||Math.abs(data.delta)>100)))
      throw Error('El paso manual debe ser de 0,1 a 100 mm.');
    if(absolute&&(!Number.isFinite(data.x)||!Number.isFinite(data.y)||(data.z!==undefined&&!Number.isFinite(data.z))))
      throw Error('Las coordenadas manuales deben ser números en milímetros.');
    const ch=this.channel;
    await ch.snapshot();
    const {work,machine,settings}=ch.origin;
    const zMax=Math.min(400,settings[132]);
    if(!Number.isFinite(zMax)||zMax<=0)throw Error('GRBL no informó el recorrido máximo de Z. No se movió.');
    let target;
    if(relative){
      const index=['X','Y','Z'].indexOf(data.axis);target=[...work];target[index]+=data.delta;
    }else target=[data.x,data.y,data.z===undefined?work[2]:data.z];
    const offset=machine.map((v,i)=>v-work[i]);
    const targetMachine=target.map((v,i)=>v+offset[i]);
    const ref=this.originRef;
    const within=p=>p[0]>=-1e-6&&p[0]<=400+1e-6&&p[1]>=-1e-6&&p[1]<=400+1e-6&&p[2]>=-1e-6&&p[2]<=zMax+1e-6;
    const checkMachine=ref?targetMachine.map((v,i)=>i<2?v-ref.machine[i]:v):targetMachine;
    if(!within(target)||!within(checkMachine))throw Error(`El destino sale del área de trabajo o de máquina (X e Y: 0 a 400 mm; Z: 0 a ${zMax} mm). No se movió.`);
    if(absolute&&same(target,work))return {unchanged:true,message:'El cabezal ya está en ese punto.',work,machine,laser:ch.modal.laser,spindle:ch.latest.spindle};
    if(Math.hypot(target[0]-work[0],target[1]-work[1],target[2]-work[2])<.01)throw Error('El desplazamiento es menor que 0,01 mm. No se movió.');
    this.pending=null;this.receipt=null;this.controller.pending.clear();
    const round=n=>(Math.round(n*1000)/1000).toFixed(3);
    const word=`G1 X${round(target[0])} Y${round(target[1])}${Math.abs(target[2]-work[2])>.0005||data.axis==='Z'||data.z!==undefined?` Z${round(target[2])}`:''} F${data.feed}`;
    const largo=Math.hypot(...target.map((v,i)=>v-work[i]));
    const rapidez=Math.min(data.feed,...[110,111,112].map(k=>settings[k]).filter(n=>n>0));
    let after,modal;
    this.moving=true;
    try{
      for(const line of ['G21','G90','G54','M5 S0',word]){
        if(this.blocked)throw Error(this.blocked);
        await this.client.command(line,{timeoutMs:15000});
      }
      after=await this.esperarLlegada(target,targetMachine,largo/rapidez*60000);
      modal=await this.client.queryModal();
      if(modal.laser!=='M5')throw Error('No se confirmó el láser apagado al terminar el movimiento.');
    }catch(e){
      if(!this.blocked){
        this.blocked=e.message+' Revisá la máquina, apagala y volvé a encenderla antes de continuar.';
        await this.client.request('!').catch(()=>{});
      }
      throw Error(this.blocked);
    }finally{this.moving=false}
    ch.latest=after;
    return {message:`Movimiento manual terminado sin láser en X ${fmtNumber(after.workPosition[0])} · Y ${fmtNumber(after.workPosition[1])} · Z ${fmtNumber(after.workPosition[2])} mm. Es la nueva posición de inicio del recorrido.`,
      work:after.workPosition,machine:after.machinePosition,laser:modal.laser,spindle:after.spindle};
  })}
  /** GRBL contesta «ok» al aceptar la orden: hay que esperar a que el cabezal llegue. */
  async esperarLlegada(target,targetMachine,duracion){
    const limite=Date.now()+duracion*1.5+8000;
    let quieto=0;
    for(;;){
      if(this.blocked)throw Error(this.blocked);
      const m=await this.client.queryStatus();
      if(this.blocked)throw Error(this.blocked);
      if(m.spindle!==0)throw Error('GRBL informó potencia durante un movimiento sin láser.');
      if(!coords(m.workPosition)||!coords(m.machinePosition)||!['Idle','Run'].includes(m.state))
        throw Error(`El movimiento se interrumpió (${m.state}).`);
      if(m.state==='Idle'){
        if(target.every((v,i)=>Math.abs(m.workPosition[i]-v)<=.05&&Math.abs(m.machinePosition[i]-targetMachine[i])<=.05))return m;
        quieto||=Date.now();
        if(Date.now()-quieto>1200)throw Error('No se confirmó el destino con el láser apagado.');
      }else quieto=0;
      if(Date.now()>limite)throw Error('El movimiento tardó más de lo previsto.');
      await pausa(120);
    }
  }
  prepareLaser(owner,data){return this.exclusive(async()=>{
    if(this.blocked)throw Error(this.blocked);
    this.checkLaserOff();
    const percent=data?.percent;
    if(![5,25,50,100].includes(percent))throw Error('Elegí una potencia manual de 5, 25, 50 o 100 %.');
    const version=this.linkVersion;
    await this.channel.snapshot();
    if(version!==this.linkVersion)throw Error('El enlace cambió. Volvé a revisar la máquina.');
    const phrase='ENCENDER '+randomInt(1000,10000);
    this.armed={kind:'laser',owner,percent,power:percent*10,phrase,until:Date.now()+60000};
    return {percent,power:percent*10,phrase,until:this.armed.until};
  })}
  laser(owner,data){
    if(data?.percent===0)return this.laserOff('Apagado solicitado.');
    return this.exclusive(async()=>{
      if(this.blocked)throw Error(this.blocked);
      const a=this.armed,percent=data?.percent;
      if(!a||a.kind!=='laser'||a.owner!==owner||a.percent!==percent||data?.phrase!==a.phrase||Date.now()>a.until)
        throw Error('La confirmación para encender el láser ya no es válida. Elegí la potencia otra vez.');
      this.armed=null;
      const ch=this.channel,version=this.linkVersion;await ch.snapshot();
      if(version!==this.linkVersion)throw Error('El enlace cambió. Volvé a revisar la máquina.');
      this.pending=null;this.receipt=null;this.controller.pending.clear();
      await this.client.command('M5 S0',{timeoutMs:5000});
      if(version!==this.linkVersion)throw Error('El enlace cambió. Volvé a revisar la máquina.');
      await this.client.command(`M3 S${a.power}`,{timeoutMs:5000});
      try{
        let m=await this.client.queryStatus();
        const deadline=Date.now()+2500;
        while(m.spindle!==a.power&&Date.now()<deadline){await pausa(100);m=await this.client.queryStatus()}
        if(m.spindle!==a.power)throw Error('GRBL no confirmó la potencia solicitada.');
        this.laserActive={percent:a.percent,until:Date.now()+this.laserMs};
        clearTimeout(this.laserTimer);
        this.laserTimer=setTimeout(()=>{this.laserOff('Se agotó el tiempo máximo de encendido manual.').catch(()=>{})},this.laserMs);
        return {message:`Láser encendido al ${a.percent} % (S${a.power}). Se apaga automáticamente a los ${this.laserMs/1000} s. Podés apagarlo ahora con «Apagar».`,percent:a.percent,power:a.power,autoOffAt:this.laserActive.until};
      }catch(e){
        await this.client.command('M5 S0',{timeoutMs:5000}).catch(()=>{});
        this.blocked=e.message+' Se intentó apagar el láser. Verificá la máquina físicamente.';
        throw Error(this.blocked);
      }
    });
  }
  async laserOff(reason='Apagado manual.'){
    if(this.running)throw Error('Hay un trabajo en curso. Usá «Parar trabajo».');
    // Apagar no se rechaza por estar ocupado: espera el turno, que dura lo que una lectura.
    const limite=Date.now()+10000;
    while(this.locked&&Date.now()<limite)await pausa(15);
    this.locked=true;
    clearTimeout(this.laserTimer);this.laserTimer=null;
    try{
      let error;
      for(let intento=0;intento<3;intento++)try{
        await this.client.command('M5 S0',{timeoutMs:5000});
        const m=await this.client.queryStatus(),modal=await this.client.queryModal();
        if(!Number.isFinite(m.spindle)||m.spindle!==0||modal.laser!=='M5')throw Error('GRBL no confirmó el apagado (M5).');
        this.laserActive=null;
        this.channel.latest=m;
        return {message:`Láser apagado. ${reason}`.trim(),spindle:m.spindle,laser:modal.laser};
      }catch(e){error=e}
      await this.client.request('!').catch(()=>{});
      this.laserActive=null;
      this.blocked='No se confirmó que el láser esté apagado. Usá el interruptor físico ahora. '+error.message;
      throw Error(this.blocked);
    }finally{this.locked=false}
  }
  /** Fija la posición física actual como origen de trabajo (X0, Y0) cuando la máquina no tiene fines de carrera. */
  setOrigin(){return this.exclusive(async()=>{
    if(this.blocked)throw Error(this.blocked);
    this.checkLaserOff();
    const version=this.linkVersion;
    const m=await this.client.queryStatus();
    if(m.state!=='Idle'||m.spindle!==0||m.feed!==0||!coords(m.workPosition)||!coords(m.machinePosition))
      throw Error('La máquina debe estar en reposo y con el láser apagado para fijar el origen.');
    const modal=await this.client.queryModal();
    if(modal.laser!=='M5')throw Error('El láser debe estar apagado (M5) para fijar el origen.');
    const settings=await this.client.querySettings();
    if(settings?.[22]===1)throw Error('Esta máquina tiene fines de carrera ($22=1): usá «Retorno a origen ($H)».');
    if(version!==this.linkVersion)throw Error('El enlace cambió. Volvé a revisar el origen.');
    this.pending=null;this.receipt=null;this.controller.pending.clear();this.punto=null;this.armed=null;
    this.channel.expected=null;this.channel.originRef=this.originRef=null;
    await this.client.command('G92 X0 Y0',{timeoutMs:10000});
    const after=await this.client.queryStatus();
    if(version!==this.linkVersion)throw Error('El enlace cambió. Volvé a revisar el origen.');
    checkMotion(after);
    if(after.state!=='Idle'||after.spindle!==0||after.feed!==0||!same(after.machinePosition,m.machinePosition)||!same(after.workPosition,[0,0,m.workPosition[2]]))
      throw Error('GRBL no confirmó el cero de trabajo X e Y con el cabezal quieto. Revisá las coordenadas.');
    this.originRef={work:after.workPosition,machine:after.machinePosition};
    this.channel.originRef=this.originRef;
    this.channel.latest=after;
    return {message:`Origen fijado aquí: X 0 · Y 0 (referencia de máquina ${after.machinePosition.map(fmtNumber).join(', ')}).`,work:after.workPosition,machine:after.machinePosition};
  })}
  readSettings(){return this.exclusive(async()=>{
    const ch=this.channel;await ch.snapshot();const v=ch.origin.settings;
    const keys=[20,22,30,32,100,101,102,110,111,112,130,131,132];
    return {homing:v[22]===1,limits:v[20]===1,zMax:Math.min(400,v[132]),settings:Object.fromEntries(keys.map(k=>[k,v[k]]))};
  })}
  home(owner){return this.exclusive(async()=>{
    if(this.blocked)throw Error(this.blocked);
    this.checkLaserOff();
    const ch=this.channel;await ch.snapshot();
    if(ch.origin.settings[22]!==1)throw Error('El retorno a origen por fines de carrera no está habilitado ($22=0). No se cambió la configuración.');
    await this.client.command('$H',{timeoutMs:30000});
    let m;
    for(let i=0;i<40;i++){m=await this.client.queryStatus();if(m.state==='Idle')break;await new Promise(r=>setTimeout(r,150))}
    if(m?.state!=='Idle')throw Error('No se confirmó el reposo después de $H.');
    ch.latest=m;
    return {message:'Retorno a origen terminado.',work:m.workPosition,machine:m.machinePosition};
  })}
  unlock(owner){return this.exclusive(async()=>{
    const before=await this.client.queryStatus();
    if(!String(before.state).startsWith('Alarm'))throw Error('La máquina no está en alarma. Verificá la causa y el estado antes de continuar.');
    await this.client.command('$X',{timeoutMs:5000});
    const after=await this.client.queryStatus();
    if(after.state!=='Idle')throw Error(`GRBL respondió en estado ${after.state}. Verificá la máquina.`);
    this.channel.latest=after;
    return {message:'Alarma desbloqueada ($X). Revisá la causa, el origen y la posición antes de mover.',state:after.state};
  })}
  /** Vuelve a habilitar el puesto solo si la Phecda se reinició después del bloqueo y está en reposo. */
  reactivar(data){return this.exclusive(async()=>{
    if(!this.blocked)return {message:'El puesto ya está habilitado.'};
    if(data?.restarted!==true||data?.checked!==true)throw Error('Confirmá que reiniciaste la Phecda y que revisaste la pieza y el cabezal.');
    const reinicio='Todavía no se detectó el reinicio de la Phecda. Apagala con su interruptor, esperá unos segundos, encendela y probá otra vez.';
    let m;
    try{m=await this.client.queryStatus()}
    catch(e){this.client.close();this.channel.caida=true;throw Error('La Phecda todavía no responde. Esperá a que la PC se reconecte a su wifi y probá otra vez.')}
    if(!this.channel.caida)throw Error(reinicio);
    frame(m,await this.client.queryModal(),await this.client.querySettings());
    this.conectar();this.punto=null;this.active=null;this.pending=null;this.receipt=null;this.armed=null;this._blocked='';
    return {message:'Puesto habilitado. Volvé a ubicar el inicio antes de mover o grabar.'};
  })}
  discard(owner){
    if(this.pending?.owner===owner){this.controller.pending.delete(this.pending.id);this.pending=null}
    if(this.receipt?.owner===owner)this.receipt=null;
    return {};
  }
}
const entero=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
/** Rango de X e Y de trabajo que respeta a la vez el área de máquina y la de trabajo. */
function areaUtil(m,ref=null){
  if(!coords(m.workPosition)||!coords(m.machinePosition))return null;
  const mach=ref?m.machinePosition.map((v,i)=>v-ref.machine[i]):m.machinePosition;
  const d=[0,1].map(i=>m.workPosition[i]-mach[i]);
  return {min:d.map(v=>Math.max(0,v)),max:d.map(v=>Math.min(400,400+v))};
}
const fmtNumber=n=>new Intl.NumberFormat('es-AR',{maximumFractionDigits:2}).format(n);
