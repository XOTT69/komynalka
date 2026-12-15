import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {adminTotpCounter,decodeAdminTotpSecret} from '../admin-totp.js';
import worker from '../worker.js';
import {environment} from './helpers.mjs';

const testSecret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

function codeAt(counter){
  const bytes=Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(counter));
  const mac=createHmac('sha1','12345678901234567890').update(bytes).digest();
  return String(((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000)).padStart(6,'0');
}

test('admin authenticator accepts the RFC 6238 vector and bounded clock drift',async()=>{
  const key=decodeAdminTotpSecret(testSecret);
  assert.equal(Buffer.from(key).toString(),'12345678901234567890');
  assert.equal(await adminTotpCounter(key,'287082',59000),1);
  assert.equal(await adminTotpCounter(key,'287082',61000),1);
  assert.equal(await adminTotpCounter(key,'287082',90000),null);
  assert.equal(await adminTotpCounter(key,287082,59000),null);
  assert.equal(decodeAdminTotpSecret('A1'),null);
});

test('enabling admin MFA invalidates existing password-only sessions and accepts a code once across devices',async()=>{
  const {env}=environment();
  const post=async(body,ip='192.0.2.1')=>{
    const response=await worker.fetch(new Request('https://example.test/',{method:'POST',
      headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify(body)}),env);
    return {status:response.status,...await response.json()};
  };
  const login={action:'admin_login',pass:env.ADMIN_PASS};
  const original=await post(login);
  assert.equal(original.status,200);
  env.ADMIN_TOTP_REQUIRED='true';
  assert.equal((await post(login)).error,'ADMIN_TOTP_NOT_CONFIGURED');
  env.ADMIN_TOTP_SECRET=testSecret;
  assert.equal((await post({action:'admin_health',adminToken:original.token})).status,401);
  const missing=await post(login);
  assert.equal(missing.error,'ADMIN_TOTP_REQUIRED');
  assert.equal(missing.token,undefined);
  const code=codeAt(Math.floor(Date.now()/30000));
  assert.equal((await post({...login,pass:'wrong',otp:code})).error,'WRONG_PASSWORD');
  const outcomes=await Promise.all(['192.0.2.2','192.0.2.3'].map(ip=>post({...login,otp:code},ip)));
  assert.deepEqual(outcomes.map(result=>result.status).sort(),[200,403]);
  const adminToken=outcomes.find(result=>result.status===200).token;
  assert.equal((await post({action:'admin_health',adminToken})).status,200);
  env.ADMIN_TOTP_SECRET='A'.repeat(32);
  assert.equal((await post({action:'admin_health',adminToken})).status,401);
});
