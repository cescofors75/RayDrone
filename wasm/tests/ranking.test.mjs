import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

function fixture(retained) {
    const db = new Map(), module = {};
    let member;
    const fetch = async (_, params) => ({ ok: true, json: async () =>
        JSON.parse(params.body).map(([cmd,key,value,entry]) => {
            let result = 1;
            switch (cmd) {
                case 'SET': db.set(key, value); break;
                case 'GETDEL': result = db.get(key); db.delete(key); break;
                case 'ZADD': member = entry; break;
                case 'ZREVRANGE': result = retained ? [member,member] : []; break;
                case 'ZREMRANGEBYRANK': case 'INCR': case 'EXPIRE': break;
                default: throw Error(cmd);
            }
            return {result};
        }) });
    vm.runInNewContext(readFileSync(new URL('../api/leaderboard.js', import.meta.url),'utf8'), {
        module, require:createRequire(import.meta.url), Buffer, URL, fetch,
        process:{env:{KV_REST_API_URL:'https://test.invalid', KV_REST_API_TOKEN:'test'}}
    });
    return async (method,body,query) => {
        const res = {setHeader(){},status(code){this.code=code;return this;},json(x){this.data=x;}};
        await module.exports({method,body,query,headers:{host:'test.invalid',origin:'https://test.invalid'}},res);
        return res;
    };
}

for (const retained of [true,false]) test('rank after deduplication and trimming, retained='+retained,async()=>{
    const call=fixture(retained);
    const {token}=(await call('GET',null,{start:'1'})).data;
    const body={token,score:9000,level:1,nick:'TEST'};
    const saved=await call('POST',body);
    assert.equal(saved.code,200);
    assert.equal(saved.data.pos,retained ? 3 : null);
    const {top}=(await call('GET')).data;
    assert.equal(saved.data.total,top.length);
    assert.equal(top.findIndex(x=>x.n==='TEST'),retained ? 2 : -1);
    assert.equal((await call('POST',body)).code,409);
});
