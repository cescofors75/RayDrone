// Run from the repository root with Node 24. Optional first argument = reference WASM.
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';

const files = [...process.argv.slice(2), 'wasm/raydrone.wasm'];
function init(file) {
    const bytes = readFileSync(file);
    const ex = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    const view = (p,n) => new Float32Array(ex.memory.buffer,p,n);
    const input = view(ex.sample_ptr(),96000);
    for (let i=0;i<input.length;i++) input[i] = Math.sin(i*.031+i*i*1e-7)*.6;
    ex.set_output_sample_rate(48000);
    ex.set_sample(input.length,48000);
    for (const [ptr,len] of [[ex.window_ptr(),ex.window_capacity()],[ex.lab_win_ptr(),ex.lab_grain()]]) {
        const w = view(ptr,len);
        for (let i=0;i<len;i++) w[i] = .5-.5*Math.cos(2*Math.PI*i/(len-1));
    }
    ex.set_mode(1);
    ex.set_cloud(.75,.1,150,1,.3,.5);
    ex.seed(123456);
    return {ex,view};
}
const engines = files.map(init);
function live({ex,view},population) {
    ex.set_ray_population(population);
    const l=view(ex.out_l_ptr(),128), r=view(ex.out_r_ptr(),128);
    const pcm = new Float32Array(2*128*750);
    const times=[];
    for (let i=0;i<850;i++) {
        const t=performance.now();
        ex.process(128);
        const ms=performance.now()-t;
        if (i<100) continue;
        times.push(ms);
        pcm.set(l,256*(i-100));
        pcm.set(r,256*(i-100)+128);
    }
    assert.ok(pcm.every(Number.isFinite) && pcm.some(x=>Math.abs(x)>.001));
    return {times,data:pcm};
}
function lab({ex}) {
    const times=[], data=[];
    ex.lab_target(20000,4123);
    ex.lab_imp_build(20000,4123);
    for (let t=0;t<3;t++) {
        const start=performance.now();
        for (let m=0;m<5;m++) {
            ex.lab_estimate(20000,4123,2048,m,123456+t);
            data.push(ex.lab_rms());
        }
        times.push(performance.now()-start);
    }
    assert.ok(data.every(Number.isFinite));
    return {times,data:Float32Array.from(data)};
}
for (const [label,run] of [['2000 rays',e=>live(e,2000)],['8000 rays',e=>live(e,8000)],['Lab 5x2048',lab]]) {
    const series=files.map(()=>[]);
    for (let round=0;round<5;round++) {
        let reference;
        const order=engines.map((_,i)=>i);
        if (round%2) order.reverse();
        for (const i of order) {
            const {times,data}=run(engines[i]);
            const hash=createHash('sha256').update(data).digest('hex');
            reference ??= hash;
            assert.equal(hash,reference,label+' output changed');
            series[i].push(...times);
        }
    }
    series.forEach((s,i)=>{
        s.sort((a,b)=>a-b);
        const q=p=>s[Math.floor(s.length*p)].toFixed(4);
        console.log(label,files[i],s.length,'measurements (ms), median',q(.5),'p95',q(.95));
    });
}
