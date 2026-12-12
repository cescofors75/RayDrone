// Worker del Convergence Lab: instancia su PROPIA copia del motor (raydrone.wasm)
// y mide la convergencia del estimador offline de un grano fijo.
// Semillas deterministas por (método, N, tirada) → curvas reproducibles bit a bit.
// Corre fuera del hilo principal: la UI no se congela.

onmessage = (e) => {
    const d = e.data;
    if (d.type !== 'run') return;
    try {
        const mod = new WebAssembly.Module(d.wasmBytes);
        const inst = new WebAssembly.Instance(mod, {});
        const ex = inst.exports;
        const mem = ex.memory;

        // La página envía solo la ventana que interviene en la integral.
        const cap = ex.sample_capacity();
        const len = d.sample.length;
        if (len > cap) throw Error('Ventana fuera de capacidad');
        new Float32Array(mem.buffer, ex.sample_ptr(), len).set(d.sample.subarray(0, len));
        ex.set_sample(len, d.sampleRate);

        // Ventana Hann del grano del lab (el wasm no tiene cos en no_std)
        const D = ex.lab_grain();
        const win = new Float32Array(mem.buffer, ex.lab_win_ptr(), D);
        for (let n = 0; n < D; n++) win[n] = 0.5 * (1 - Math.cos(2 * Math.PI * n / (D - 1)));

        const A = Math.min(d.A, ex.lab_max_a());
        ex.lab_target(d.f0, A);
        ex.lab_imp_build(d.f0, A);

        const curves = {};
        let done = 0;
        const total = d.methods.length * d.Ns.length;
        for (const m of d.methods) {
            const ys = [];
            for (const N of d.Ns) {
                let acc = 0;
                for (let t = 0; t < d.trials; t++) {
                    // semilla determinista por (método, N, tirada)
                    const sd = ((d.seed ^ Math.imul(N, 2654435761) ^ (m.id << 26)) + Math.imul(t + 1, 1013904223)) >>> 0;
                    ex.lab_estimate(d.f0, A, N, m.id, sd);
                    acc += ex.lab_rms() ** 2;
                }
                ys.push(Math.sqrt(acc / d.trials));
                postMessage({ type: 'progress', done: ++done, total });
            }
            curves[m.k] = ys;
        }

        // Compare the first random trial at both sizes using the measured engine.
        const target = new Float32Array(mem.buffer, ex.lab_target_ptr(), D).slice();
        function trial(N) {
            const seed = ((d.seed ^ Math.imul(N, 2654435761)) + 1013904223) >>> 0;
            ex.lab_estimate(d.f0, A, N, 0, seed);
            return Float32Array.from(new Float64Array(mem.buffer, ex.lab_estimate_ptr(), D));
        }
        const noisy = trial(4), clean = trial(256);
        postMessage({ type: 'done', curves, target, noisy, clean },
            [target.buffer, noisy.buffer, clean.buffer]);
    } catch (err) {
        postMessage({ type: 'error', message: String((err && err.message) || err) });
    }
};
