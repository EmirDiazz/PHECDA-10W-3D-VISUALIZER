import {EventEmitter} from 'node:events';

export class Doble extends EventEmitter {
  constructor(){
    super();this.sent=[];this.state='Idle';this.position=[0,0,0];this.offsetX=0;this.offset=18;this.spindle=0;
    this.settings={13:0,20:0,22:0,30:1000,31:0,32:1,100:80,101:80,102:100,110:25000,111:18000,112:6000,130:400,131:400,132:50};
    this.modal={tokens:['G54','G21','G90','G94','M5'],laser:'M5'};
  }
  fijarOrigen(){this.offsetX+=this.position[0];this.offset+=this.position[1];this.position=[0,0,this.position[2]]}
  async queryStatus(){return {state:this.state,workPosition:[...this.position],machinePosition:[this.position[0]+this.offsetX,this.position[1]+this.offset,this.position[2]],pins:['P'],feed:0,spindle:this.spindle,raw:`<${this.state}|Ov:100,100,100>`}}
  async queryModal(){return {...this.modal,laser:this.spindle>0?'M3':this.modal.laser,tokens:this.spindle>0?this.modal.tokens.filter(t=>t!=='M5').concat('M3'):this.modal.tokens}}
  async querySettings(){return {...this.settings}}
  /** Como la placa: recibe tandas, las procesa en orden y contesta un «ok» por línea. */
  async request(text){
    if(text==='!'){this.sent.push(text);this.state='Hold:0';this.rx=[];return ''}
    const lines=text.split('\n');
    this.rx??=[];this.maxRx=Math.max(this.maxRx||0,[...this.rx,...lines].reduce((n,l)=>n+l.length+1,0));
    if(this.maxRx>256)return 'Error';
    this.rx.push(...lines);void this.procesar();
    return '';
  }
  async procesar(){
    if(this.procesando)return;
    this.procesando=true;
    while(this.rx.length&&!this.state.startsWith('Hold')){
      const line=this.expandir(this.rx[0]);
      try{await this.command(line,{timeoutMs:Infinity});this.contestar('ok')}
      catch(e){this.emit('line','error:'+e.message);break}
      finally{this.rx.shift()}
    }
    this.procesando=false;
  }
  contestar(line){this.emit('line',line)}
  /** Completa lo que GRBL recuerda de la orden anterior, para poder comparar con el programa. */
  expandir(line){
    if(/^[GM]/.test(line)&&!line.startsWith('G1 ')){this.memoria=null;return line}
    const now=Object.fromEntries([...line.replace(/^G1/,'').matchAll(/([XYFS])(-?[\d.]+)/g)].map(m=>[m[1],m[2]]));
    if(!line.startsWith('G1 ')&&!this.memoria)throw Error('Movimiento sin G1 previo.');
    const all=this.memoria={...this.memoria,...now};
    return `G1 ${now.X?`X${now.X} `:''}Y${all.Y} F${all.F} S${all.S}`;
  }
  async command(line){
    this.sent.push(line);if(this.pause)await this.pause;
    if(line.startsWith('G1 ')){
      const x=line.match(/X([\d.]+)/),y=line.match(/Y([\d.]+)/),z=line.match(/Z([\d.]+)/);
      this.position=[x?+x[1]:this.position[0],y?+y[1]:this.position[1],z?+z[1]:this.position[2]];
    }
    if(/^M3 S\d+/.test(line))this.spindle=+line.match(/S(\d+)/)[1];
    if(/^M5/.test(line))this.spindle=0;
    if(line==='$X'&&this.state.startsWith('Alarm'))this.state='Idle';
    if(line==='$H')this.position=[0,0,0];
    if(line==='G92 X0 Y0')this.fijarOrigen();
    return {lines:['ok']};
  }
  close(){}
}
