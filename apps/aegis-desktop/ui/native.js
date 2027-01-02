let productPending=null,productAccount=null,packageReview=null,projectEdit='',projectEditPending='',projectEditProject='';
const productPages=['Diagnostics','Updates','Account','Marketplace'];
const productRead={Diagnostics:'diagnose',Updates:'updateStatus',Account:'accountStatus',Marketplace:'packageList'};
function pageAccess(p){
 if(!productAccount?.managed)return true;
 const caps=productAccount.capabilities||[];
 const cap={Automations:'memory',Memory:'memory',Devices:'devices',Engines:'devices',Skills:'packages',
  Tools:'packages',Plugins:'packages',Functions:'packages',Training:'packages',Learning:'packages',Distributed:'devices',Marketplace:'packages'};
 return !cap[p]||caps.includes(cap[p]);
}
function requestProduct(action,extra={}){
 if(s.private||boot.test||lanBusy)return;
 productPending={action,page,target:$('#productResult')?'#productResult':'#projectResult'};
 const target=$(productPending.target);if(target)target.textContent='Working…';
 netSend('product',{request:{action,...extra}});
}
function productPanel(p){
 if(s.private)return box(row('Privacy','Hidden in shared screen mode'));
 const grid='<div style="display:grid;gap:12px;padding:16px">';
 const button=(a,t)=>netButton('prod-'+a,t);
 let controls='';
 if(p==='Diagnostics')controls='<p>Checks this workspace, discovery, pairing, Core and local models. Settings are unchanged.</p>'+
  button('diagnose','Check connection')+button('models','Check model compatibility')+btn('Devices','Open devices');
 if(p==='Updates')controls='<p>Stop active work and close Desktop before installing an update. The installer keeps local data and restores files if installation fails.</p>'+
  '<select id="releaseChannel" aria-label="Update channel"><option value="test">Test builds</option><option value="main">Main releases</option></select>'+
  '<div class="ops">'+button('channel','Save channel')+button('updateStatus','Installed build and history')+button('updateCheck','Check for updates')+'</div>'+
  '<div class="ops">'+netButton('prod-updateInstall','Install update')+netButton('prod-updateRollback','Restore cached version')+'</div>';
 if(p==='Account')controls='<p id="accountSummary">Check your account to see device ownership and available controls.</p>'+
  '<input id="websiteEmail" type="email" autocomplete="username" aria-label="Website email" placeholder="Approved website email">'+
  '<input id="websitePassword" type="password" autocomplete="current-password" aria-label="Website password" placeholder="Website password">'+
  '<div class="ops">'+button('websiteLogin','Sign in')+button('websiteRefresh','Refresh approval')+button('websiteLogout','Sign out')+'</div>'+
  button('accountStatus','Check account')+button('device','Device ID')+
  '<input id="ownerName" aria-label="Administrator name" placeholder="Administrator name">'+button('accountInit','Create local administrator')+
  '<div class="ops">'+button('accountIssuer','Export public approval key')+button('accountTrust','Provision administrator key')+button('accountImport','Import account approval')+'</div>'+
  '<details><summary>Approve another device</summary><div style="display:grid;gap:10px;padding-top:12px">'+
  '<input id="accountSubject" aria-label="Account name" placeholder="Account name">'+
  '<input id="accountDevice" aria-label="Device ID" placeholder="Device ID from the other computer">'+
  '<select id="accountRole" aria-label="Account role"><option>client</option><option>organizer</option><option>operator</option></select>'+
  '<label>Valid for days <input id="accountDays" type="number" min="1" max="365" value="30"></label>'+
  button('accountIssue','Save approval file')+'</div></details>'+
  '<p>Use the email and password approved on the Aegis website. Legacy users should sign in on the website once before using Desktop. Device approval files also work offline.</p>';
 if(p==='Marketplace')controls='<p>Install local .aeg files from a publisher you trust. Review signatures, permissions and dependencies before installing.</p>'+
  '<div class="ops">'+button('packageList','Installed packages')+button('packagePreview','Choose and review .aeg')+button('packageInstall','Install reviewed package')+'</div><div id="packageRows"></div>';
 return group(p,grid+controls+'<div id="productResult" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:400px;overflow:auto"></div></div>');
}
function projectCare(){
 const b=(a,t)=>netButton('prod-'+a,t);
 return group('Backup and retention','<div style="display:grid;gap:10px;padding:16px">'+
  '<input type="password" id="backupPassword" autocomplete="new-password" aria-label="Backup password" placeholder="Backup password · at least 12 characters">'+
  '<div class="ops">'+b('backup','Encrypted backup')+b('restore','Restore into empty project')+b('export','Export plain notes')+'</div>'+
  '<label>Keep notes for days <input type="number" id="retentionDays" min="1" max="36500" value="90"></label>'+
  '<div class="ops">'+b('retentionPreview','Preview old notes')+b('retentionApply','Remove old notes')+'</div></div>')+
  group('Background workflows','<div style="display:grid;gap:10px;padding:16px"><p>Registered projects are checked every 15 seconds. Login startup runs them when you sign into Windows.</p>'+
  '<div class="ops">'+b('serviceStatus','Background status')+b('serviceEnable','Register project')+b('serviceDisable','Unregister project')+b('serviceStart','Start background runner')+
  b('serviceStop','Stop and unregister all')+b('startupOn','Enable login startup')+b('startupOff','Disable login startup')+'</div></div>');
}
function productReply(data){
 const pending=productPending;productPending=null;
 if(!pending||s.private)return;
 const result=data.result;
 if(result?.capabilities){productAccount=result;paintAccount()}
 if(result?.account){productAccount=result.account;paintAccount()}
 const target=$(pending.target);
 if(target&&pending.page===page){
  target.textContent=data.error||(typeof result==='string'?result:JSON.stringify(result,null,2));
  if(result?.checks)target.textContent=result.checks.map(c=>c.name+' · '+c.status+'\n'+c.detail+(c.fix?'\n'+c.fix:'')).join('\n\n');
  if(pending.action==='packagePreview'&&result?.digest)packageReview=result;
  if(pending.action==='packageList'&&Array.isArray(result)&&$('#packageRows')){
   $('#packageRows').innerHTML=result.map(pkg=>row('Library',pkg.name,pkg.version+' · '+pkg.type+' · '+pkg.signatureStatus,
    '<div class="ops">'+netButton('prod-packageVerify','Verify',pkg.id)+netButton('prod-packageRollback','Restore previous',pkg.id)+netButton('prod-packageRemove','Remove',pkg.id)+'</div>')).join('')||row('Library','No installed packages');
  }
  if(['backup','restore','export'].includes(pending.action)&&$('#backupPassword'))$('#backupPassword').value='';
  if(pending.action==='websiteLogin'&&$('#websitePassword'))$('#websitePassword').value='';
 }
}
function paintAccount(){
 if(!productAccount)return;
 if($('#accountSummary'))$('#accountSummary').textContent=productAccount.subject+' · '+productAccount.role+
  (productAccount.expires?' · valid until '+new Date(productAccount.expires).toLocaleString():'');
 for(const b of document.querySelectorAll('aside [data-act]')){
  const p=b.dataset.act;if(groups&&Object.values(groups).flat().includes(p))b.disabled=!pageAccess(p);
 }
 if(productAccount?.managed)for(const b of document.querySelectorAll('[data-net]')){
  const a=b.dataset.net,c=productAccount.capabilities||[];
  if((/^pr-(create|run|pause|resume|delete|tick|miss)/.test(a)||/^prod-(service|startup)/.test(a))&&!c.includes('workflows'))b.disabled=true;
  if(/^prod-package/.test(a)&&!c.includes('packages'))b.disabled=true;
  if(/^prod-(accountInit|accountTrust|accountIssuer|accountIssue)/.test(a)&&!c.includes('administration'))b.disabled=true;
 }
}
function productClick(action,id){
 if(lanBusy||s.private)return;
 let extra={},confirm='';
 if(action==='updateInstall'||action==='updateRollback')return prepare('aegis update'+(action==='updateRollback'?' --rollback':''));
 if(action==='channel'||action==='updateCheck')extra.channel=$('#releaseChannel').value;
 if(action==='accountInit'){extra.name=$('#ownerName').value;confirm='Create a local administrator for this workspace?'}
 if(action==='websiteLogin')extra={email:$('#websiteEmail').value,password:$('#websitePassword').value};
 if(action==='accountTrust')confirm='Provision this workspace with the selected administrator public key?';
 if(action==='accountIssue'){
  extra={subject:$('#accountSubject').value,device:$('#accountDevice').value,role:$('#accountRole').value,days:Number($('#accountDays').value)};
  confirm='Approve '+extra.subject+' as '+extra.role+' on device '+extra.device+'?';
 }
 if(action==='packageInstall'){
  if(!packageReview)return toast('Choose and review a package first');
  extra.digest=packageReview.digest;
  confirm='Install '+packageReview.name+' '+packageReview.version+' with permissions '+packageReview.permissions.join(', ')+'?';
 }
 if(id){extra.id=id;if(['packageRemove','packageRollback'].includes(action))confirm=action+' '+id+'?'}
 if(['backup','restore','export','serviceEnable','serviceDisable','retentionPreview','retentionApply'].includes(action)){
  extra.project=$('#projectName').value.trim();
  if(['backup','restore'].includes(action))extra.password=$('#backupPassword').value;
  if(action==='restore')confirm='Restore notes into this empty project? Imported workflows will be paused.';
  if(action==='export')confirm='Export unencrypted copies of this project’s notes?';
  if(action.startsWith('retention')){
   extra.days=Number($('#retentionDays').value);extra.apply=action==='retentionApply';
   if(extra.apply)confirm='Remove notes older than '+extra.days+' days and clear derived reports?';
   action='retention';
  }
  if(action==='serviceDisable'){action='serviceEnable';extra.enabled=false}
  else if(action==='serviceEnable')extra.enabled=true;
 }
 if(action==='startupOn'||action==='startupOff'){
  extra.enabled=action==='startupOn';action='serviceStartup';confirm=extra.enabled?'Run registered local workflows when Windows starts?':'Disable workflow startup at login?';
 }
 if(action==='serviceStop')confirm='Stop the background runner and unregister all projects?';
 const execute=()=>{
  if(action==='retention')return projectClick('retention','',extra);
  requestProduct(action,extra);
 };
 if(!confirm)return execute();
 const dialog=$('#operatorConfirm');
 dialog.querySelector('h2').textContent='Review action';
 dialog.querySelector('p').textContent=confirm;
 dialog.returnValue='';dialog.onclose=()=>{if(dialog.returnValue==='yes'&&!s.private)execute()};
 dialog.showModal();
}
let inline=false, state={}, pending=null, checking=false;
const user=boot.name.split('_')[0]||'User',person=user[0].toUpperCase()+user.slice(1);
let watchFailures=0,watchStatus='Checks the agent, memory and API every 30 seconds while Desktop is open.';
function watchTick(){
 if(!s.recovery||s.private||watchFailures>=4||!state.integrated||lanBusy||pending||checking||operatorBusy||commandRunning)return;
 netSend('watch',{recover:watchFailures>0});
}
if(!boot.test)setInterval(watchTick,30000);
function post(data){
 if(s.recovery&&((data.op==='cli'&&['stop','shutdown','safe-mode','pause','update'].some(v=>data.args.includes(v)))||
 (data.op==='operate'&&['stop','disable','pause'].includes(data.action)))){
  s.recovery=false;save();toast('Automatic recovery turned off for manual maintenance');
 }
 window.ipc.postMessage(JSON.stringify(data));
}
defaults.recovery=false;s.recovery=false;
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
const stubs={Marketplace:'Account approval and .aeg purchases'};
let lanState=null,lanBusy=false,lanError='',lanNotice='',localFiles=null,autoStart=false,lanPending='',splitCheck='';
const netButton=(action,label,id='')=>'<button class="soft" data-net="'+action+'" data-key="'+esc(id)+'">'+esc(label)+'</button>';
function netSend(action,params={}){
 if(s.private||boot.test)return;
 if(lanBusy){
  if(['inspect','models'].includes(action))lanPending=action;
  else toast('Network request in progress');
  return;
 }
 lanBusy=true;
 post({op:'network',action,...params});
}
let projectBusy=false;
function projectPanel(){
 if(s.private||!s.memory)return box(row('Memory','Projects paused','Enable memory and leave private mode to use saved projects.'));
 const grid='<div style="display:grid;gap:12px;padding:16px">';
 return group('Project memory',grid+
 '<input id="projectName" aria-label="Project name" maxlength="48" value="personal">'+
 '<div class="ops">'+netButton('pr-list','Open project')+netButton('pr-plan','Preview plan')+netButton('pr-graph','Shared topics')+netButton('pr-index','Rebuild search index')+'</div>'+
 '<input id="noteTitle" aria-label="Note title" maxlength="128" placeholder="Note title">'+
 '<textarea id="noteText" rows="3" aria-label="Note or question" placeholder="Write a note or ask about this project"></textarea>'+
 '<div class="ops">'+netButton('pr-add','Save note')+netButton('pr-pick','Import file')+netButton('pr-search','Find sources')+netButton('pr-ask','Ask locally')+'</div>'+
 '<div id="projectResult" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:280px;overflow:auto"></div></div><div id="projectNotes"></div>')+
 group('Analysis',grid+'<p>Leave blank for local analysis. For shared word counts, open the project first and review its entries.</p>'+
 '<input id="projectPeers" aria-label="Approved devices" placeholder="Optional · full LAN IDs, separated by commas">'+
 '<label><input type="checkbox" id="projectDrafts"> Request model summaries from selected peers instead of counts</label>'+
 '<div class="ops">'+netButton('pr-analyze','Analyze project')+'</div></div>')+
 group('Workflows',grid+
 '<input id="flowName" aria-label="Workflow name" placeholder="Workflow name">'+
 '<select id="flowTemplate" aria-label="Template"><option value="brief">Brief · count and summarize</option><option value="review">Review · count, compare and summarize</option><option value="lookup">Lookup · search and summarize</option></select>'+
 '<input id="flowQuery" aria-label="Lookup terms" placeholder="Search terms for Lookup">'+
 '<select id="flowTrigger" aria-label="Schedule"><option value="manual">Manual</option><option value="change">After a project change</option><option value="interval">At intervals</option></select>'+
 '<label>Interval in minutes <input type="number" id="flowMinutes" min="1" value="60"></label>'+
 '<label>Minimum entries <input type="number" id="flowMinimum" min="1" value="1"></label>'+
 '<label><input type="checkbox" id="flowAuto"> Allow automatic local runs without approval</label>'+
 '<div class="ops">'+netButton('pr-create','Create workflow')+netButton('pr-tick','Check schedule')+'</div>'+
 '<p>Check manually or use Background workflows below to run registered projects.</p></div><div id="projectFlows"></div>')+
 group('Recent reports','<div id="projectHistory"></div>')+projectCare();
}
function renderProject(data){
 const result=$('#projectResult');
 if(data.error||!data.list){projectEditPending='';result.textContent=data.error||'Project unavailable';return}
 if(data.project!==$('#projectName').value.trim()){result.textContent='Project changed. Open it again.';return}
 const {revision,entries,flows,history}=data.list;
 result.dataset.project=data.project;result.dataset.revision=revision;
 result.textContent=(data.result?.output??(typeof data.result==='string'?data.result:JSON.stringify(data.result,null,2)));
 result.scrollTop=0;
 if(projectEditPending&&typeof data.result==='string'){
  projectEdit=projectEditPending;projectEditPending='';projectEditProject=data.project;
  $('#noteTitle').value=entries.find(e=>e.id===projectEdit)?.title||'Note';
  $('#noteText').value=data.result;toast('Editing this saved note. Save note replaces its contents.');
 }else if(data.result?.id){projectEdit=projectEditProject=''}
 $('#projectNotes').innerHTML=entries.map(e=>row('Memory',e.title,e.characters+' characters · '+(e.characters<=4096?'Eligible for sharing':'Local only'),netButton('pr-read','Read',e.id)+netButton('pr-edit','Edit',e.id)+netButton('pr-forget','Forget',e.id))).join('')||row('Memory','No notes yet');
 $('#projectFlows').innerHTML=flows.map(f=>row('Tasks',f.name,[f.steps.join(' → '),f.query,f.trigger,f.paused?'Paused':f.approval?'Approval required':'Automatic'].filter(Boolean).join(' · '),
 '<div class="ops">'+(f.paused?netButton('pr-resume','Resume',f.name):netButton('pr-run','Run',f.name)+netButton('pr-pause','Pause',f.name))+netButton('pr-delete','Delete',f.name)+netButton('pr-missOnce','Catch up once',f.name)+netButton('pr-missSkip','Skip missed',f.name)+'</div>')+
 row('Tasks','Next check',f.trigger==='manual'?'Manual run':f.paused?'Paused':new Date(f.next).toLocaleString()+' · missed intervals '+(f.missed||'once'))).join('');
 $('#projectHistory').innerHTML=history.map(r=>row('Tasks',r.name,r.status+' · '+new Date(r.time).toLocaleString(),netButton('pr-show','View',r.id))).join('')||row('Tasks','No reports yet');
}
function projectClick(action,id,extra={}){
 if(!s.memory||s.private||boot.test)return;
 const project=$('#projectName').value.trim(),result=$('#projectResult');
 const request={project,action,...extra},text=$('#noteText').value;
 let confirm='';
 if(action==='add')Object.assign(request,{title:$('#noteTitle').value,text});
 if(action==='add'&&projectEdit&&projectEditProject===project)request.id=projectEdit;
 if(action==='edit'){projectEditPending=id;request.action='read';request.id=id}
 if(action==='missOnce'||action==='missSkip'){request.action='missed';request.policy=action==='missOnce'?'once':'skip'}
 if(['ask','search'].includes(action))request.query=text;
 if(action==='create')Object.assign(request,{name:$('#flowName').value,template:$('#flowTemplate').value,query:$('#flowQuery').value,
  trigger:$('#flowTrigger').value,minutes:+$('#flowMinutes').value,minDocs:+$('#flowMinimum').value,auto:$('#flowAuto').checked});
 if(id){
  if(project!==result.dataset.project)return toast('Open this project first');
  if(['show','forget','read'].includes(action))request.id=id;else request.name=id;
  if(['run','delete','forget'].includes(action))confirm=action==='forget'?'Remove this entry and all derived reports?':action+' workflow '+id+'?';
 }
 if(action==='analyze'&&$('#projectPeers').value.trim()){
  if(project!==result.dataset.project)return toast('Open this project first');
  request.peers=$('#projectPeers').value.split(',').map(x=>x.trim());
  request.revision=Number(result.dataset.revision);
  request.drafts=$('#projectDrafts').checked;
  confirm='Share the full text of eligible entries for '+(request.drafts?'model summaries':'word counts')+' with '+request.peers.join(', ')+'?';
 }
 const sendRequest=()=>{
  if(s.private||!s.memory||lanBusy||result!==$('#projectResult')||project!==$('#projectName').value.trim())return;
  projectBusy=true;result.textContent='Working…';netSend('project',{request});
 };
 if(!confirm)return sendRequest();
 const dialog=$('#operatorConfirm');
 dialog.querySelector('h2').textContent='Review · '+project;
 dialog.querySelector('p').textContent=confirm;
 dialog.returnValue='';dialog.onclose=()=>{if(dialog.returnValue==='yes'){request.approve=true;sendRequest()}};
 dialog.showModal();
}
function gpuPanel(){
 return group('Model library',row('Models','Add a trusted model','Imported GGUFs are stored separately from your chat selection.',netButton('libraryImport','Import GGUF'))+
 '<details style="padding:12px"><summary>Download a model</summary><div style="display:grid;gap:10px;padding:12px">'+
 '<input id="ollamaTag" aria-label="Ollama tag" placeholder="Ollama tag · smollm2:135m">'+netButton('libraryPull','Download with Ollama')+
 '<input id="hfRepo" aria-label="Hugging Face repository" placeholder="Hugging Face · owner/repository">'+
 '<input id="hfFile" aria-label="GGUF filename" placeholder="Filename.gguf">'+
 '<input id="hfHash" aria-label="Expected SHA-256" placeholder="Expected SHA-256 from the model publisher">'+netButton('libraryFetch','Download and verify GGUF')+
 '</div></details><p id="libraryStatus" aria-live="polite"></p>')+
 group('GPU inference',row('Models','GGUF layer split','Check device IDs, then select one or more local GPUs. For a paired worker, select one local GPU and enter the worker’s full LAN ID.',netButton('gpuDevices','Find GPUs'))+
 '<div style="display:grid;gap:10px;padding:14px"><div id="gpuList" aria-live="polite"></div>'+
 '<input id="gpuFile" aria-label="GGUF file" placeholder="Local GGUF path or filename in models" list="gpuFiles"><datalist id="gpuFiles"></datalist>'+
 '<input id="gpuDevices" aria-label="GPU device IDs" value="auto" placeholder="auto, cpu or Vulkan0,Vulkan1">'+
 '<input id="gpuWeights" aria-label="Split weights" placeholder="Weights in device order, e.g. 1,2 · blank for equal">'+
 '<input id="gpuPeer" aria-label="GPU worker" placeholder="Optional · trusted worker LAN ID">'+
 '<textarea id="gpuPrompt" maxlength="4096" aria-label="GPU prompt" placeholder="Prompt for this model"></textarea>'+
 '<div class="ops"><select id="compareModel" aria-label="Comparison model"><option value="">Compare against…</option></select>'+netButton('gpuCompare','Compare locally')+'</div>'+
 '<label><input type="checkbox" id="gpuFallback"> Retry once on local CPU if the GPU or peer fails</label>'+
 '<div class="ops">'+netButton('gpuPlan','Preview local plan')+netButton('gpuRun','Run GGUF')+'</div><p>Auto runs locally and considers available memory, battery and NVIDIA temperature when available. For remote use, start discovery on the worker with aegis runtime find node --gpu-worker Vulkan0 using its own GPU ID.</p>'+
 '<div id="gpuAnswer" style="white-space:pre-wrap;overflow-wrap:anywhere" aria-live="polite"></div></div>');
}
let gpuPending='';
function networkReply(data){
 lanBusy=false;
 if(productPending){
  productReply(data);
  if(lanPending){const next=lanPending;lanPending='';netSend(next)}
  return;
 }
 if(s.private){projectBusy=false;lanState=localFiles=null;lanPending=gpuPending='';return}
 if(projectBusy){
  projectBusy=false;
  if(s.memory&&$('#projectResult'))renderProject(data);
  if(lanPending){const next=lanPending;lanPending='';netSend(next)}
  return;
 }
 if(data.watch){
  const healthy=['Healthy','Recovered'].includes(data.watch);
  watchFailures=healthy?0:data.blocked?4:watchFailures+1;
  watchStatus=data.watch+(watchFailures>=4?' · Paused. Toggle recovery to retry.':'');
  if($('#watchStatus'))$('#watchStatus').textContent=watchStatus;
  if(data.watch==='Recovered'||watchFailures>=4){
   if(!pending&&!checking&&!commandRunning&&!operatorBusy)refresh();
   toast(watchStatus);
  }
  if(lanPending){const next=lanPending;lanPending='';netSend(next)}
  return;
 }
 if(gpuPending){
  const el=$(gpuPending);
  if(el)el.textContent=data.error||(data.gpus?data.gpus.map(g=>g.id+' · '+g.name+' · '+g.free+' MiB free').join(' / ')||'No Vulkan GPUs detected':
   data.plan?data.plan.devices+' · '+data.plan.estimatedMiB+' MiB estimated · '+data.plan.reason+
    (data.plan.system.temperature!=null?' · '+data.plan.system.temperature+' °C':''):
   data.comparison?data.comparison.map((r,i)=>(i?'Comparison':'Selected')+' · '+r.mode+' · '+r.elapsedMs+' ms · '+(r.tokensPerSecond||'–')+' tokens/s\n'+r.answer).join('\n\n'):
   data.gpuResult?[data.gpuResult.answer,data.gpuResult.fallback,data.gpuResult.mode,
    data.gpuResult.elapsedMs+' ms',data.gpuResult.tokensPerSecond?data.gpuResult.tokensPerSecond+' tokens/s':'',
    ...data.gpuResult.allocation.map(a=>a.id+' · '+a.modelMiB+' MiB')].filter(Boolean).join('\n'):'GPU unavailable');
  gpuPending='';
 }
 if(data.library&&$('#libraryStatus'))$('#libraryStatus').textContent=data.library;
 if(data.inventory&&$('#gpuFiles')){
  const library=data.inventory.library||[];
  $('#gpuFiles').replaceChildren(...data.inventory.gguf.map(file=>new Option(file,file)),...library.map(m=>new Option(m.name,m.file)));
  $('#compareModel').replaceChildren(new Option('Compare against…',''),...library.map(m=>new Option(m.name+' · '+m.quant,m.file)));
 }
 if(data.inventory)localFiles=data.inventory;
 if(data.splitCheck)splitCheck=data.splitCheck.message;
 if(data.error&&splitCheck==='Checking…')splitCheck=data.error;
 if(data.snapshot){lanState=data.snapshot;lanError=''}
 if(data.error){
  lanError=data.error;
  if(data.error.includes('runtime find node')){
   lanState=null;
   if(autoStart)post({op:'terminal',discovery:true});
  }
 }
 autoStart=false;
 if(data.notice){lanNotice=data.notice;lanError='';netSend('inspect')}
 const view=$('#lanLive');
 if(view)view.innerHTML=lanRows(page);
 const models=$('#modelInventory');
 if(models)models.innerHTML=modelRows();
 if(lanPending&&!lanBusy){const next=lanPending;lanPending='';netSend(next)}
}
function modelRows(){
 if(s.private)return '';
 if(!localFiles)return row('Models','Reading local models…');
 const {ollama,gguf}=localFiles;
 return group('Imported GGUFs',(localFiles.library||[]).map(m=>row('Models',m.name,m.architecture+' · '+m.quant+' · '+Math.ceil(m.size/1048576)+' MiB · '+m.file.slice(8,20),netButton('chooseGpu','Use for inference',m.file)+
  (['F16','ALL_F32','BF16'].includes(m.quant)?netButton('libraryQuantize','Create Q4',m.file):''))).join('')||row('Models','No imported files'))+
 group('Split inference',row('Models','SmolLM2 135M · CPU',splitCheck||'Verify the model and Python dependencies on each computer.',netButton('splitCheck','Check this PC')))+
 group('Ollama · localhost',ollama?.map(n=>row('Models',n,'Installed')).join('')||row('Models',ollama?'No models':'Ollama offline'))+
 group('Local GGUF',gguf.map(n=>row('Models',n,n===state.selected?'Selected':'Installed',netButton('use','Select',n))).join('')||row('Models','No local GGUF files'));
}
function scheduleControls(view){
 const panel='<details style="padding:14px"><summary>';
 const grid='</summary><div style="display:grid;gap:10px;padding-top:12px">';
 if(view==='Devices')return box(panel+'Custom worker limits'+grid+
  '<p>Replaces incoming limits for this discovery session. CPU and memory checks apply when accepting new compute jobs.</p>'+
  '<label>Slots · 0 pauses incoming work <input id="workerSlots" type="number" min="0" max="4" value="1"></label>'+
  '<label>Minimum free RAM (MiB) <input id="workerReserve" type="number" min="0" max="1048576" value="512"></label>'+
  '<label>Block at CPU % · 100 disables <input id="workerCpu" type="number" min="1" max="100" value="100"></label>'+
  '<label><input id="workerAI" type="checkbox"> Allow model inference</label>'+
  netButton('customWorker','Apply worker limits')+'</div></details>');
 return box(panel+'Outgoing scheduler'+grid+
  '<label>Concurrent peers <select id="outgoingSlots"><option>1</option><option>2</option><option>3</option><option selected>4</option></select></label>'+
  '<div class="ops">'+netButton('setDispatch','Set limit')+netButton('holdDispatch','Pause queue')+netButton('resumeDispatch','Resume queue')+'</div>'+
  '<p>Pausing holds queued tasks. Running tasks continue and start windows keep counting down.</p></div></details>');
}
function schedulerRows(d,view){
 const q=d.scheduler;
 if(!q)return '';
 const w=q.worker;
 const pct=n=>n==null?'—':n+'%';
 if(view==='Devices')return group('Worker activity',row('Devices',w.gpuReserved?'GPU reserved':w.active+' of '+w.slots+' slots in use',
  [w.freeMiB+' MiB free',w.maxCpu?'CPU '+pct(w.cpuLoad)+' · threshold '+pct(w.maxCpu):'CPU check off',w.acceptingCompute?'Open for counts':'Counts unavailable'].join(' · ')));
 const jobs=q.jobs.filter(j=>['queued','waiting','running','reconnecting','expired'].includes(j.state));
 const timeline=jobs.map(j=>{
  const wait=j.readyAt>q.time?' · eligible in '+Math.ceil((j.readyAt-q.time)/1000)+'s':'';
  const expiry=j.state==='queued'&&j.expiresAt?' · expires in '+Math.max(0,Math.ceil((j.expiresAt-q.time)/1000))+'s':'';
  return row('Tasks',j.kind+' · '+j.state+' · '+j.priority+(j.state==='running'?' · '+j.progress+'%':''),j.peer+wait+expiry,
   j.state==='expired'?'':netButton('cancel','Cancel',j.id));
 }).join('');
 return group('Dispatch queue',row('Tasks',q.paused?'Dispatch paused':q.running+' of '+q.concurrency+' peers busy',
  q.queued+' queued · updated '+new Date(q.time).toLocaleTimeString())+timeline)+
  group('Live resources',q.peers.map(peer=>{
   const points=peer.samples,last=points.at(-1);
   const name=d.peers.find(p=>p.id===peer.id)?.name||peer.id;
   const age=last?Math.max(0,Math.floor((q.time-last.time)/1000)):0;
   const details=last?[age>=120?'Stale sample':age+'s ago','CPU '+pct(last.cpuLoad),'GPU '+pct(last.gpuLoad),
    (last.freeMiB??'—')+' MiB free',(last.gpuFreeMiB??'—')+' MiB GPU free',(last.diskFreeMiB??'—')+' MiB disk free'].join(' · '):'No samples yet';
   const trend=points.map(p=>p.cpuLoad==null?'·':'▁▂▃▄▅▆▇█'[Math.min(7,Math.floor(p.cpuLoad/12.5))]).join(' ');
   return row('Devices',name,details+(points.length>1?' · CPU trend '+trend:''),
    netButton('monitor','Monitor 30s',peer.id));
  }).join('')||row('Devices','No connected peers','Connect a computer in Devices to request samples.'));
}
function lanRows(view){
 if(s.private)return '';
 const d=lanState;
 let out=lanError?box(row('Devices','Network',lanError)):lanNotice?box(row('Tasks','Network',lanNotice)):'';
 if(!d)return out||row('Devices','Checking discovery…');
 out+=schedulerRows(d,view);
 if(d.question)out+=box(row('Devices','Approval requested',d.question.label,
  netButton('yes','Approve',d.question.key)+netButton('no','Decline',d.question.key)));
 if(view==='Devices'){
  if(d.limits)out+=group('Incoming tasks',row('Tasks','Worker limits for this discovery session',
   d.limits.slots?d.limits.slots+' concurrent · '+d.limits.reserveMiB+' MiB minimum free RAM · Inference '+(d.limits.inference?'allowed':'off'):'New worker jobs paused')+
   '<div class="ops">'+netButton('pauseWorker','Pause jobs')+netButton('lightWorker','Light · no AI')+netButton('normalWorker','Standard')+netButton('dualWorker','Two slots')+'</div>');
  out+=group('This computer',row('Devices',d.profile.name||d.profile.hostname,d.me+' · '+(d.attached?'Runtime attached':'Runtime detached')));
  out+=group('Local network',d.peers.map(p=>{
   const sample=d.jobs.find(j=>j.peer===p.id&&['resources','monitor'].includes(j.kind)&&j.result&&['running','completed'].includes(j.state));
   const r=sample?.result;
   const info=r?' · '+r.cpuCount+' CPUs · '+r.freeMiB+' MiB RAM free · '+r.diskFreeMiB+' MiB disk free'+
    (r.cpuLoad!=null?' · CPU '+r.cpuLoad+'%':'')+(r.gpuLoad!=null?' · GPU '+r.gpuLoad+'% · '+r.gpuFreeMiB+' MiB free':'')+' · requested '+new Date(sample.started).toLocaleTimeString():'';
   return row('Devices',p.name||'Computer',p.id+' · '+(p.connected?'Connected'+(p.latency!=null?' · '+p.latency+' ms':'')+info:p.nearby?'Nearby':'Offline'),
    p.connected?'<div class="ops">'+netButton('resources','Refresh stats',p.id)+netButton('capabilities','Check models',p.id)+netButton('monitor','Monitor 30s',p.id)+netButton('disconnect','Disconnect',p.id)+'</div>':p.nearby?netButton('connect','Connect',p.id):'')+
    (p.connected||p.remembered?row('Settings','Reconnect automatically','Both devices must remember each other.',netButton(p.remembered?'forget':'remember',p.remembered?'Forget':'Remember',p.id)):'');
  }).join('')||row('Devices','No nearby devices','Start discovery on the other computer.'));
 }
 if(view==='Tasks'&&d.recovery?.storageError)out+=box(row('Tasks','Task recovery unavailable','Check the workspace journal and free disk space.'));
 if(view==='Tasks'&&d.recovery?.interrupted.length)out+=group('Interrupted tasks',d.recovery.interrupted.map(j=>
  row('Tasks',j.kind+' · '+new Date(j.started).toLocaleString(),j.peer,
   (['resources','monitor'].includes(j.kind)?netButton('retry','Retry check',j.id):'')+netButton('dismiss','Dismiss',j.id))).join(''));
 const jobs=d.jobs.filter(j=>(j.session===(state.activeSession||'desktop')||j.session==='cli')&&
  (!d.scheduler||!['queued','waiting','running','reconnecting','expired'].includes(j.state)));
 if(view==='Tasks'&&d.limits){
  out+=group('Split inference',row('Tasks','SmolLM2 135M · two computers','Enter one connected name or ID and a short prompt above. Both PCs need the same F16 model. Check each PC under Models. Up to 64 new tokens.',netButton('split','Run split inference')));
  out+=group('Parallel word count',row('Tasks','Split with this computer','Enter one to four paired names or full IDs separated by commas in the target field. Review recipients before sharing text.',netButton('parallel','Split text')));
  for(const id of new Set(jobs.map(j=>j.batch).filter(Boolean))){
   const parts=jobs.filter(j=>j.batch===id),done=parts.filter(j=>j.state==='completed');
   const total=parts[0].parts;
   out+=box(row('Tasks','Batch '+id.slice(0,8),done.length===total?done.reduce((n,j)=>n+j.result.words,0)+' words across '+total+' computers':
    done.length+'/'+total+' completed · '+(parts.some(j=>['cancelled','failed','declined'].includes(j.state))?'Incomplete':'Waiting for results')));
  }
 }
 if(view==='Tasks')out+=group('Current session and CLI jobs',jobs.map(j=>row('Tasks',j.kind+' · '+j.state+' · '+j.progress+'%',j.peer+' · '+new Date(j.started).toLocaleTimeString()+
  (j.error?' · '+j.error:'')+(j.result?' · '+JSON.stringify(j.result):''),['queued','waiting','running','reconnecting'].includes(j.state)?netButton('cancel','Cancel',j.id):
   ['resources','monitor','capabilities'].includes(j.kind)?netButton('retry-check','Retry with approval',j.id):'')).join('')||row('Tasks','No tasks yet'));
 return out;
}
function networkPage(view){
 if(s.private)return box(row('Devices','Hidden in shared screen mode'));
 if(state.integrated)queueMicrotask(()=>netSend('inspect'));
 const controls='<div class="ops">'+btn('run:discovery','Start discovery','','soft')+netButton('inspect','Refresh')+btn('run:terminal','Terminal','','soft')+'</div>';
 const form=view==='Devices'?box(row('Settings','Start discovery on launch','Advertise this PC on the local network when Desktop opens. Enable only on trusted networks.',netButton('auto',s.autoDiscovery?'Enabled':'Disabled'))):
 box(row('Tasks','Send an approved task','Enter a device name, full LAN ID or auto. Auto uses queued work, latency and available memory.')+
 '<div style="display:grid;gap:10px;padding:14px"><input id="lanPeer" aria-label="Target computer" value="auto" maxlength="168"><textarea id="lanText" aria-label="Text for peer" maxlength="4096" placeholder="Only send text you want to share"></textarea>'+
 '<details><summary>Timing for resources, counts and model questions</summary><div style="display:grid;gap:10px;padding-top:12px">'+
 '<label>Priority <select id="taskPriority"><option>normal</option><option>high</option><option>low</option></select></label>'+
 '<label>Delay (seconds) <input id="taskDelay" type="number" min="0" max="86400" value="0"></label>'+
 '<label>Start window after delay (seconds) <input id="taskWithin" type="number" min="1" max="86400" placeholder="No deadline"></label>'+
 '<label>Run timeout (seconds) <input id="taskTimeout" type="number" min="5" max="300" placeholder="Default timeout"></label></div></details><div class="ops">'+
 netButton('resources','Resources')+netButton('text-stats','Count words')+netButton('generate','Ask peer model')+'</div><p>Peer inference requires an updated worker with local Qwen 0.5B or SmolLM2 135M. Only the typed prompt is shared.</p><h3>CPU byte-pair training</h3><p>Train on a chosen local file on each PC, then combine counts with a named peer. This does not modify LLM weights.</p><div class="ops">'+netButton('fit','Train from file')+netButton('predict','Predict next byte')+netButton('fl','Combine training counts')+'</div></div>');
 return controls+form+scheduleControls(view)+'<div id="lanLive">'+lanRows(view)+'</div>';
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-net]');
 if(!b||s.private)return;
 let action=b.dataset.net,id=b.dataset.key||$('#lanPeer')?.value.trim();
 if(action==='use')return prepare('aegis model use '+id);
 if(action==='fit')return prepare('aegis train start --file "REPLACE_WITH_LOCAL_TEXT_FILE"');
 if(lanBusy)return toast('Network request in progress');
 if(action.startsWith('prod-'))return productClick(action.slice(5),b.dataset.key);
 if(action.startsWith('pr-'))return projectClick(action.slice(3),b.dataset.key);
 if(action==='chooseGpu'){
  $('#gpuFile').value=id;$('#gpuFile').focus();return;
 }
 if(['libraryImport','libraryPull','libraryFetch','libraryQuantize'].includes(action)){
  const kind=action.slice(7).toLowerCase();
  const values=kind==='quantize'?[id]:(kind==='fetch'?['hfRepo','hfFile','hfHash']:kind==='pull'?['ollamaTag']:[]).map(key=>$('#'+key).value.trim());
  if(values.some(x=>!x))return toast('Complete the model details first');
  const start=()=>{
   if(lanBusy||s.private||!$('#libraryStatus'))return;
   gpuPending='#libraryStatus';$(gpuPending).textContent=kind==='import'?'Choose a GGUF…':kind==='quantize'?'Creating a Q4 version…':'Downloading…';
   netSend('library',{kind,values});
  };
  if(kind==='import')return start();
  const dialog=$('#operatorConfirm');
  dialog.querySelector('h2').textContent='Download this model?';
  dialog.querySelector('p').textContent=(kind==='pull'?'Ollama':'Hugging Face')+' · '+values.join(' · ')+' · Large downloads may use several GB.';
  if(kind==='quantize'){
   dialog.querySelector('h2').textContent='Create a smaller Q4_K_M copy?';
   dialog.querySelector('p').textContent='Keeps the original and adds a new library version. Quantization may affect quality.';
  }
  dialog.returnValue='';dialog.onclose=()=>{if(dialog.returnValue==='yes')start()};return dialog.showModal();
 }
 if(action==='gpuCompare'){
  const file=$('#gpuFile').value.trim(),other=$('#compareModel').value,prompt=$('#gpuPrompt').value;
  if(!file||!other||!prompt.trim()||file===other)return toast('Choose two different files and a prompt');
  gpuPending='#gpuAnswer';$(gpuPending).textContent='Running two local prompts…';return netSend(action,{file,other,prompt});
 }
 if(action==='gpuDevices'){
  gpuPending='#gpuList';$(gpuPending).textContent='Checking devices…';return netSend(action);
 }
 if(action==='gpuPlan'){
  const file=$('#gpuFile').value.trim();
  if(!file)return toast('Choose a local GGUF');
  gpuPending='#gpuAnswer';$(gpuPending).textContent='Estimating…';return netSend(action,{file});
 }
 if(action==='gpuRun'){
  const params={file:$('#gpuFile').value.trim(),devices:$('#gpuDevices').value.trim(),weights:$('#gpuWeights').value.trim(),
   peer:$('#gpuPeer').value.trim(),prompt:$('#gpuPrompt').value,fallback:$('#gpuFallback').checked};
  if(['auto','cpu'].includes(params.devices)&&(params.peer||params.weights))return toast('Choose explicit GPU IDs for weights or peer sharing');
  if(!params.file||!params.devices||!params.prompt.trim())return toast('Choose a model, GPU and prompt');
  if(params.peer&&!/^lan-[0-9a-f]{32}$/.test(params.peer))return toast('Enter a full LAN ID');
  const dialog=$('#operatorConfirm');
  dialog.querySelector('h2').textContent='Run this GGUF?';
  dialog.querySelector('p').textContent=params.file+' · '+params.devices+(params.peer?
   ' · Only use a fully trusted PC. Model weights and intermediate data that can reveal your prompt will be shared with '+params.peer:' · Local computer only');
  dialog.returnValue='';dialog.onclose=()=>{
   if(dialog.returnValue!=='yes'||s.private||lanBusy||!$('#gpuAnswer'))return;
   gpuPending='#gpuAnswer';$(gpuPending).textContent='Running…';netSend(action,params);
  };return dialog.showModal();
 }
 if(action==='splitCheck'){
  splitCheck='Checking…';$('#modelInventory').innerHTML=modelRows();return netSend(action);
 }
 if(action==='inspect')return netSend(action);
 if(action==='auto'&&s.autoDiscovery){s.autoDiscovery=false;save();return center(page,true)}
 const message=$('#lanText')?.value||'';
 const submit=['resources','monitor','capabilities','text-stats','generate','split'].includes(action);
 const needsText=['text-stats','predict','generate','parallel','split'].includes(action);
 if(needsText&&!message.trim())return toast('Enter text first');
 if(['fl','predict'].includes(action)&&id==='auto')return toast('Choose a specific computer');
 const modal=$('#operatorConfirm');
 const opts={id,session:state.activeSession||'desktop'};
 if(['resources','text-stats','generate'].includes(action)&&$('#taskPriority')){
  const delay=Number($('#taskDelay').value),within=$('#taskWithin').value;
  if(!$('#taskDelay').checkValidity()||!$('#taskWithin').checkValidity())return toast('Check delay and start window');
  opts.priority=$('#taskPriority').value;
  if(delay||within)opts.schedule={delay,...(within?{within:Number(within)}:{})};
  const timeout=$('#taskTimeout').value;
  if(timeout){if(!$('#taskTimeout').checkValidity())return toast('Check run timeout');opts.schedule={...opts.schedule,timeout:Number(timeout)}}
  if(opts.schedule||opts.priority!=='normal')id+=' · '+opts.priority+' priority · delay '+delay+'s'+(within?' · start within '+within+'s':'');
 }
 if(action.endsWith('Dispatch')){
  delete opts.id;
  if(action==='setDispatch'){
   opts.concurrency=Number($('#outgoingSlots').value);
   id='Limit outgoing work to '+opts.concurrency+' peers';
  }else{
   opts.paused=action==='holdDispatch';
   id=opts.paused?'Pause queued work':'Resume queued work';
  }
  action='scheduler';
 }
 if(action==='split'){
  const matches=lanState.peers.filter(p=>p.connected&&(p.id===id||p.name?.toLowerCase()===id.toLowerCase()));
  if(!id||id==='auto'||matches.length!==1)return toast('Choose one trusted connected computer');
  id=opts.id=matches[0].id;
 }
 if(action==='parallel'){
  const devices=id.toLowerCase().split(',').map(n=>lanState.peers.filter(p=>p.connected&&(p.id===n.trim()||p.name?.toLowerCase()===n.trim())));
  if(devices.length>4||devices.some(d=>d.length!==1))return toast('Choose unique connected names or full IDs');
  opts.peers=devices.map(d=>d[0].id);
  if(new Set(opts.peers).size!==devices.length)return toast('Remove duplicate targets');
  id=opts.peers.join(', ');delete opts.id;
 }
 if(action==='customWorker'){
  const inputs=['#workerSlots','#workerReserve','#workerCpu'].map(sel=>$(sel));
  if(inputs.some(el=>!el.value||!el.checkValidity()))return toast('Check worker limits');
  const [slots,reserveMiB,maxCpu]=inputs.map(el=>Number(el.value));
  const inference=$('#workerAI').checked;
  opts.limits={slots,reserveMiB,maxCpu,inference};
  id=slots+' slots · '+reserveMiB+' MiB reserve · '+(maxCpu===100?'CPU check off':'CPU threshold '+maxCpu+'%')+' · inference '+(inference?'on':'off');
  action='worker-budget';delete opts.id;
 }else if(action.endsWith('Worker')){
  const light=action==='lightWorker';
  opts.limits={slots:action==='pauseWorker'?0:action==='dualWorker'?2:1,reserveMiB:light?2048:512,inference:!light};
  id=opts.limits.slots+' slots, reserve '+opts.limits.reserveMiB+' MiB, inference '+(opts.limits.inference?'enabled':'disabled');
  action='limits';delete opts.id;
 }
 if(submit)opts.kind=action;
 if(needsText)opts.message=message;
 if(['yes','no'].includes(action))opts.message=action;
 modal.querySelector('h2').textContent=action==='auto'?'Start discovery whenever Desktop opens?':'Confirm network action';
 modal.querySelector('p').textContent=action==='auto'?'Advertises this device on each launch. Only enable on trusted networks.':
  ['yes','no'].includes(action)?lanState.question.label+' · '+action:
  action==='split'?'Run layers 8–22 on '+id+'? Intermediate states may reveal your prompt and response. Only use a trusted computer. Prompt: '+message:
  action+' · '+id+(action==='fl'?' · Share local byte-pair counts and save the combined model. Counts may reveal training text.':'')+(needsText?' · Send this text to the peer: '+message:'');
 modal.returnValue='';modal.onclose=()=>{
  if(modal.returnValue!=='yes'||s.private)return;
  if(action==='auto'){s.autoDiscovery=true;save();center(page,true);return}
  netSend(opts.schedule?'schedule':submit?'submit':['yes','no'].includes(action)?'answer':action,opts);
 };modal.showModal();
});
if(!boot.test)setInterval(()=>{
 if(!document.hidden&&!s.private&&['Devices','Tasks'].includes(page)&&state.integrated)netSend('inspect');
},5000);
function panel(p){
 queueMicrotask(paintAccount);
 const pc=state.local, retry=btn('refresh',checking?'Checking…':'Refresh');
 const core=row('Agent',statusText(),state.version?'Version '+state.version:'Start the installed Core and refresh.',!state.version&&state.integrated?btn('run:start','Start Core'):retry);
 const launch=(list)=>'<div class="ops">'+list.map(([action,label])=>btn('run:'+action,label,'','soft')).join('')+'</div>';
 const list=(key,kind=p)=>state[key]?.map((n,i)=>row(kind,s.private?kind+' '+(i+1):n)).join('')||row(kind,state[key]?'No entries':'Unavailable');
 const stub=t=>row(p,t,'Stub · Not connected in this build');
 let out='';
 if(!pageAccess(p))out=box(row('Account','Unavailable for this role','Check Account for your current approval.',btn('Account','Open account')));
 else if(productPages.includes(p))out=productPanel(p);
 else if(operatorSections.includes(p))out=operatorPanel(p);else switch(p){
 case 'Commands':out=consolePanel();break;
 case 'Training':out=box(core)+launch([['doctor','Check dependencies'],['training','Models'],['jobs','Training history'],['gguf','GGUF files'],['dashboard','Training dashboard']])+sessionsPanel(true);break;
 case 'Tasks':out=networkPage(p);break;
 case 'Overview':out=box(core)+launch([['dashboard','Core dashboard'],['status','Agent status'],['check','Diagnostics']])+group('Quick access',row('Tasks','Commands','Search and run the complete Aegis CLI.',btn('Commands','Open')))+group('Operator workspace',operatorLinks(['Engines','Learning','Distributed'])+row('Library','Extension library','Skills, tools, plugins and functions',btn('Library','Open')))+group('This computer',row('Devices',s.private?'Local PC':pc?.host||'Local PC',pc?pc.threads+' logical processors · '+gb(pc.free)+' GB free RAM':'Waiting for system information')+row('Models','Models and providers','',btn('Models','View'))+row('Memory','Session history','',btn('Memory','View')));break;
 case 'Devices':out=networkPage(p);break;
 case 'Storage':out=box(row('Storage','Home drive',gb(pc?.available)+' GB available')+row('Memory','System memory',gb(pc?.free)+' GB free of '+gb(pc?.total)+' GB'));break;
 case 'Models':if(state.integrated&&!s.private)queueMicrotask(()=>netSend('models'));out=box(core)+(state.integrated&&!s.private?gpuPanel()+'<div id=modelInventory>'+modelRows()+'</div>':'')+group('Chat setup',row('Agent','Local actions work without a model','For open-ended chat, configure a provider or use aegis model use with a downloaded model in Commands.'))+launch([['models','Model list'],['gguf','GGUF files'],['resetmodel','Use provider default']])+group('Core inventory',row('Models','Selected model',s.private?'Hidden':state.selected||'Provider default',btn('Commands','Commands'))+list('models'));break;
 case 'Providers':out=box(core)+group('Providers',(state.providers||[]).map((name,i)=>row('Providers',s.private?'Provider '+(i+1):name,'',s.private?'':btn('run:provider:'+i,'Use'))).join('')+row('Providers','Active provider',s.private?'Hidden':state.active||'Unavailable'));break;
 case 'Automations':out=projectPanel();break;
 case 'Memory':out=box(core)+launch([['create','New session'],['history','View history'],['sessions','List sessions']])+btn('Automations','Projects and workflows')+sessionsPanel();break;

 case 'Library':out=box(core)+launch([['packages','Installed packages'],['stats','System tool'],['files','Workspace tool']])+group('Installed capabilities',operatorLinks(['Skills','Tools','Plugins','Functions']));break;
 case 'Activity':out=box(events.map(t=>row('Activity',t)).join('')||row('Activity','No events yet'));break;
 case 'Privacy':out=box(row('Privacy','Shared screen','Mask names and clear the visible chat. Core history is retained.',toggle('private','Shared screen'))+stub('Remote approvals'));break;
 case 'Settings':out=box(row('Agent','Automatic Core recovery','May restart stopped engines. Turn off during maintenance.',toggle('recovery','Automatic recovery'))+'<p id=watchStatus>'+esc(watchStatus)+'</p>'+row('Appearance','Appearance','Halo, Silk and motion',btn('Appearance','Customize'))+row('Privacy','Privacy','Screen sharing',btn('Privacy','Manage'))+row('Agent','Hide floating Agent on outside click','Ctrl + Space inside the app',toggle('hide','Auto hide'))+row('bell','Notifications','Desktop activity indicator',toggle('notify','Notifications'))+row('Home','Opening sequence','',btn('replay','Replay'))+row('Account','Account and roles','Administrator approval and device ownership',btn('Account','Manage'))+row('Settings','Updates','Channels and cached restore',btn('Updates','Manage'))+row('Devices','Diagnostics','Connection and model checks',btn('Diagnostics','Check')));break;
 default:out=box(stub(stubs[p]||p));break;
 }
 return '<div class="between"><h2>'+esc(p)+'</h2>'+round('Home','close','Close Control Center')+'</div><p>Desktop · Local workspace</p>'+out;
}
function refresh(launch=false){
 if(pending||checking)return toast('A request is in progress');
 checking=true;post({op:'status',launch,...(!s.private&&s.memory?{restore:true}:{})});
}
let replyText='';
// Unsent drafts stay in this window and never enter Core or saved preferences.
const sessionDrafts=new Map();
function switchChatSession(next){
 const previous=state.activeSession;
 if(previous&&draft&&!s.private&&s.memory){
  sessionDrafts.set(previous,draft);
  if(sessionDrafts.size>20)sessionDrafts.delete(sessionDrafts.keys().next().value);
 }
 draft=!s.private&&s.memory?sessionDrafts.get(next)||'':'';
 sessionDrafts.delete(next);
 messages=[];voice=false;
}
function showReply(text){
 if(!pending)return;
 pending[1]=text;
 if(messages.at(-1)!==pending||agent.hidden)return;
 const feed=$('.chat');
 if(!feed?.lastElementChild)return;
 const follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<60;
 feed.lastElementChild.textContent=text;
 if(follow)feed.scrollTop=feed.scrollHeight;
}
function receiveChunk(data){
 if(!pending||typeof data.delta!=='string')return;
 replyText+=data.delta;
 showReply(replyText);
}
function chatControls(){
 const slot=$('#turnActions');
 if(!slot)return;
 slot.innerHTML=pending?btn('stopChat','Stop','','soft'):messages.length&&!s.private?
  btn('editChat','Edit','','soft')+btn('retryChat','Retry','','soft'):'';
}
function send(q){
 if(!q.trim())return;
 if(checking||pending)return toast('A request is in progress');
 if(/^aegis\s+/i.test(q)&&reference.some(([cmd])=>cmd.split(' ')[1]===q.trim().split(/\s+/)[1])){draft='';hide();return prepare(q)}
 if(!state.version){refresh();return toast('Rechecking Core · Message kept as a draft')}
 replyText='';pending=[q,'Working…'];messages.push(pending);draft='';chatControls();
 const feed=$('.chat');
 feed.querySelector('.welcome')?.remove();
 for(const [i,text] of pending.entries()){
  const el=document.createElement('div');
  el.className=i?'bubble':'bubble me';
  el.textContent=text;feed.append(el);
 }
 const input=$('.composer input');
 input.value='';input.focus({preventScroll:true});feed.scrollTop=feed.scrollHeight;
 post({op:'chat',text:q,projects:!!s.memory&&!s.private});
}
function receive(data){
 if(commandRunning)return commandReply(data);
 if(operatorBusy)return operatorReply(data);
 if(pending){
  showReply(data.stopped?(replyText?replyText+'\n\nStopped.':'Stopped.'):data.answer||data.offline||'No response');
  pending=null;replyText='';chatControls();
  if(data.created)refresh();
  if(!data.offline)return;
 }
 const switched=state.activeSession&&data.version&&state.activeSession!==data.activeSession;
 if(switched)switchChatSession(data.activeSession);
 if(data.activeSession&&data.activeSession!==state.activeSession&&!s.private&&s.memory&&data.turns?.length&&!messages.length){
  messages=data.turns;
 }
 const restore=data.activeSession&&data.activeSession!==state.activeSession;
 if(!data.version&&state.activeSession)data.activeSession=state.activeSession;
 state=data;checking=false;
 if(data.account){productAccount=data.account;queueMicrotask(paintAccount)}
 if((switched||restore)&&!agent.hidden)chat();
 if(data.providerWarning&&!s.private)toast(data.providerWarning);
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
paint();if(!boot.test){refresh(true);if(s.autoDiscovery&&!s.private){autoStart=true;netSend('inspect')}}shell(true);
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
