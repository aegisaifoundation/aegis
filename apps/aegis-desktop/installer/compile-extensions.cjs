// Only build missing JavaScript companions for tracked shared extensions.
// Preserve authored .js files and never load extension code into the builder.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(process.env.AEGIS_SOURCE||path.join(__dirname,'../../..'));
const ts=require(require.resolve('typescript',{paths:[root]}));
const out=path.resolve(process.argv[2]);
const files=new Set(execFileSync('git',['ls-files','-z','--','skills/shared','tools/shared','plugins/shared'],{cwd:root,encoding:'utf8'}).split('\0'));
let count=0;
for(const name of files){
 if(!name.endsWith('.ts')||name.endsWith('.d.ts')||files.has(name.slice(0,-3)+'.js'))continue;
 const full=fs.realpathSync(path.join(root,name));
 if(path.relative(root,full).startsWith('..'))throw Error('Outside project: '+name);
 const result=ts.transpileModule(fs.readFileSync(full,'utf8'),{fileName:name,reportDiagnostics:true,
   compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
 if(result.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error('Cannot compile '+name);
 const target=path.join(out,name.slice(0,-3)+'.js');
 fs.mkdirSync(path.dirname(target),{recursive:true});
 fs.writeFileSync(target,result.outputText);
 count++;
}
console.log('Compiled '+count+' shared extension modules');
