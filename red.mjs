import {networkInterfaces} from 'node:os';
import {createSocket} from 'node:dgram';

export const nombreLocal='phecda.local';
const prefijoLaser='192.168.4.';
const virtuales=/vethernet|wsl|docker|virtualbox|vmware|hyper-v|hamachi|tailscale|zerotier|wireguard|openvpn|vpn|\btap\b|\btun\b/i;
const numero=ip=>ip.split('.').reduce((n,p)=>n*256+Number(p),0);
const privada=ip=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const ipv4=interfaces=>Object.entries(interfaces).flatMap(([name,list])=>
  (list||[]).filter(i=>i.family==='IPv4'&&!i.internal).map(i=>({name,address:i.address,netmask:i.netmask})));

/** Redes de la casa a las que está conectada la PC, sin la wifi del láser ni adaptadores virtuales. */
export function redesDeCasa(interfaces=networkInterfaces()){
  return ipv4(interfaces).filter(i=>privada(i.address)&&!i.address.startsWith(prefijoLaser)&&!virtuales.test(i.name));
}
/** Indica si la PC está en la wifi de la Phecda. No envía nada a la máquina. */
export function enlaceLaser(interfaces=networkInterfaces()){
  return ipv4(interfaces).some(i=>i.address.startsWith(prefijoLaser)&&i.address!==prefijoLaser+'1');
}
export function mismaRed(ip,red){
  if(!/^\d+(\.\d+){3}$/.test(ip))return false;
  const bloque=2**32-numero(red.netmask);
  return Math.floor(numero(ip)/bloque)===Math.floor(numero(red.address)/bloque);
}

function leerPregunta(msg){
  if(msg.length<17||msg[2]&0x80)return [];
  const total=msg.readUInt16BE(4),out=[];
  let at=12;
  for(let q=0;q<total;q++){
    const partes=[];
    while(at<msg.length&&msg[at]){
      if(msg[at]&0xc0)return out;
      partes.push(msg.toString('utf8',at+1,at+1+msg[at]));at+=msg[at]+1;
    }
    if(at+5>msg.length)return out;
    out.push({name:partes.join('.').toLowerCase(),type:msg.readUInt16BE(at+1)});at+=5;
  }
  return out;
}
/** Respuesta mDNS con la dirección de la PC, o null si la consulta es por otro nombre. */
export function respuestaMdns(msg,address,directa=false){
  if(!leerPregunta(msg).some(q=>q.name===nombreLocal&&[1,28,255].includes(q.type)))return null;
  const name=Buffer.concat([...nombreLocal.split('.').map(p=>Buffer.concat([Buffer.from([p.length]),Buffer.from(p)])),Buffer.from([0])]);
  const head=Buffer.alloc(12);
  if(directa)msg.copy(head,0,0,2);
  head.writeUInt16BE(0x8400,2);head.writeUInt16BE(1,6);
  const data=Buffer.alloc(14);
  data.writeUInt16BE(1,0);data.writeUInt16BE(directa?1:0x8001,2);data.writeUInt32BE(directa?10:120,4);data.writeUInt16BE(4,8);
  Buffer.from(address.split('.').map(Number)).copy(data,10);
  return Buffer.concat([head,name,data]);
}
/** Anuncia phecda.local en una interfaz. Si el sistema no lo permite, queda la dirección numérica. */
export function anunciar(red){
  const socket=createSocket({type:'udp4',reuseAddr:true});
  socket.on('error',()=>{try{socket.close()}catch{}});
  socket.on('message',(msg,from)=>{
    if(!mismaRed(from.address,red))return;
    const directa=from.port!==5353,out=respuestaMdns(msg,red.address,directa);
    if(out)socket.send(out,from.port,directa?from.address:'224.0.0.251',()=>{});
  });
  socket.bind(5353,()=>{
    try{socket.addMembership('224.0.0.251',red.address);socket.setMulticastInterface(red.address);socket.setMulticastTTL(255)}catch{}
  });
  return ()=>{try{socket.close()}catch{}};
}
