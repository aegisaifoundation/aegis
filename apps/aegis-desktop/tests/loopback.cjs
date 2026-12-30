// Keep the test discovery process on this machine only.
const net=require('node:net'),udp=require('node:dgram'),os=require('node:os');
const listen=net.Server.prototype.listen,bind=udp.Socket.prototype.bind;
net.Server.prototype.listen=function(...args){if(args[1]==='0.0.0.0')args[1]='127.0.0.1';return listen.apply(this,args)};
udp.Socket.prototype.bind=function(port){return bind.call(this,port,'127.0.0.1')};
udp.Socket.prototype.send=function(){};
os.networkInterfaces=()=>({});
