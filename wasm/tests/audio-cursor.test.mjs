import test from 'node:test';
import assert from 'node:assert/strict';
import { engine, processor } from './helpers.mjs';

function left({ex,f32}, frames) {
  const pcm = new Float32Array(frames);
  const buffer = f32(ex.out_l_ptr(), 128);
  for (let i=0; i<frames; i+=128) {
    const n=Math.min(128, frames-i);
    ex.process(n);
    pcm.set(buffer.subarray(0,n), i);
  }
  assert(pcm.every(Number.isFinite));
  return pcm;
}

function longTone(e) {
  const samples = e.f32(e.ex.sample_ptr(), 125 * e.sr);
  for (let i=0; i<samples.length; ++i) samples[i]=.5*Math.cos(2*Math.PI*440*i/e.sr);
  e.ex.set_sample(samples.length, e.sr);
}

test('direct pitch is stable at both ends of a long file, including quarter speed', () => {
  const e=engine();
  longTone(e);
  for (const semitones of [-24,1,7]) {
    const rate=2**(semitones/12);
    e.ex.set_pitch(rate);
    for (const offset of [0,100]) {
      e.ex.set_direct(1,offset);
      const x=left(e,e.sr).subarray(e.sr/2);
      const crossings=[];
      for(let i=1;i<x.length;i++)
        if(x[i-1]<0 && x[i]>=0) crossings.push(i-x[i]/(x[i]-x[i-1]));
      const hz=(crossings.length-1)*e.sr/(crossings.at(-1)-crossings[0]);
      assert(Math.abs(hz-440*rate)<.01, JSON.stringify({offset,semitones,hz}));
    }
  }
});

test('MIDI 63 keeps the granular cloud around the transposed frequency at 100 s', () => {
  const e=engine();
  longTone(e);
  e.ex.seed(0x9e3779b9);
  e.ex.set_mode(1);
  e.ex.set_material(0,1);
  e.ex.set_space(0,0);
  e.f32(e.ex.keys_ptr(),1)[0]=2**(3/12);
  e.ex.set_keys(1);
  e.ex.set_cloud(100,.17,140,1,7.5/Math.sqrt(270*.14),.62);
  left(e,12800);
  const x=left(e,e.sr);
  // Compare bands, not an exact peak: individual grains are detuned.
  const power=hz=>{
    const a=2*Math.cos(2*Math.PI*hz/e.sr);
    let b=0,c=0;
    for(const v of x) [c,b]=[b,v+a*b-c];
    return b*b+c*c-a*b*c;
  };
  const band=hz=>Array.from({length:31},(_,i)=>power(hz+i-15)).reduce((a,b)=>a+b);
  assert(band(523)>10*band(440));
});

test('Smart maps late energy without wrapping a 32-bit bin product', () => {
  const {ex,sr,f32}=engine();
  for(const [len,t] of [[2**22-1,79],[2**22+1,79],[125*sr,100],[ex.sample_capacity(),158]]) {
    const s=f32(ex.sample_ptr(),len);
    s.fill(0);
    s.fill(.5,t*sr,(t+5)*sr);
    ex.set_sample(len,sr);
    ex.set_mode(0);
    ex.set_smart(1);
    ex.set_ray_population(512);
    ex.set_cloud(t,5,100,1,.25,.5);
    ex.seed(736);
    ex.process(1);
    const hits=f32(ex.slog_ptr(),512).filter(x=>x>=t && x<t+5).length;
    assert(hits>450,JSON.stringify({len,t,hits}));
  }
});

test('1.8 s stereo delay at all supported rate extremes', () => {
  const e=engine();
  for (const sr of [8000,44100,48000,96000,192000,384000]) {
    const s=e.f32(e.ex.sample_ptr(),sr*2);
    s.fill(0);s[0]=.5;
    e.ex.set_output_sample_rate(sr);
    e.ex.set_sample(s.length,sr);
    e.ex.set_effects(1,1.8,0,0,0,0);
    e.ex.set_direct(1,0);
    const target=Math.round(1.8*sr);
    // The filter changes peak level across rates. Verify the first arrival.
    const arrival=[-1,-1];
    const channels=[e.ex.out_l_ptr(),e.ex.out_r_ptr()].map(ptr=>e.f32(ptr,128));
    for(let i=0;i<=target;i+=128) {
      e.ex.process(128);
      for (let k=0;k<channels.length;k++) {
        const j=channels[k].findIndex(x=>Math.abs(x)>1e-4);
        if (j>=0 && arrival[k]<0) arrival[k]=i+j;
      }
    }
    assert.deepEqual(arrival,[target,target], String(sr));
  }
});

test('a volume change ramps across blocks and a repeated target does not restart it', () => {
  for (const direct of [false,true]) {
    const e=engine({frequency:110});
    const gain=x=>e.ex.set_cloud(.75,.17,140,1,7.5/Math.sqrt(270*.14),x);
    gain(1);
    if (direct) e.ex.set_direct(1,.001);
    const x=left(e,128*300);
    gain(0);
    const next=left(e,128);
    assert(Math.abs(next[0]-x.at(-1))<.035);
    assert(next.some(x=>Math.abs(x)>.01));
    gain(0);
    const tail=left(e,12000);
    assert(tail.slice(-128).every(x=>Math.abs(x)<1e-5));
    gain(1);
    const up=left(e,128);
    assert(Math.abs(up[0])<.01);
    gain(.4);
    assert(left(e,128).some(x=>Math.abs(x)>.01));
  }
});

test('post-FX transport fades the stereo output and recorded WAV together', () => {
  const p=processor(48000);
  const out=[[new Float32Array(128),new Float32Array(128)]];
  const sample=Float32Array.from({length:48000},(_,i)=>.3*Math.sin(.07*i));
  p.handleMsg({type:'sample',data:sample,sampleRate:48000});
  p.handleMsg({type:'direct',on:1,offsetSec:0});
  const play=playing=>p.handleMsg({type:'params',playing,grainRate:0,gain:.3,master:1});
  play(true);
  p.handleMsg({type:'record',on:true});
  p.process([],out);
  play(false);
  p.process([],out);
  assert(out[0][0].some(x=>Math.abs(x)>.01));
  for (let i=0;i<20;i++) p.process([],out);
  for (const channel of [...out[0],p.recL,p.recR]) {
    const block=channel.length===128?channel:channel.subarray(p.recWrite-128,p.recWrite);
    assert(block.every(x=>x===0));
  }
  play(true);
  p.process([],out);
  assert(out[0][0].some(x=>Math.abs(x)>.01));
});
