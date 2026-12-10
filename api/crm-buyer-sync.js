import crypto from 'node:crypto';
import {db} from './_db.js';
import {ensureCrmBridgeSchema} from './crm-bridge-token.js';
import {signLaunchpadCrmRequest} from './_crm.js';

export const CRM_BUYER_SYNC_URL='https://crm.launchpad36.com/api/integrations/launchpad36-ai/buyers-sync';
export async function sendBuyerSync(token,{fetcher=fetch,now=Date.now()}={}){
 const timestamp=String(Math.floor(now/1000)),requestId=crypto.randomUUID();
 const body=JSON.stringify({tenant_id:String(token.manufacturer_id),action:'refresh_accounts_and_buyers'});
 const response=await fetcher(CRM_BUYER_SYNC_URL,{method:'POST',headers:{'content-type':'application/json','x-l36-crm-tenant':String(token.manufacturer_id),'x-l36-crm-timestamp':timestamp,'x-l36-crm-request-id':requestId,'x-l36-crm-signature':`v1=${signLaunchpadCrmRequest(token.token_hash,timestamp,requestId,body)}`},body,signal:AbortSignal.timeout(240_000)});
 if(response.status===401||response.status===503)return {connected:false};
 if(!response.ok)throw new Error(`CRM buyer sync returned HTTP ${response.status}`);
 return {connected:true};
}
export function isDailyBuyerSyncTime(now=new Date()){
 return new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',hourCycle:'h23'}).format(now)==='08';
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 const secret=process.env.CRON_SECRET;
 if(!secret)return res.status(503).json({error:'Cron authentication is not configured'});
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 if(req.headers.authorization!==`Bearer ${secret}`)return res.status(401).json({error:'Unauthorized'});
 if(!isDailyBuyerSyncTime())return res.status(200).json({status:'OUTSIDE_DAILY_WINDOW'});
 const sql=db();
 try{
  await ensureCrmBridgeSchema(sql);
  const tokens=await sql`select manufacturer_id,token_hash from crm_bridge_tokens where active=true order by last_used_at desc nulls last,created_at desc limit 100`;
  let connected=0;
  // Only the configured token matches CRM. Old/revoked or unrelated tokens cannot trigger an import.
  for(const token of tokens){const result=await sendBuyerSync(token);if(result.connected){connected++;break}}
  return res.status(200).json({status:connected?'COMPLETE':'AWAITING_CONNECTION',connected});
 }catch(error){console.error('automatic CRM buyer sync failed',{message:String(error?.message||error).slice(0,160)});return res.status(502).json({error:'Automatic CRM buyer sync failed; the next scheduled run will retry'})}
}
