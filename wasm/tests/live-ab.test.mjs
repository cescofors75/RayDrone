import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {bytes, html} from './helpers.mjs';

test('only B is available, including for legacy A/B links and messages',()=>{
  let Processor;
  const messages = [];
  vm.runInNewContext(readFileSync(new URL('../processor.js',import.meta.url),'utf8'),{
    AudioWorkletProcessor:class { port={postMessage:msg=>messages.push(msg)}; },
    registerProcessor:(_,cls)=>{Processor=cls;}, sampleRate:48000
  });
  const p=new Processor({processorOptions:{wasmBytes:bytes}});
  const ab=(after,match)=>p.onMsg({type:'liveAB',after,match});
  ab(false,true);
  const input=Float32Array.from({length:48000},(_,i)=>0.18*Math.sin(i*.057)+.11*Math.cos(i*.033));
  const win=Float32Array.from({length:2048},(_,i)=>.5*(1-Math.cos(i*2*Math.PI/2047)));
  p.onMsg({type:'sample',data:input,sampleRate:48000});
  p.onMsg({type:'window',data:win});
  p.onMsg({type:'params',cloud:true,focus:.3,aperture:.1,grainMs:122,grainRate:231,gain:.28,master:1});
  const out=[new Float32Array(128),new Float32Array(128)];
  function run(n) {
    for(let i=0;i<n;i++) {
      p.process([], [out]);
      assert(out[0].every(Number.isFinite));
    }
  }
  assert.doesNotMatch(html, /liveAB|ab-match|id="ab-a"/);
  assert.equal(p.ex.set_live_rms, undefined);
  run(750);
  assert(out[0].some(x=>Math.abs(x)>1e-6));
  const retention=p.ex.top36_mean_retention();
  assert(retention>0.5, 'stable selection: '+retention);
  ab(true,true); run(40); assert(!p.pair);
  p.onMsg({type:'sample',data:new Float32Array(3),sampleRate:44100});run(40);
  assert(!messages.some(m=>m.type==='enginemismatch'));
});
