import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { engine, bytes, segment } from './helpers.mjs';

for (const rate of [0,1,400]) test('SDK grains per second = '+rate,()=>{
    const {ex}=engine();
    ex.seed(123456);
    ex.set_fx(0,0,0,0);
    ex.set_params(.6,.1,150,rate,.3,.5);
    for(let i=0;i<375;i++) ex.process(128);
    assert.equal(ex.spawn_count(),rate);
});

const helper=segment('    function prepareLabAudio','    function labFitSlope').trim();
const prepare=vm.runInNewContext('('+helper+')');
test('one bounded gain on both pages, including silence and invalid references',()=>{
    assert.ok(readFileSync(new URL('../../rta.html',import.meta.url),'utf8').includes(helper));
    const a=Float32Array.of(1), quiet=Float32Array.of(.00001);
    for(const invalid of [0,NaN,Infinity,1e-10]) assert.equal(prepare(Float32Array.of(invalid),a,a),null);
    assert.equal(prepare(a,Float32Array.of(NaN),a),null);
    const {target,noisy,clean}=prepare(quiet,Float32Array.of(-100),a);
    assert.ok(Math.abs(noisy[0])<=.7 && Math.abs(noisy[0])>.69);
    assert.ok(Math.abs(target[0]/clean[0]-.00001)<1e-10);
    assert.ok(prepare(quiet,quiet,quiet).target[0]<=8*quiet[0]);
});

test('late focus uses a bounded window, same seed and same WASM for both clips',async()=>{
    const sr=44100, sampleData=new Float32Array(112*sr), focusSec=110;
    sampleData[focusSec*sr+2048]=1;
    let message, response;
    const page={sampleData,sampleRate:sr,focusSec,duration:112,wasmBytes:bytes,labGeneration:0,
        labRun:{},labReadout:{},charSlider:{value:0},LAB_MAX_A:6600,LAB_GRAIN:4096,LAB_NS:[4,256],
        LAB_TRIALS:1,LAB_SEED:123456,LAB_SERIES:[{k:'random',id:0}],invalidateLab(){},rayI18n:{t:s=>s},
        clamp:(v,l,h)=>Math.max(l,Math.min(v,h)), Worker:class{postMessage(m){message=m;}}};
    await vm.runInNewContext(segment('    async function labRunTest()', '    // Export CSV')+'labRunTest()',page);
    assert.equal(message.sample.length,4096+2*message.A);
    assert.equal(message.sample[message.f0+2048],1);
    const worker={postMessage:m=>{response=m;}};
    vm.runInNewContext(readFileSync(new URL('../lab-worker.js',import.meta.url),'utf8'),worker);
    worker.onmessage({data:message});
    assert.equal(response.type,'done');
    assert.ok(response.target[2048]>0 && response.curves.random[0]>0);
    const first=response;
    worker.onmessage({data:message});
    for(const k of ['target','noisy','clean']) assert.deepEqual(response[k],first[k]);
});
