import test from 'node:test';
import assert from 'node:assert/strict';
import {plan} from '../apps/aegis-cli/dist/resourcePlan.js';
import {runGpu} from '../apps/aegis-cli/dist/gpu.js';
const gpus=[{id:'Vulkan0',name:'Intel UHD',free:8100},{id:'Vulkan1',name:'RTX',free:5200}];
const decide=(size,changes={},options={})=>plan(size*1048576,gpus,{freeRam:8192,cores:8,...changes},options);
test('resource choices account for shared RAM, battery, heat and available cores',()=>{
 assert.equal(decide(300).devices,'Vulkan1');
 assert.equal(decide(5100).devices,'Vulkan1,Vulkan0');
 assert.equal(decide(5100,{freeRam:1900}).feasible,false);
 assert.equal(decide(300,{temperature:83.1}).mode,'cpu');
 assert.equal(decide(300,{onBattery:true}).threads,1);
 assert.equal(decide(300,{onBattery:true}).mode,'cpu');
 assert.equal(decide(300,{cores:1}).threads,1);
 assert.equal(plan(5*1024**3,[gpus[1]],{freeRam:8192,cores:4}).mode,'hybrid');
 assert.throws(()=>decide(300,{}, {threads:0}));
});
test('automatic placement never shares with a peer',async()=>{
 await assert.rejects(runGpu('model.gguf',{devices:'auto',peer:'other',prompt:'hello'}),/locally/);
});
test('explicit fallback uses local CPU after an unavailable peer',{skip:!process.env.TEST_MODEL},async()=>{
 let called=0;
 const result=await runGpu(process.env.TEST_MODEL,{devices:'Vulkan1',peer:'other',prompt:'Hello',tokens:4,fallback:true},async()=>{called++;throw Error('GPU unavailable')});
 assert.equal(called,1);assert.equal(result.mode,'cpu');assert.ok(result.fallback);
});
