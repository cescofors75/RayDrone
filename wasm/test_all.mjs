import { spawnSync } from 'node:child_process';
import { readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
function run(command, args) {
    console.log('Running', command, ...args);
    const result = spawnSync(command, args, {stdio:'inherit', timeout:180000, killSignal:'SIGKILL'});
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(`${command} failed (${result.signal ?? result.status})`);
}
mkdirSync('.build',{recursive:true});
const flags=['--edition','2021','--target','wasm32-unknown-unknown','-O','-C','panic=abort','-C','lto=fat'];
run('rustc',[...flags,'--crate-name','raydrone_core','--crate-type=lib','../core/src/lib.rs','-o','.build/libraydrone_core.rlib']);
run('rustc',[...flags,'--extern','raydrone_core=.build/libraydrone_core.rlib','--crate-type=cdylib','raydrone.rs','-o','raydrone.wasm']);
run('rustc',[...flags,'--extern','raydrone_core=.build/libraydrone_core.rlib','--crate-type=cdylib','tests/core_bridge.rs','-o','.build/core-tests.wasm']);
for(const file of ['test_engine.mjs','test_acoustic.mjs','test_raytrace_buffer.mjs'])run(process.execPath,[file]);
run(process.execPath,['--test','--test-concurrency=2','--test-timeout=90000',...readdirSync('tests').filter(f=>f.endsWith('.test.mjs')).sort().map(f=>'tests/'+f)]);
