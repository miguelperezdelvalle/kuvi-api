import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID,randomBytes,createCipheriv} from 'node:crypto';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import {prisma} from '../dist/infrastructure/db/prisma.js';
import {historyBackupsRoutes} from '../dist/modules/history-backups/history-backups.routes.js';
if (!process.env.HISTORY_TEST_SCHEMA?.startsWith('kuvi_history_test_') || new URL(process.env.DATABASE_URL).searchParams.get('schema') !== process.env.HISTORY_TEST_SCHEMA) throw Error('Isolated schema required');
const user=(role='patient')=>prisma.user.create({data:{username:randomUUID(),passwordHash:'synthetic',role}});
function envelope(ownerId,vaultId='synthetic-vault') {
 const nonce=randomBytes(12), cipher=createCipheriv('aes-256-gcm',randomBytes(32),nonce);
 const ciphertext=Buffer.concat([cipher.update('Synthetic private manual note'),cipher.final()]);
 return {format:'kuvi-clinical-history-backup',version:1,ownerId,vaultId,salt:randomBytes(32).toString('base64url'),content:{nonce:nonce.toString('base64url'),ciphertext:ciphertext.toString('base64url'),tag:cipher.getAuthTag().toString('base64url')}};
}
async function appFor(options={}) {const app=Fastify();await app.register(jwt,{secret:'synthetic-history-test-key'});await app.register(historyBackupsRoutes,{prefix:'/history-backups',...options});return app;}
const headers=(app,who,extra={})=>({authorization:'Bearer '+app.jwt.sign({sub:who.id}),'content-type':'application/json',...extra});
const path='/history-backups/me';
test('encrypted history backups',async t=>{
 try {
 await t.test('auth and patient role before accepting payloads',async()=>{
  const app=await appFor(),doctor=await user('doctor');
  try {assert.equal((await app.inject(path)).statusCode,401);assert.equal((await app.inject({url:path,headers:headers(app,doctor)})).statusCode,403);assert.equal((await app.inject({method:'POST',url:path+'/a',payload:'bad','headers':{'content-type':'application/json'}})).statusCode,401);}finally{await app.close();}
 });
 await t.test('owner isolation, exact ciphertext roundtrip, immutable retry and conflict',async()=>{
  const app=await appFor(),who=await user(),other=await user(),body=Buffer.from(JSON.stringify(envelope(who.id))),id=randomUUID();
  const put=(bytes)=>app.inject({method:'POST',url:path+'/'+id,headers:headers(app,who),payload:bytes});
  try {
   const replies=await Promise.all([put(body),put(body)]);assert.deepEqual(replies.map(r=>r.statusCode),[200,200]);assert.equal(replies.filter(r=>r.json().created).length,1);
   const saved=replies[0].json();assert.equal(saved.backupId,id);
   assert.equal((await put(JSON.stringify(envelope(who.id)))).statusCode,409);
   const got=await app.inject({url:path+'/'+id,headers:headers(app,who)});assert.ok(got.rawPayload.equals(body));assert.equal(got.headers['cache-control'],'no-store');
   assert.equal(body.includes(Buffer.from('Synthetic private')),false);
   assert.equal((await app.inject({url:path+'/'+id,headers:headers(app,other)})).statusCode,404);
   const page=(await app.inject({url:path,headers:headers(app,who)})).json();assert.equal(page.count,1);assert.deepEqual(Object.keys(page.items[0]).sort(),['backupId','sha256','sizeBytes','createdAt'].sort());
   assert.equal((await app.inject({method:'DELETE',url:path+'/'+id,headers:headers(app,who,{'if-match':'0'.repeat(64)})})).statusCode,409);
   assert.equal((await app.inject({method:'DELETE',url:path+'/'+id,headers:headers(app,who,{'if-match':saved.sha256})})).json().deleted,true);
   assert.equal((await put(JSON.stringify(envelope(who.id,'different-vault')))).statusCode,409);
  }finally{await app.close();}
 });
 await t.test('strict encrypted schema and body limit reject plaintext and keys without echoing',async()=>{
  const app=await appFor(),who=await user();
  try {
   for(const edit of [v=>v.name='Synthetic private',v=>v.secret='secret',v=>v.recoveryCode='secret',v=>v.ownerId='other',v=>v.version=2,v=>v.salt='bad',v=>v.content.ciphertext='***',v=>v.content.nonce='',v=>v.content.text='Synthetic private']) {
    const value=envelope(who.id);edit(value);const response=await app.inject({method:'POST',url:path+'/'+randomUUID(),headers:headers(app,who),payload:JSON.stringify(value)});assert.equal(response.statusCode,400);assert.equal(response.body.includes('Synthetic private'),false);
   }
   assert.equal((await app.inject({method:'POST',url:path+'/large',headers:headers(app,who),payload:'x'.repeat(3*1024*1024+1)})).statusCode,413);
   assert.equal(await prisma.clinicalHistoryBackup.count({where:{userId:who.id}}),0);
  }finally{await app.close();}
 });
 await t.test('concurrent writers obey quota and release upload slots',async()=>{
  const app=await appFor({maxBackups:1}),who=await user();
  try {const replies=await Promise.all([1,2].map(()=>app.inject({method:'POST',url:path+'/'+randomUUID(),headers:headers(app,who),payload:JSON.stringify(envelope(who.id))})));assert.deepEqual(replies.map(r=>r.statusCode).sort(),[200,409]);assert.equal(await prisma.clinicalHistoryBackup.count({where:{userId:who.id}}),1);}finally{await app.close();}
 });
 } finally {await prisma.$disconnect();}
});
