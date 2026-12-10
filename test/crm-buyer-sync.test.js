import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import handler,{sendBuyerSync,CRM_BUYER_SYNC_URL,isDailyBuyerSyncTime} from '../api/crm-buyer-sync.js';
import {signLaunchpadCrmRequest} from '../api/_crm.js';

test('background buyer sync sends a signed trigger without exposing the bridge credential',async()=>{
 const token={manufacturer_id:'11111111-1111-4111-8111-111111111111',token_hash:crypto.createHash('sha256').update('example-token').digest('hex')};
 await sendBuyerSync(token,{fetcher:async(url,options)=>{assert.equal(url,CRM_BUYER_SYNC_URL);assert.equal(options.headers['x-l36-crm-signature'],`v1=${signLaunchpadCrmRequest(token.token_hash,options.headers['x-l36-crm-timestamp'],options.headers['x-l36-crm-request-id'],options.body)}`);assert.equal(JSON.stringify(options).includes(token.token_hash),false);assert.equal(JSON.parse(options.body).action,'refresh_accounts_and_buyers');return new Response('{}',{status:200})}});
});
test('unconnected credentials are skipped and failed syncs are surfaced for retry',async()=>{
 const token={manufacturer_id:'tenant',token_hash:'hash'};
 assert.deepEqual(await sendBuyerSync(token,{fetcher:async()=>new Response('{}',{status:401})}),{connected:false});
 await assert.rejects(sendBuyerSync(token,{fetcher:async()=>new Response('{}',{status:502})}),/HTTP 502/);
});
test('unauthenticated scheduler calls cannot access the database',async()=>{
 const old=process.env.CRON_SECRET;process.env.CRON_SECRET='test-cron-secret';
 const res={setHeader(){},status(code){this.code=code;return this},json(value){this.value=value;return this}};
 try{await handler({method:'GET',headers:{}},res);assert.equal(res.code,401)}finally{if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old}
});

test('daily schedule stays at 8am Eastern across daylight saving time',()=>{assert.equal(isDailyBuyerSyncTime(new Date('2026-12-09T13:00:00Z')),true);assert.equal(isDailyBuyerSyncTime(new Date('2026-07-09T12:00:00Z')),true);assert.equal(isDailyBuyerSyncTime(new Date('2026-12-09T12:00:00Z')),false);assert.equal(isDailyBuyerSyncTime(new Date('2026-07-09T13:00:00Z')),false)});
