import test from 'node:test';
import assert from 'node:assert/strict';
import {engine, processor} from './helpers.mjs';

const rates = [8000, 22050, 44100, 48000, 88200, 96000, 192000, 384000];
for (const sr of rates) for (const frames of [1, 17, 64, 127, 128, 255, 256]) {
    test(`stereo B under automation at ${sr} Hz, ${frames} frames`, () => {
        const {ex,f32} = engine({sr});
        const left = f32(ex.out_l_ptr(),frames), right = f32(ex.out_r_ptr(),frames);
        ex.seed(731);
        ex.set_ray_population(256);
        for (let b=0;b<38;b++) {
            ex.set_mode(b%3);
            ex.set_material(b%5,b/38);
            ex.set_pitch([.5,1,2][b%3]);
            ex.set_filter((b+1)*sr/80,b/40);
            if (b===9 || b===27) ex.set_direct(1,b===9 ? -1 : 100);
            if (b===13 || b===30) ex.set_direct(0,0);
            ex.process(frames);
            for (const ch of [left,right]) assert.ok(ch.every(x=>Number.isFinite(x) && Math.abs(x)<=.701));
            assert.ok(ex.active_voices()<=36 && ex.simulated_rays()<=256);
            assert.ok(Number.isFinite(ex.out_level()));
        }
    });
}

for (const sr of rates) for (const rate of [1,73,400]) {
    test(`exact SDK rate ${rate}/s across uneven blocks at ${sr} Hz`, () => {
        const {ex} = engine({sr});
        ex.set_fx(0,0,0,0);
        ex.set_params(.5,.2,80,rate,.1,.7);
        let done=0;
        for(let i=0;done<sr;i++) {
            const n=Math.min(sr-done,[17,128,255,41,256][i%5]);
            ex.process(n);
            done+=n;
            assert.equal(ex.spawn_count(),Math.floor(rate*done/sr));
        }
    });
}

for (const length of [0,1,2,3,7,511,512,513,4096]) {
    test(`Lab zero padding and edge taps, length ${length}`, () => {
        const {ex,f32} = engine();
        const sample = f32(ex.sample_ptr(),length);
        for (let i=0;i<length;i++) sample[i]=((i%11)-5)/8;
        ex.set_sample(length,48000);
        const D=ex.lab_grain(), win=f32(ex.lab_win_ptr(),D), target=f32(ex.lab_target_ptr(),D);
        for (const focus of [-2147483648,-4095,-1,0,length-1,length,length+10,2147483647]) {
            const A=4;
            ex.lab_target(focus,A);
            for (let m=0;m<D;m++) {
                let sum=0;
                for(let k=1-A;k<A;k++) sum+=(sample[focus+k+m]??0)*(A-Math.abs(k))/(A*A);
                assert.ok(Math.abs(target[m]-sum*win[m])<1e-7);
            }
            ex.lab_imp_build(focus,A);
            for (let method=0;method<5;method++) {
                ex.lab_estimate(focus,A,16,method,123);
                assert.ok(Number.isFinite(ex.lab_rms()));
            }
        }
    });
}

for (const n of [36,37,2000,8000]) test(`selector and recycling at ${n} candidates`,()=>{
    const {ex}=engine();
    ex.set_ray_population(n);
    ex.set_ray_update_hz(1000);
    ex.set_cloud(.3,.15,9,1,.3,1);
    ex.set_fx(.1,6,1,0);
    for(let i=0;i<120;i++) {
        ex.process(128);
        assert.equal(ex.simulated_rays(),n);
        assert.equal(ex.active_voices(),36);
        assert.equal(ex.top36_entries(),ex.top36_exits());
        assert.ok(ex.top36_retention()>=0 && ex.top36_retention()<=1);
    }
    ex.set_cloud(.3,.15,9,0,.3,1);
    for(let i=0;i<150;i++) ex.process(128);
    assert.equal(ex.simulated_rays(),0);
    assert.equal(ex.active_voices(),0);
});

function ready(sr=48000) {
    const p=processor(sr);
    p.handleMsg({type:'sample',data:new Float32Array(sr),sampleRate:sr});
    p.handleMsg({type:'params',grainRate:200,grainMs:150,focus:.5,aperture:.1,gain:.3,master:1});
    return p;
}
test('empty callbacks preserve counters and recording state',()=>{
    const p=ready();
    p.handleMsg({type:'record',on:1});
    for(const output of [[],[[]],[[new Float32Array(0)]]]) assert.equal(p.process([],output),true);
    assert.equal(p.recFrames,0);
    assert.equal(p.blockCount,0);
});
test('diagnostics use elapsed frames for variable quanta and reuse views',()=>{
    const p=ready(), initial=p.offsets;
    let frames=0;
    for(let i=0;i<16;i++){
        const count=i%2 ? 257 : 63;
        frames+=count;
        p.process([],[[new Float32Array(count)]]);
    }
    assert.equal(p.offsets,initial);
    const expected=p.ex.spawn_count()*48000/frames*.2;
    assert.ok(Math.abs(p.messages.at(-1).perf.spawnsPerSec-expected)<1e-8);
    p.mem.grow(1);
    p.process([],[[new Float32Array(128)]]);
    assert.notEqual(p.offsets,initial);
    assert.equal(p.offsets.buffer,p.mem.buffer);
});
for (const left of [1,7,128,377]) test(`five-minute limit with ${left} frames remaining`,()=>{
    const p=ready(8000);
    p.handleMsg({type:'record',on:1});
    p.recFrames=8000*300-left;
    p.recWrite=8000-left;
    p.handleMsg({type:'record',on:1});
    p.process([],[[new Float32Array(512),new Float32Array(512)]]);
    p.handleMsg({type:'record',on:0});
    assert.equal(p.recFrames,8000*300);
    assert.equal(p.recOn,false);
    const data=p.messages.filter(m=>m.type==='recdata');
    assert.equal(data.length,1);
    assert.ok(data[0].done && data[0].limited);
    assert.equal(data[0].l.length,8000);
    assert.equal(data[0].r.length,8000);
});
