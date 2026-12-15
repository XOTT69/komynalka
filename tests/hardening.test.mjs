import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPasswordVerifier,passwordPolicy,verifyPassword} from '../password-auth.js';

test('new password uses the production scrypt format',async()=>{
  const verifier=await createPasswordVerifier('довгий-пароль-42');
  assert.equal(verifier.algorithm,'scrypt-v1');
  assert.equal(await verifyPassword('довгий-пароль-42',verifier),true);
});
test('policy blocks common passwords but legacy migration still accepts them',async()=>{
  assert.equal(passwordPolicy('12345678'),'PASSWORD_TOO_WEAK');
  await assert.rejects(createPasswordVerifier('12345678'));
  assert.equal(await verifyPassword('123456',await createPasswordVerifier('123456',{enforcePolicy:false})),true);
});
test('subsidy estimate follows the income-based mandatory percent',async()=>{
  const source=await readFile(new URL('../app.js',import.meta.url),'utf8');
  const code=source.slice(source.indexOf('const SUBSIDY_YEAR'),source.indexOf('function renderSubsidyCalc'));
  const estimate=new Function(code+';return estimateSubsidy;')();
  assert.equal(estimate(10000,1,1600).subsidy,0);
  assert.equal(Math.round(estimate(6418,2,3000).payment),481);
});
