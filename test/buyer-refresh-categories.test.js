import assert from 'node:assert/strict';
import test from 'node:test';
import { buyerCategoryFromTitle } from '../api/_buyer-relationships.js';
import { normalizeApolloPeople } from '../api/_buyer-enrichment.js';
import { normalizeOpenAIResearch } from '../api/_openai-research.js';

test('category titles retain the named scope without turning generic roles into category claims',()=>{
  assert.equal(buyerCategoryFromTitle('Senior Merchant, Consumer Electronics'),'Consumer Electronics');
  assert.equal(buyerCategoryFromTitle('Audio Category Manager'),'Audio');
  assert.equal(buyerCategoryFromTitle('Category Manager (Pet and Baby)'),'Pet and Baby');
  assert.equal(buyerCategoryFromTitle('DMM – Small Appliances'),'Small Appliances');
  for(const title of ['Senior Buyer','VP Merchandising','Category Manager','Category Director, Global','Buyer, Example Retailer','Former Grocery Buyer','Strategic Sourcing Buyer','Online Senior Buyer','Assistant to the Buyer']){
    assert.equal(buyerCategoryFromTitle(title,'Example Retailer'),'',title);
  }
});

test('Apollo discovery returns title-based category evidence for review',()=>{
  const organization={name:'Example Retailer'};
  const [explicit,generic]=normalizeApolloPeople({people:[
    {id:'1',name:'Example Buyer',title:'Senior Buyer – Grocery',organization},
    {id:'2',name:'Example Merchant',title:'Senior Merchant',organization}
  ]});
  assert.equal(explicit.category_scope,'Grocery');
  assert.equal(explicit.category_verification_status,'PROBABLE');
  assert.equal(explicit.category_evidence_url,'https://app.apollo.io/#/people/1');
  assert.equal(explicit.category_evidence_quote,'Senior Buyer – Grocery');
  assert.equal(generic.category_scope,undefined);
});

test('cited category titles are probable and structured evidence wins for the same buyer',()=>{
  const identityUrl='https://retailer.example/leadership';
  const categoryUrl='https://trade.example/grocery-buyer';
  const candidate={
    name:'Example Buyer',title:'Senior Buyer – Grocery',account:'Example Retailer',
    source_url:identityUrl,evidence_quote:'Example Buyer, Senior Buyer – Grocery',
    identity_confidence:90,category_scope:''
  };
  const linkedinUrl='https://www.linkedin.com/in/example-buyer';
  const payloadFor=buyer_candidates=>({output:[
    {type:'web_search_call',action:{sources:[{url:identityUrl},{url:categoryUrl},{url:linkedinUrl}]}},
    {type:'message',content:[{type:'output_text',text:JSON.stringify({status:'FOUND',buyer_candidates})}]}
  ]});
  const expected={account:'Example Retailer',category:'Grocery'};
  const titleOnly=normalizeOpenAIResearch(payloadFor([candidate]),expected);
  assert.equal(titleOnly.people[0].category_scope,'Grocery');
  assert.equal(titleOnly.people[0].category_verification_status,'PROBABLE');
  assert.equal(titleOnly.category_owner_status,'NOT_CONFIRMED');
  const uncitedTitle=normalizeOpenAIResearch(payloadFor([{...candidate,evidence_quote:'Example Buyer is on the merchandising team.'}]),expected);
  assert.equal(uncitedTitle.people[0].category_verification_status,'UNCONFIRMED');
  const wrongEmployer=normalizeOpenAIResearch(payloadFor([{...candidate,current_employer:'Different Retailer'}]),expected);
  assert.equal(wrongEmployer.people[0].category_verification_status,'UNCONFIRMED');
  const detailedCategory={
    ...candidate,category_scope:'Fresh Grocery',category_evidence_url:categoryUrl,
    category_evidence_quote:'Example Buyer leads buying for fresh grocery.',
    category_confidence:88,category_verification_status:'VERIFIED'
  };
  const profileOnly=normalizeOpenAIResearch(payloadFor([{...detailedCategory,category_evidence_url:linkedinUrl}]),expected);
  assert.equal(profileOnly.people[0].category_verification_status,'PROBABLE');
  assert.equal(profileOnly.category_owner_status,'NOT_CONFIRMED');
  const structured=normalizeOpenAIResearch(payloadFor([candidate,detailedCategory]),expected);
  assert.equal(structured.people.length,1);
  assert.equal(structured.people[0].category_scope,'Fresh Grocery');
  assert.equal(structured.category_owner_status,'CONFIRMED');
});
