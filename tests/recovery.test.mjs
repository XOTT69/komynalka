import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../worker.js';
import {environment,legacyAccount} from './helpers.mjs';

test('recovery code resets a forgotten password once, revokes sessions and stays private',async()=>{
  const hash=createHash('sha256').update('old-password-1').digest('hex');
  const {env,values,stores}=environment({anna:legacyAccount(hash)});
  let n=0;
  const call=async(body,token)=>{
    const response=await worker.fetch(new Request('https://api.test/',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':`10.0.0.${++n}`,...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)}),env);
    return {status:response.status,...await response.json()};
  };
  const login=await call({action:'auth_login',login:'anna',password:'old-password-1'});
  assert.equal((await call({action:'recovery_create',password:'wrong-pass'},login.sessionToken)).status,403);
  const {code}=await call({action:'recovery_create',password:'old-password-1'},login.sessionToken);
  assert.match(code,/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  assert.ok(!String(values.get('anna')).includes(code.replaceAll('-','')));
  assert.match(stores.get('anna').get('recovery-hash'),/^[a-f0-9]{64}$/);
  const before=stores.get('anna').get('account').value.addresses;
  assert.equal((await call({action:'session_list'},login.sessionToken)).status,200);
  assert.equal((await call({action:'recover_password',login:'anna',code:'AAAA-AAAA-AAAA-AAAA',newPass:'new-password-2'})).status,403);
  const attempts=await Promise.all(['Anna','anna'].map(login=>call({action:'recover_password',login,code:code.toLowerCase(),newPass:'new-password-2'})));
  assert.deepEqual(attempts.map(result=>result.status).sort(),[200,403]);
  assert.deepEqual(stores.get('anna').get('account').value.addresses,before);
  assert.equal((await call({action:'recover_password',login:'anna',code,newPass:'third-password-3'})).status,403);
  assert.notEqual((await call({action:'session_list'},login.sessionToken)).status,200);
  assert.equal((await call({action:'auth_login',login:'anna',password:'old-password-1'})).status,403);
  assert.equal((await call({action:'auth_login',login:'anna',password:'new-password-2'})).success,true);
});
