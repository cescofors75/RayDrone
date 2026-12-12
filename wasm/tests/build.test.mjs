import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve, dirname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
test('WASM builds from an isolated source checkout with no external core',()=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const build=resolve(root,'.build');mkdirSync(build,{recursive:true});
  const dir=mkdtempSync(join(build,'clean-checkout-'));
  try {
    cpSync(join(root,'../core/src'),join(dir,'core','src'),{recursive:true});
    const wasm = join(dir,'wasm');
    mkdirSync(wasm);
    for(const file of ['raydrone.rs','build.ps1','build.sh'])cpSync(file,join(wasm,file),{recursive:true});
    const command=process.platform==='win32'?'powershell.exe':'bash';
    const args=process.platform==='win32'?['-NoProfile','-ExecutionPolicy','Bypass','-File','build.ps1']:['build.sh'];
    const result=spawnSync(command,args,{cwd:wasm,encoding:'utf8',timeout:120000});
    assert.equal(result.status,0,String(result.error||result.stderr));
    const ex=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(wasm,'raydrone.wasm'))),{}).exports;
    assert.equal(ex.ray_population(),2000);assert.equal(ex.block_capacity(),256);
  } finally {
    if(dirname(dir)!==build||!basename(dir).startsWith('clean-checkout-'))throw Error('unsafe temporary path');
    rmSync(dir,{recursive:true,force:true});
  }
});
