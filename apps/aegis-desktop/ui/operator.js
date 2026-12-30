// The common operator catalog is shared by all local desktop users.
// Core and the local runtime remain responsible for authorizing actions.
const operatorSections=['Engines','Learning','Distributed','Skills','Tools','Plugins','Functions'];
const engineNotes={
 'aegis-knowledge-sync':'Placeholder service · Graph synchronization is not implemented.',
 'aegis-hello-world':'Example engine · Verifies engine startup and health.',
 'aegis-federated-learning':'Federated learning · Simulated model updates and aggregation.',
 'aegis-swarm-learning':'Swarm learning · Simulated peer gradient updates.',
 'distributed-intelligence':'Node discovery, peer communication and distributed work.',
 'aegis-distributed-learning':'Learning across multiple nodes.',
 'aegis-distributed-inference':'Inference across available compute nodes.',
 'aegis-knowledge-sync':'Knowledge synchronization between nodes.',
 'aegis-collective-intelligence':'Shared knowledge and experience.',
 'aegis-training-engine':'Choose Training to submit a single session or check installed models.',
 'aegis-collaboration':'Coordination between participants.',
 'aegis-unified-platform':'Runtime monitoring and platform services.'
};
const sectionIcon={Engines:'Engines',Learning:'Training',Distributed:'Devices',Tools:'Settings',Skills:'Library',Plugins:'Marketplace',Functions:'Tasks'};
let healthDetails='',commands=[],lastNotice='',operatorBusy=false,query='';
const counts=()=>Object.fromEntries(operatorSections.map(k=>[k,entries(k).length]));
function entries(section){
 const catalog=state.catalog||{};
 if(section==='Functions')return (catalog.tools||[]).flatMap(tool=>(tool.actions||[]).map(fn=>({name:tool.name+'.'+fn,active:tool.active,tool:tool.name})));
 const engines=state.engines||[];
 if(section==='Learning')return engines.filter(e=>/learning|training/.test(e.id));
 if(section==='Distributed')return engines.filter(e=>/distributed|collective|collaboration|knowledge-sync|unified-platform/.test(e.id));
 return section==='Engines'?engines:catalog[section.toLowerCase()]||[];
}
function operatorLinks(sections){
 const n=counts();
 return sections.map(key=>row(sectionIcon[key],key,n[key]+' entries',btn(key,'Open'))).join('');
}
function commandButton(kind,name,action,title){
 const i=commands.push({kind,name,action,title})-1;
 return btn('operator:'+i,title,'','soft');
}
function operatorList(section){
 commands=[];
 const items=entries(section),kind=section.toLowerCase();
 const rows=items.map((item,i)=>{
  const engine=!!item.id,fn=!!item.tool;
  const name=s.private?section+' '+(i+1):String(item.name);
  const details=engine?[item.id,engineNotes[item.id],item.deps?.length?'Requires '+item.deps.join(', '):'',item.state&&item.state!=='UNKNOWN'?'State · '+item.state:'']:
   fn?['Declared by '+item.tool,'Use the agent to request this function. Execution depends on the active tool and its permissions.']:
   [item.description,item.actions?.length?'Functions · '+item.actions.join(', '):''];
  if(!s.private&&query&&![name,...details].join(' ').toLowerCase().includes(query.toLowerCase()))return '';
  const status=engine?(typeof item.started==='boolean'?(item.started?'Running':'Stopped'):
   item.enabled===true?'Enabled · Runtime unverified':item.enabled===false?'Disabled':'Unknown'):
   (typeof item.active==='boolean'?(item.active?'Active':'Inactive'):'Activation unverified');
  let actions='';
  if(!s.private&&engine&&state.daemon&&typeof item.started==='boolean'){
   actions=commandButton('engine',item.id,'health','Health')+
    commandButton('engine',item.id,item.started?'stop':'start',item.started?'Stop':'Start')+
    commandButton('engine',item.id,'reload','Reload');
  }else if(!s.private&&!engine&&!fn&&state.version&&typeof item.active==='boolean'){
   actions=commandButton(kind,item.name,item.active?'deactivate':'activate',item.active?'Deactivate':'Activate');
  }
  if(!s.private&&fn)actions=commandButton('function',item.name,'draft','Ask agent');
  const description=s.private?'':details.filter(Boolean).map(esc).join(' · ');
  const version=item.version&&!s.private?' · v'+esc(item.version):'';
  return '<details class="record"><summary>'+icon(sectionIcon[section])+'<b>'+esc(name)+'</b><small>'+status+version+'</small></summary><div class="recordBody">'+
    (description?'<p>'+description+'</p>':'')+(actions?'<div class="ops">'+actions+'</div>':'<p>'+(s.private?'Controls hidden in shared screen mode.':'Connect to the matching local runtime for controls.')+'</p>')+'</div></details>';
 }).join('');
 return rows||row('Library',query?'No matches':checking?'Reading inventory…':'No entries found','Refresh after installing or starting Aegis.');
}
function operatorPanel(section){
 const engine=['Engines','Distributed','Learning'].includes(section);
 const desc=engine?(state.daemon?'Local runtime connected · Controls affect the shared runtime.':'Registry snapshot · Runtime unavailable or workspace mismatch.'):
  'Installed extensions and Core inventory · Expand an entry for details.';
 return box(row(sectionIcon[section],'Operator workspace',desc,btn('refresh',checking?'Checking…':'Refresh')))+
  (lastNotice?'<p role="status">'+esc(lastNotice+(s.private?'':healthDetails))+'</p>':'')+
  (s.private?'':'<input id="catalogSearch" aria-label="Search inventory" placeholder="Search '+section.toLowerCase()+'" maxlength="100">')+
  '<div class="box" id="records">'+operatorList(section)+'</div>';
}
document.addEventListener('input',e=>{
 if(e.target.id!=='catalogSearch')return;
 query=e.target.value;$('#records').innerHTML=operatorList(page);
});
function operatorAction(index){
 const op=commands[index];
 if(!op||s.private||!operatorSections.includes(page))return;
 if(checking||pending||operatorBusy)return toast('Wait for the current request');
 if(op.action==='draft'){
  if(draft)return toast('Finish your current draft first');
  draft='Help me use '+op.name+'. Explain what inputs you need before running it.';
  openAgent();return;
 }
 const submit=()=>{
  if(checking||pending||operatorBusy||s.private)return;
  operatorBusy=true;checking=true;lastNotice='Contacting local runtime…';
  toast(lastNotice);post({op:'operate',kind:op.kind,name:op.name,action:op.action});
 };
 if(op.action==='health')return submit();
 const modal=$('#operatorConfirm');
 modal.querySelector('h2').textContent=op.title+' '+op.name+'?';
 modal.querySelector('p').textContent=op.kind==='engine'?'This affects the local runtime and may interrupt active work for other users.':'This changes the capabilities available to your local Core. Only activate trusted extensions.';
 modal.onclose=()=>{if(modal.returnValue==='yes')submit()};
 modal.returnValue='';modal.showModal();
}
function operatorReply(data){
 checking=false;operatorBusy=false;
 lastNotice=data.notice||'Operation could not be verified.';
 healthDetails=data.details?.length?' · '+data.details.join(' · '):'';
 toast(lastNotice);events.unshift(lastNotice);
 if(operatorSections.includes(page))center(page,true);
 refresh();
}
