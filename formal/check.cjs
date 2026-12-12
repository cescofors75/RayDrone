function checkQuantiles(offset) {
  for (const a of [...Array.from({length:64}, (_,i) => i+1), 960, 6600]) {
    let count = 0;
    for (let k = 1-a; k < a; k++) {
      const size = a-Math.abs(k);
      for (const rank of [count, count+size-1])
        assert.equal(offset((rank+0.5)/(a*a), a), k);
      count += size;
    }
    assert.equal(count, a*a);
    assert.equal(offset(0, a), 1-a);
    assert.equal(offset(1, a), a-1);
  }
}
// Run from the repository root after bash wasm/build.sh.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

for (const file of ['wasm/index.html', 'rta.html']) {
  const html = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  for (const block of html.matchAll(/<script>([\s\S]*?)<\/script>/g))
    vm.compileFunction(block[1]);

  // Run the functions from the actual pages without a DOM or audio device.
  if (file.startsWith('wasm')) continue; // exercised via WASM below
  const target = 'computeLabTarget';
  const names = [target, 'labOffset', 'labEstimate', 'getLabHann', 'srcSample', 'sampleU'];
  const defs = names.map(name => {
    const start = html.indexOf('    function ' + name + '(');
    const end = html.indexOf('\n    }', start);
    assert(start >= 0 && end > start, name);
    return html.slice(start, end + 6);
  });
  defs.push(...html.split('\n').filter(line =>
    /^    const (labS|labFract|LAB_GOLDEN|fract|GOLDEN) =/.test(line)));
  const input = new Float32Array(4096);
  input[2048] = 1;
  const ctx = { sampleData: input, sourceSamples: input, LAB_GRAIN: 4096, labHann: null };
  vm.runInNewContext(defs.join('\n') + '\nMath.random = () => 0.5;', ctx);
  for (const a of [1, 2, 3, 4, 8, 17]) {
    const ref = ctx[target](0, a);
    const est = ctx.labEstimate(0, a, a*a, 'stratified', null);
    for (let i = 0; i < 4096; i++) {
      const expected = ctx.labHann[i] * Math.max(0, a-Math.abs(i-2048)) / (a*a);
      assert(Math.abs(ref[i]-expected) < 1e-7);
      assert(Math.abs(est[i]-expected) < 1e-7);
    }
  }
  checkQuantiles(ctx.labOffset);
  console.log(file, 'OK: 6 impulses, 66 CDF apertures');
}
if (process.argv.includes('--js-only')) process.exit(0);

const wasmBytes = fs.readFileSync('wasm/raydrone.wasm');
const ex = new WebAssembly.Instance(new WebAssembly.Module(wasmBytes)).exports;
checkQuantiles(ex.lab_quantile);
const D = ex.lab_grain();
const view = ptr => new Float32Array(ex.memory.buffer, ptr, D);
const sample = view(ex.sample_ptr());
sample[2048] = 1;
ex.set_sample(D, 48000);
const win = view(ex.lab_win_ptr());
for (let i=0; i<D; i++) win[i] = 0.5*(1-Math.cos(2*Math.PI*i/(D-1)));
let runs = 0;
for (const a of [1,2,3,4,8,17]) {
  ex.lab_target(0,a);
  assert(Math.abs(view(ex.lab_target_ptr())[2048]-win[2048]/a)<1e-7);
  for (const seed of [1,42,100,999]) {
    for (const method of a === 1 ? [0,1,2] : [1]) {
      ex.lab_estimate(0,a,a===1?64:a*a,method,seed);
      assert(ex.lab_rms()<1e-9);
      runs++;
    }
  }
}
console.log('WASM OK:', runs, 'impulse tests, RMS < 1e-9');

// Exercise the actual Worker and independently aggregate its trials.
for (let i=0; i<D; i++) sample[i] = Math.sin(i*0.3) * (i%23)/23;
ex.set_sample(D, 48000);
const methods = ['random','stratified','qmc','importance','reverse'].map((k,id)=>({k,id}));
const data = { type:'run', wasmBytes, sample, sampleRate:48000, f0:0, A:7,
  Ns:[1,16], methods, trials:4, seed:1234 };
let result;
const ctx = {postMessage: msg => { result=msg; }};
vm.runInNewContext(fs.readFileSync('wasm/lab-worker.js','utf8'),ctx);
ctx.onmessage({data});
assert.equal(result.type,'done',result.message);
const first = result.curves;
ctx.onmessage({data});
assert.deepEqual(result.curves, first);
ex.lab_target(data.f0,data.A);
ex.lab_imp_build(data.f0,data.A);
for (const {k,id} of methods) {
  for (const [idx,N] of data.Ns.entries()) {
    let sum = 0;
    for (let t=1; t<=data.trials; t++) {
      const sd = ((data.seed ^ Math.imul(N,2654435761) ^ (id<<26)) + Math.imul(t,1013904223)) >>> 0;
      ex.lab_estimate(data.f0,data.A,N,id,sd);
      sum += ex.lab_rms() ** 2;
    }
    assert(Number.isFinite(sum));
    assert.equal(first[k][idx], Math.sqrt(sum/data.trials));
  }
}
console.log('Worker OK: 5 methods, pooled RMS, reproducible seed');
