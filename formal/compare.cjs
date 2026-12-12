// CI uses locked B fingerprints. Pass previous.wasm to compare a second build.
const fs = require('node:fs');
const assert = require('node:assert/strict');
function render(path, mode) {
  const e = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path))).exports;
  const view = (p,n) => new Float32Array(e.memory.buffer, p, n);
  const signal = view(e.sample_ptr(), 96000);
  for (let i=0; i<signal.length; i++) signal[i] = Math.sin(i*0.031+i*i*1e-7);
  e.set_sample(signal.length,48000);
  e.set_output_sample_rate(48000);
  const w = view(e.window_ptr(),e.window_capacity());
  for (let i=0; i<w.length; i++) w[i] = 0.5*(1-Math.cos(2*Math.PI*i/(w.length-1)));
  (e.set_cloud || e.set_params)(0.75,0.04,100,80,0.3,0.5);
  e.set_mode(mode);
  e.set_fx(0.1,3,0.5,0.1);
  e.seed(123456);
  const output = new Float32Array(96000);
  for (let i=0; i<48000; i+=128) {
    e.process(128);
    output.set(view(e.out_l_ptr(),128), i);
    output.set(view(e.out_r_ptr(),128), 48000+i);
  }
  assert(output.every(Number.isFinite) && output.some(x=>Math.abs(x)>0.01));
  return Buffer.from(output.buffer);
}
// Generated from Grainray B at aa8f542. Do not refresh implicitly on build.
const expected = [
  'fd83cad71d22483b8e56136a2975f0d7da078a24d91e90ff677629f552e913bd',
  '251a3a1835c2032fa81c9fc7c3c623cc35ab6847db648243af2d5a7d366582d1',
  'ce2d743c1a0f46e628eaef0c616e931ac0f7adea5737847a1bf1589e12c34ecc'
];
for (const mode of [0,1,2]) {
  const pcm = render('wasm/raydrone.wasm',mode);
  assert.equal(require('node:crypto').createHash('sha256').update(pcm).digest('hex'),expected[mode], 'B mode '+mode);
  if (process.argv[2]) assert(render(process.argv[2],mode).equals(pcm));
}
console.log('Live audio OK: 3 modes, 288000 bit-identical sample values');
