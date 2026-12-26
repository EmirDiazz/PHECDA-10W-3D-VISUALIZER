import {Doble} from './doble.mjs';

const pausa=ms=>new Promise(r=>setTimeout(r,ms));

/**
 * Phecda simulada que tarda en moverse, para practicar y para las pruebas.
 * Igual que GRBL, contesta «ok» cuando acepta la orden y no cuando el cabezal llega.
 */
export class Simulada extends Doble {
  constructor({ritmo=1}={}){super();this.ritmo=ritmo;this.cola=[];this.potencia=0;this.modo='M5'}
  avanzar(){
    if(this.state.startsWith('Hold'))return;
    const ahora=Date.now();
    while(this.cola.length&&this.cola[0].fin<=ahora){const b=this.cola.shift();this.position=b.hasta;this.actual=b.s}
    const b=this.cola[0];
    if(b){
      const t=Math.max(0,(ahora-b.inicio)/(b.fin-b.inicio));
      this.position=b.desde.map((v,i)=>v+(b.hasta[i]-v)*t);this.actual=b.s;
    }
    if(!this.state.startsWith('Alarm'))this.state=b?'Run':'Idle';
  }
  async vaciar(){while(this.avanzar(),this.cola.length&&this.state==='Run')await pausa(10)}
  async queryStatus(){
    await pausa(15);this.avanzar();
    const s=this.modo==='M3'?this.potencia:this.modo==='M4'&&this.state==='Run'?this.actual||0:0;
    return {...await super.queryStatus(),feed:this.state==='Run'?this.cola[0]?.f||0:0,spindle:s};
  }
  async queryModal(){await pausa(15);return {laser:this.modo,tokens:['G54','G21','G90','G94',this.modo]}}
  async querySettings(){await pausa(30);return super.querySettings()}
  async request(text){
    if(text==='!'){this.emit('enviada',text);this.avanzar();this.potencia=0;this.cola=[]}
    return super.request(text);
  }
  /** La placa real junta las respuestas y las manda cada medio segundo. */
  contestar(line){
    (this.tx??=[]).push(line);
    this.salida??=setTimeout(()=>{this.salida=null;for(const l of this.tx.splice(0))this.emit('line',l)},525/this.ritmo);
  }
  /** Como el adaptador real, falla si la respuesta tarda más de lo que se la espera. */
  async command(line,{timeoutMs=5000}={}){
    const antes=Date.now(),reply=await this.ejecutar(line);
    if((Date.now()-antes)*this.ritmo>timeoutMs)throw Error(`La controladora no respondió en ${timeoutMs} ms.`);
    return reply;
  }
  async ejecutar(line){
    this.sent.push(line);this.emit('enviada',line);
    if(this.state.startsWith('Hold'))throw Error('La Phecda simulada está en pausa.');
    const palabra=l=>{const m=line.match(new RegExp(l+'(-?[\\d.]+)'));return m?Number(m[1]):undefined};
    if(line.startsWith('G1 ')){
      while(this.avanzar(),this.cola.length>=63)await pausa(5);
      const ultimo=this.cola.at(-1),desde=ultimo?.hasta??[...this.position];
      const hasta=['X','Y','Z'].map((l,i)=>palabra(l)??desde[i]),f=palabra('F')||600;
      const inicio=ultimo?.fin??Date.now(),largo=Math.hypot(...hasta.map((v,i)=>v-desde[i]));
      this.cola.push({desde,hasta,inicio,fin:inicio+Math.max(1,largo/f*60000/this.ritmo),f,s:palabra('S')||0});
    }else{
      const m=line.match(/^M([345])\b/);
      if(m){await this.vaciar();this.modo='M'+m[1];this.potencia=m[1]==='5'?0:palabra('S')||0}
      if(line==='$X')this.state='Idle';
      if(line==='$H'){await this.vaciar();this.position=[0,0,0]}
      if(line==='G92 X0 Y0'){await this.vaciar();this.fijarOrigen()}
    }
    return {lines:['ok']};
  }
  /** Equivale a apagar y volver a encender la máquina. */
  reiniciar(){
    this.cola=[];this.rx=[];this.tx=[];this.memoria=null;this.state='Idle';this.modo='M5';this.potencia=0;this.position=[0,0,0];
    this.offsetX=0;this.offset=18;this.emit('disconnected');
  }
}
