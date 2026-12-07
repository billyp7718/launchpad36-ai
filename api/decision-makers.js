import { resolveTenant } from './_tenant.js';
import { CAPABILITIES, requireCapability } from './_permissions.js';
import { buyerCategoryFromTitle } from './_buyer-relationships.js';
import { extractPublicBuyerEvidence } from './_zero-paid-buyer-research.js';

const TITLES=['buyer','merchant','category manager','category director','merchandising','merchandise manager','director of merchandising','vice president merchandising','vp merchandising','general merchandise manager','divisional merchandise manager','category lead'];
const EMAIL=/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig, PHONE=/(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]\d{4}/g;
const BUYER_LIMIT=12;
function text(h=''){return h.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()}
function domain(v){const d=String(v||'').toLowerCase().replace(/^https?:\/\//,'').replace(/^www\./,'').split('/')[0];return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)?d:''}
async function page(url){const c=new AbortController(),t=setTimeout(()=>c.abort(),6000);try{const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 Launchpad36AI/1.0'},redirect:'follow',signal:c.signal});if(!r.ok||!(r.headers.get('content-type')||'').includes('text/html'))return null;return{url:r.url,html:(await r.text()).slice(0,500000)}}catch{return null}finally{clearTimeout(t)}}
function nameGuess(s,title){const i=s.toLowerCase().indexOf(title),raw=(i>=0?s.slice(Math.max(0,i-100),i):s.slice(0,100));const m=raw.match(/([A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,2})/g);return m?m[m.length-1]:''}

function scopedCompanyBuyers(pages,account,accountDomain){
  const buyers=[],seen=new Set();
  for(const {url,html} of pages){
    const pageDomain=domain(url);
    if(!url?.startsWith('https://')||!(pageDomain===accountDomain||pageDomain.endsWith(`.${accountDomain}`)))continue;
    let candidates;
    try{candidates=extractPublicBuyerEvidence({url,html,account})}catch{continue}
    for(const candidate of candidates){
      const {name,title,buyer_role,linkedin,evidence_date}=candidate;
      const category=buyerCategoryFromTitle(title,account),key=`${name}|${title}`.toLowerCase();
      if(!category||seen.has(key))continue;
      seen.add(key);
      buyers.push({
        name,title,organization:account,email:'',phone:'',linkedin,buyer_role,
        source_url:url,source_label:'Public corporate website',source_type:'official_company',
        confidence:78,evidence_quote:title,evidence_date,verification_status:'REVIEW_REQUIRED',
        employment_evidence_url:url,employment_verification_status:'PROBABLE',
        category_scope:category,category_evidence_url:url,category_evidence_quote:title,
        category_evidence_source:'Public company job title',category_verification_status:'PROBABLE',category_confidence:60,
        contact_basis:'The public company page displays a buying title that names the category.'
      });
      if(buyers.length===BUYER_LIMIT)return buyers;
    }
  }
  return buyers;
}

export default async function handler(req,res){
  const tenant=await resolveTenant(req,res);
  if(!tenant||!requireCapability(tenant,res,CAPABILITIES.DEEP_SEARCH))return;
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  const d=domain(req.query.domain),account=String(req.query.account||d);
  if(!d)return res.status(400).json({error:'Valid account domain required'});
  const seeds=['/about','/about-us','/leadership','/team','/management','/contact'];
  const fetched=await Promise.all(seeds.map(async p=>await page('https://'+d+p)||await page('https://www.'+d+p))),pages=[];
  for(const result of fetched)if(result&&!pages.some(p=>p.url===result.url))pages.push(result);

  const people=scopedCompanyBuyers(pages,account,d);
  const scopedByName=new Map(people.map(person=>[person.name.toLowerCase(),person])),seen=new Set();
  for(const p of pages){
    if(people.length>=BUYER_LIMIT)break;
    const t=text(p.html),lo=t.toLowerCase(),emails=t.match(EMAIL)||[],phones=t.match(PHONE)||[];
    for(const title of TITLES){
      let at=lo.indexOf(title);
      while(at>=0&&people.length<BUYER_LIMIT){
        const sn=t.slice(Math.max(0,at-180),Math.min(t.length,at+260)),name=nameGuess(sn,title);
        at=lo.indexOf(title,at+title.length);
        if(!name)continue;
        const email=emails.find(value=>sn.includes(value))||'',phone=phones.find(value=>sn.includes(value))||'';
        const scoped=scopedByName.get(name.toLowerCase());
        if(scoped){
          if(scoped.source_url===p.url){scoped.email||=email;scoped.phone||=phone}
          continue;
        }
        const key=`${name}|${title}|${p.url}`.toLowerCase();
        if(seen.has(key))continue;
        seen.add(key);
        people.push({
          name,title:title.replace(/\b\w/g,c=>c.toUpperCase()),organization:account,email,phone,
          source_url:p.url,source_label:'Public corporate website',confidence:78,verified_at:new Date().toISOString().slice(0,10),
          verification_status:'REVIEW_REQUIRED',contact_basis:'exactly displayed on the cited public page; no private contact inference'
        });
      }
    }
  }
  res.setHeader('Cache-Control','private, no-store');
  return res.status(200).json({people,checked_pages:pages.map(p=>p.url),method:'public-corporate-source',linkedin_policy:{mode:'verification_enrichment_only',bulk_scraping:false,private_contact_inference:false}});
}
