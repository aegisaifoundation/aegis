let inline=false, state={}, pending=null, checking=false;
const user=boot.name.split('_')[0]||'User',person=user[0].toUpperCase()+user.slice(1);
const post=data=>window.ipc.postMessage(JSON.stringify(data));
for(const k of Object.keys(defaults)){
 const v=boot.prefs?.[k];
 if(typeof v===typeof defaults[k])s[k]=v;
}
white=boot.prefs?.white===true;
const save=()=>post({op:'save',prefs:{...s,white}});
document.addEventListener('click',e=>{
 if(/^(toggle:|theme|halo|silk|restore)/.test(e.target.closest('[data-act]')?.dataset.act))save()
});
document.addEventListener('change',e=>{if(e.target.dataset.range)save()});
const statusText=()=>checking?'Connecting to local Core…':state.version?'Connected to local Core · Active session':state.offline||'Checking local Core…';
const gb=n=>n==null?'—':(n/1073741824).toFixed(1);
const metrics=()=>[['Models','Models',state.models?.length??'—','available'],['Memory','Sessions',state.sessions?.length??'—','saved'],['Storage','Free RAM',gb(state.local?.free),'GB']];
const stubs={Marketplace:'Account approval and .aeg purchases',Automations:'Scheduled workflows'};
function panel(p){
 const pc=state.local, retry=btn('refresh',checking?'Checking…':'Refresh');
 const core=row('Agent',statusText(),state.version?'Version '+state.version:'Start the installed Core and refresh.',!state.version&&state.integrated?btn('run:start','Start Core'):retry);
 const launch=(list)=>'<div class="ops">'+list.map(([action,label])=>btn('run:'+action,label,'','soft')).join('')+'</div>';
 const list=(key,kind=p)=>state[key]?.map((n,i)=>row(kind,s.private?kind+' '+(i+1):n)).join('')||row(kind,state[key]?'No entries':'Unavailable');
 const stub=t=>row(p,t,'Stub · Not connected in this build');
 let out='';
 if(operatorSections.includes(p))out=operatorPanel(p);else switch(p){
 case 'Commands':out=consolePanel();break;
 case 'Training':out=box(core)+launch([['doctor','Check dependencies'],['training','Models'],['jobs','Training history'],['gguf','GGUF files'],['dashboard','Training dashboard']])+sessionsPanel(true);break;
 case 'Tasks':out=box(core)+launch([['discovery','Start discovery'],['tasks','Task list'],['events','Task events'],['lan','LAN status']])+group('Peer jobs',row('Tasks','Submit a task','Use aegis task run in Commands.',btn('Commands','Commands')));break;
 case 'Overview':out=box(core)+launch([['dashboard','Core dashboard'],['status','Agent status'],['check','Diagnostics']])+group('Quick access',row('Tasks','Commands','Search and run the complete Aegis CLI.',btn('Commands','Open')))+group('Operator workspace',operatorLinks(['Engines','Learning','Distributed'])+row('Library','Extension library','Skills, tools, plugins and functions',btn('Library','Open')))+group('This computer',row('Devices',s.private?'Local PC':pc?.host||'Local PC',pc?pc.threads+' logical processors · '+gb(pc.free)+' GB free RAM':'Waiting for system information')+row('Models','Models and providers','',btn('Models','View'))+row('Memory','Session history','',btn('Memory','View')));break;
 case 'Devices':out=box(row('Devices',s.private?'This computer':pc?.host||'This computer','Local')+row('Devices','LAN and pairing','Use aegis node connect in Commands.',btn('Commands','Commands')))+launch([['discovery','Start discovery'],['nodes','Nodes'],['requests','Requests'],['lan','LAN status']])+group('Known peers',state.peers?.map((n,i)=>row('Devices',s.private?'Peer '+(i+1):n,'Recorded by discovery · Connectivity unverified')).join('')||row('Devices',state.peers?'No peers reported':'Discovery unavailable','',retry));break;
 case 'Storage':out=box(row('Storage','Home drive',gb(pc?.available)+' GB available')+row('Memory','System memory',gb(pc?.free)+' GB free of '+gb(pc?.total)+' GB'));break;
 case 'Models':out=box(core)+group('Chat setup',row('Agent','Local actions work without a model','For open-ended chat, configure a provider or use aegis model use with a downloaded model in Commands.'))+launch([['models','Model list'],['gguf','GGUF files'],['resetmodel','Use provider default']])+group('Core inventory',row('Models','Selected model',s.private?'Hidden':state.selected||'Provider default',btn('Commands','Commands'))+list('models'));break;
 case 'Providers':out=box(core)+group('Providers',(state.providers||[]).map((name,i)=>row('Providers',s.private?'Provider '+(i+1):name,'',s.private?'':btn('run:provider:'+i,'Use'))).join('')+row('Providers','Active provider',s.private?'Hidden':state.active||'Unavailable'));break;
 case 'Memory':out=box(core)+launch([['create','New session'],['history','View history'],['sessions','List sessions']])+sessionsPanel();break;

 case 'Library':out=box(core)+launch([['packages','Installed packages'],['stats','System tool'],['files','Workspace tool']])+group('Installed capabilities',operatorLinks(['Skills','Tools','Plugins','Functions']));break;
 case 'Activity':out=box(events.map(t=>row('Activity',t)).join('')||row('Activity','No events yet'));break;
 case 'Privacy':out=box(row('Privacy','Shared screen','Mask names and clear the visible chat. Core history is retained.',toggle('private','Shared screen'))+stub('Remote approvals'));break;
 case 'Settings':out=box(row('Appearance','Appearance','Halo, Silk and motion',btn('Appearance','Customize'))+row('Privacy','Privacy','Screen sharing',btn('Privacy','Manage'))+row('Agent','Hide floating Agent on outside click','Ctrl + Space inside the app',toggle('hide','Auto hide'))+row('bell','Notifications','Desktop activity indicator',toggle('notify','Notifications'))+row('Home','Opening sequence','',btn('replay','Replay'))+stub('Website sign-in and updates'));break;
 default:out=box(stub(stubs[p]||p));break;
 }
 return '<div class="between"><h2>'+esc(p)+'</h2>'+round('Home','close','Close Control Center')+'</div><p>Desktop · Local workspace</p>'+out;
}
function refresh(launch=false){
 if(pending||checking)return toast('A request is in progress');
 checking=true;post({op:'status',launch});
}
function send(q){
 if(!q.trim())return;
 if(checking||pending)return toast('A request is in progress');
 if(/^aegis\s+/i.test(q)&&reference.some(([cmd])=>cmd.split(' ')[1]===q.trim().split(/\s+/)[1])){draft='';hide();return prepare(q)}
 if(!state.version){refresh();return toast('Rechecking Core · Message kept as a draft')}
 pending=[q,'Working…'];messages.push(pending);draft='';
 const feed=$('.chat');
 feed.querySelector('.welcome')?.remove();
 for(const [i,text] of pending.entries()){
  const el=document.createElement('div');
  el.className=i?'bubble':'bubble me';
  el.textContent=text;feed.append(el);
 }
 const input=$('.composer input');
 input.value='';input.focus({preventScroll:true});feed.scrollTop=feed.scrollHeight;
 post({op:'chat',text:q});
}
function receive(data){
 if(commandRunning)return commandReply(data);
 if(operatorBusy)return operatorReply(data);
 if(pending){
  pending[1]=data.answer||data.offline||'No response';
  if(messages.at(-1)===pending&&!agent.hidden){
   const feed=$('.chat'),follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<60;
   feed.lastElementChild.textContent=pending[1];
   if(follow)feed.scrollTop=feed.scrollHeight;
  }
  pending=null;
  if(data.created)refresh();
  if(!data.offline)return;
 }
 if(state.activeSession&&data.activeSession&&state.activeSession!==data.activeSession){messages=[];draft='';if(!agent.hidden)chat()}
 state=data;checking=false;
 events.unshift(statusText());events.length=Math.min(events.length,50);
 unread=s.notify;
 $('.corner.row').textContent=statusText();
 center(page,true);
 if(!agent.hidden){
  $('.disclaimer').textContent=statusText();
  const button=$('#agent .handle [data-act="run:start"]');
  if(button&&state.version){button.dataset.act='Commands';button.textContent='Commands'}
 }
}
paint();if(!boot.test)refresh(true);shell(true);
if(boot.test){
 s.motion=false;
 receive({version:'test',models:['<img>'],sessions:['Sample']});
 $('.ask').click();
 if(!inline||agent.hidden)throw Error('Home');
 action('hide');
 for(const name of Object.values(groups).flat())center(name);
 center('Models');if($('.content img'))throw Error('escape');
 action('Agent');if(inline||agent.hidden)throw Error('Floating');
 action('large');action('hide');action('silk');
 if(!body.classList.contains('silk'))throw Error('theme');
 action('halo');center('Home');action('Agent');send('hello');receive({answer:'ok'});
 if(!$('.chat').innerText.includes('ok'))throw Error('reply');
 receive({offline:'Core unavailable'});action('toggle:private');
 if(messages.length||!agent.hidden)throw Error('privacy');
 post({op:'pass'});
}
