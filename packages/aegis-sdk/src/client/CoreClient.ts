/** Dependency-free desktop transport. Import this module directly from a browser UI. */
export type CoreEvent = {event:string; data:unknown};
export class CoreRequestError extends Error {
  constructor(public readonly status:number, message:string) { super(message); }
}
type Sessions = { activeSessionId:string|null; sessions:unknown[] };
type ChatOptions = {temperature?:number;maxTokens?:number;sessionModel?:string;signal?:AbortSignal};
export class CoreClient {
  private readonly base:string;
  private readonly token?:string;
  constructor({port=3005,token}:{port?:number;token?:string}={}) {
    if (!Number.isInteger(port) || port<1 || port>65535) throw new RangeError('Invalid Core port');
    this.base='http://127.0.0.1:'+port+'/api/v1';
    this.token=token;
  }

  private async request(route:string, body?:object, signal?:AbortSignal) {
    const headers=new Headers();
    if(this.token) headers.set('Authorization','Bearer '+this.token);
    if(body) headers.set('Content-Type','application/json');
    const response=await fetch(this.base+route,{
      headers, signal, redirect:'error', credentials:'omit',
      method:body?'POST':'GET', body:body?JSON.stringify(body):undefined
    });
    if(!response.ok) {
      const error=await response.json().catch(()=>null);
      throw new CoreRequestError(response.status,error?.error || error?.status || response.statusText);
    }
    return response;
  }
  private async json<T>(route:string,body?:object):Promise<T> {
    const r=await this.request(route,body,AbortSignal.timeout(15000));
    return r.json();
  }
  readonly runtime={
    status:()=>this.json<{status:string;version:string}>('/health'),
    describe:()=>this.json<{apiVersion:1;features:string[]}>('/info')
  };
  readonly models={list:()=>this.json<{models:string[]}>('/models')};
  readonly providers={list:()=>this.json<{active:string;list:string[];sessionModels:boolean}>('/providers')};
  readonly memory={
    getSessions:()=>this.json<Sessions>('/sessions'),
    active:()=>this.json<{activeSessionId:string|null;history?:unknown[]}>('/sessions/active'),
    checkout:(sessionId:string)=>this.json('/sessions/checkout',{sessionId})
  };
  readonly capabilities={
    list:()=>this.json<Record<'skills'|'tools'|'plugins',unknown[]>>('/capabilities'),
    activate:(type:'tool'|'skill'|'plugin',name:string)=>this.json('/capabilities/add',{type,name}),
    deactivate:(type:'tool'|'skill'|'plugin',name:string)=>this.json('/capabilities/remove',{type,name})
  };
  readonly agent={sendMessage:(message:string,options:ChatOptions={})=>this.chat(message,options)};
  private async *chat(message:string,{signal,...params}:ChatOptions):AsyncGenerator<CoreEvent> {
    const response=await this.request('/chat',{...params,message},signal);
    if(!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream'))
      throw new CoreRequestError(502,'Expected a chat stream');
    const reader=response.body.getReader();
    const decoder=new TextDecoder();
    let pending='';
    try {
      for(;;) {
        const {value,done}=await reader.read();
        pending=(pending+decoder.decode(value,{stream:!done})).replace(/\r\n/g,'\n');
        let end;
        while((end=pending.indexOf('\n\n'))>=0) {
          const lines=pending.slice(0,end).split('\n');
          pending=pending.slice(end+2);
          const event=lines.find(l=>l.startsWith('event:'))?.slice(6).trim();
          const text=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n');
          if(event && text) {
            yield {event,data:JSON.parse(text)};
            if(event==='execution_completed'||event==='runtime_error') return;
          }
        }
        if(done) throw new CoreRequestError(502,'Chat stream interrupted');
      }
    } finally {
      await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
  }
}
