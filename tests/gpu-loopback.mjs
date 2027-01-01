// Preload only in the two child CLI processes. No real multicast or public listeners.
import {EventEmitter} from 'node:events';
import dgram from 'node:dgram';
import tls from 'node:tls';
if(!process.send)throw Error('Use from gpu-pool.mjs');
const create=tls.createServer;
tls.createServer=(...args)=>{
  const server=create(...args);
  const listen=server.listen.bind(server);
  server.listen=()=>listen(0,'127.0.0.1');
  return server;
};
dgram.createSocket=()=>{
  const socket=new EventEmitter();
  process.on('message',msg=>socket.emit('message',Buffer.from(msg),{address:'127.0.0.1'}));
  socket.bind=()=>setImmediate(()=>socket.emit('listening'));
  socket.send=(buf,port,group,cb)=>process.send(buf.toString(),cb);
  for(const method of ['close','setMulticastTTL','setMulticastLoopback','setMulticastInterface','addMembership','dropMembership'])socket[method]=()=>{};
  return socket;
};
