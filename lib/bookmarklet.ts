/*
 * "Save to JobTrack" bookmarklet. It runs on the job page the user is
 * viewing (so it works on sites with no API, like LinkedIn), reads the
 * ad, and opens JobTrack's /save window with the data in the URL fragment.
 * The fragment never reaches a server, and nothing is saved until the user
 * presses Save there.
 *
 * Order of sources: the page's JobPosting JSON-LD (what Google for Jobs
 * reads), then site-specific selectors, then generic fallbacks. Selected
 * text on the page always wins as the description.
 *
 * Keep it plain ES5 with semicolons: it is squeezed onto one line.
 */
const SOURCE = `
(function(){
var APP='__APP__';
function t(s){return String(s||'').replace(/\\s+/g,' ').trim();}
function txt(e){return e?String(e.innerText||e.textContent||''):'';}
function q(sels){for(var i=0;i<sels.length;i++){var e=null;try{e=document.querySelector(sels[i]);}catch(x){}if(e&&t(txt(e)))return e;}return null;}
function qt(sels){return t(txt(q(sels)));}
function block(e){return e?txt(e).replace(/\\n{3,}/g,'\\n\\n').trim():'';}
function qb(sels){return block(q(sels));}
function html2text(h){try{var d=new DOMParser().parseFromString(String(h||''),'text/html');return String(d.body.innerText||d.body.textContent||'').trim();}catch(e){return '';}}
function meta(n){var e=document.querySelector('meta[property="'+n+'"],meta[name="'+n+'"]');return e?t(e.getAttribute('content')):'';}
function firstPart(s){return t(String(s||'').split(/\\s[·•|]\\s/)[0]);}
function findPosting(o){if(!o)return null;if(Array.isArray(o)){for(var i=0;i<o.length;i++){var r=findPosting(o[i]);if(r)return r;}return null;}if(typeof o==='object'){var ty=o['@type'];if(ty==='JobPosting'||(Array.isArray(ty)&&ty.indexOf('JobPosting')>=0))return o;if(o['@graph'])return findPosting(o['@graph']);}return null;}
function placeOf(loc){loc=Array.isArray(loc)?loc:[loc];var out=[];for(var i=0;i<loc.length;i++){var l=loc[i];if(!l)continue;var ad=l.address||l;if(typeof ad==='string'){out.push(t(ad));continue;}var s=t([ad.addressLocality,ad.addressRegion].filter(Boolean).join(', '));if(!s&&ad.addressCountry)s=t(typeof ad.addressCountry==='string'?ad.addressCountry:ad.addressCountry.name);if(s)out.push(s);}return out.length>1?out[0]+' +'+(out.length-1):(out[0]||'');}
var HEADS=/^(ihre aufgaben|deine aufgaben|aufgaben|ihr profil|dein profil|profil|anforderungen|qualifikationen?|was (du|sie) mitbringst|was (du|sie) mitbringen|was wir (dir|ihnen) bieten|wir bieten|benefits|deine benefits|über uns|ueber uns|about us|about the role|the role|your role|responsibilities|key responsibilities|requirements|qualifications|what you.ll do|what you will do|what we offer|what you bring|your tasks|your profile|your mission|stellenbeschreibung|job description|tätigkeiten|das erwartet dich|das bringst du mit)\\b/i;
function adBlock(){
var it=q(['[itemprop="description"]','[data-testid*="description" i]','[class*="job-description" i]','[class*="jobdescription" i]','[id*="job-description" i]','[id*="jobdescription" i]','[class*="stellenbeschreibung" i]']);
if(it&&txt(it).length>300)return block(it);
var heads=document.querySelectorAll('h1,h2,h3,h4,h5,strong,b,[role="heading"],dt,p>b');var counts=new Map();
for(var i=0;i<heads.length;i++){var ht=t(txt(heads[i]));if(ht.length>60||!HEADS.test(ht.replace(/[:\\s]+$/,'')))continue;var a=heads[i].parentElement;for(var d=0;a&&d<10;d++,a=a.parentElement){counts.set(a,(counts.get(a)||0)+1);}}
var best=null,bestLen=1e9;counts.forEach(function(n,el){if(n<2)return;var len=txt(el).length;if(len>=300&&len<40000&&len<bestLen){best=el;bestLen=len;}});
return best?block(best):'';
}
var job={position:'',company:'',location:'',salary:'',description:''};
var lds=document.querySelectorAll('script[type="application/ld+json"]');var jp=null;
for(var i=0;i<lds.length&&!jp;i++){try{jp=findPosting(JSON.parse(lds[i].textContent));}catch(e){}}
if(jp){
job.position=t(html2text(jp.title));
var org=jp.hiringOrganization;job.company=t(typeof org==='string'?org:org&&org.name);
job.location=placeOf(jp.jobLocation);
if(/TELECOMMUTE/i.test(String(jp.jobLocationType||'')))job.location=job.location?job.location+' (Remote)':'Remote';
job.description=html2text(jp.description);
var bs=jp.baseSalary,v=bs&&bs.value;
if(v&&typeof v==='object'){var lo=v.minValue||v.value,hi=v.maxValue,cur=bs.currency||'EUR',unit=String(v.unitText||'').toLowerCase();if(lo)job.salary=(cur==='EUR'?'€':cur+' ')+lo+(hi&&hi!==lo?'–'+hi:'')+(unit?' / '+unit:'');}
}
var h=location.hostname;
if(/linkedin\\./.test(h)){
job.position=job.position||qt(['.job-details-jobs-unified-top-card__job-title h1','.job-details-jobs-unified-top-card__job-title','.jobs-unified-top-card__job-title','.top-card-layout__title','.jobs-details h1','h1']);
job.company=job.company||qt(['.job-details-jobs-unified-top-card__company-name a','.job-details-jobs-unified-top-card__company-name','.jobs-unified-top-card__company-name','.topcard__org-name-link','.jobs-details a[href*="/company/"]']);
job.location=job.location||firstPart(qt(['.job-details-jobs-unified-top-card__tertiary-description-container span','.job-details-jobs-unified-top-card__primary-description-container','.job-details-jobs-unified-top-card__bullet','.jobs-unified-top-card__bullet','.topcard__flavor--bullet']));
job.description=job.description||qb(['#job-details','.jobs-description-content__text','.jobs-description__content','.jobs-box__html-content','.show-more-less-html__markup','.description__text']);
}else if(/indeed\\./.test(h)){
job.position=job.position||qt(['h1[data-testid="jobsearch-JobInfoHeader-title"]','h2[data-testid="jobsearch-JobInfoHeader-title"]','.jobsearch-JobInfoHeader-title','h1']).replace(/\\s*-\\s*job post$/i,'');
job.company=job.company||qt(['[data-testid="inlineHeader-companyName"]','[data-company-name="true"]','.jobsearch-CompanyInfoContainer a']);
job.location=job.location||qt(['[data-testid="inlineHeader-companyLocation"] div','[data-testid="inlineHeader-companyLocation"]','[data-testid="jobsearch-JobInfoHeader-companyLocation"] div','[data-testid="jobsearch-JobInfoHeader-companyLocation"]','[data-testid="job-location"]','#jobLocationText']);
job.description=job.description||qb(['#jobDescriptionText','.jobsearch-jobDescriptionText']);
job.salary=job.salary||qt(['#salaryInfoAndJobType span','[data-testid="jobsearch-OtherJobDetailsContainer"] span']);
}else if(/stepstone\\./.test(h)){
job.position=job.position||qt(['[data-at="header-job-title"]','h1']);
job.company=job.company||qt(['[data-at="metadata-company-name"]','[data-at="header-company-name"]']);
job.location=job.location||qt(['[data-at="metadata-location"]','[data-at="header-location"]']);
job.description=job.description||qb(['[data-at="job-ad-content"]','[data-at="section-text-jobDescription-content"]','.listing-content']);
job.salary=job.salary||qt(['[data-at="metadata-salary"]']);
}else if(/xing\\./.test(h)){
job.position=job.position||qt(['h1']);
job.company=job.company||qt(['[data-testid="job-details-company-info-name"]','a[href*="/pages/"]']);
job.location=job.location||qt(['[data-testid="job-details-location"]']);
job.description=job.description||qb(['[data-testid="expandable-content"]','article']);
}
if(!/\\d/.test(job.salary))job.salary='';
job.position=job.position||t(meta('og:title')||txt(document.querySelector('h1'))||document.title);
job.company=job.company||meta('og:site_name');
if(!job.location){
var lp=document.querySelector('[itemprop="addressLocality"],[itemprop="jobLocation"]');if(lp)job.location=t(txt(lp));
}
if(!job.location){
var le=q(['[data-testid*="location" i]','[data-at*="location"]','[class*="job-location" i]','[class*="joblocation" i]','[class*="location" i]','[id*="location" i]']);
var lt=le?t(txt(le)):'';if(lt&&lt.length<=80)job.location=firstPart(lt);
}
if(!job.location){
var h1=document.querySelector('h1'),area=h1;for(var k=0;area&&k<4;k++)area=area.parentElement;
var head=t(txt(area||document.body)).slice(0,3000);
var pc=head.match(/\\b\\d{5}\\s+[A-ZÄÖÜ][a-zäöüß.-]+(?:\\s(?:am|an der|im|bei)?\\s?[A-ZÄÖÜ][a-zäöüß.-]+)?/);
if(pc)job.location=pc[0];else if(/\\b(remote|home ?office|100\\s?% remote)\\b/i.test(head))job.location='Remote';
}
var sel=String(window.getSelection?window.getSelection():'').trim();
if(sel.length>120)job.description=sel;
if(!job.description||job.description.length<300){var ab=adBlock();if(ab.length>job.description.length)job.description=ab;}
if(!job.description)job.description=meta('og:description')||meta('description');
var frames=document.querySelectorAll('iframe[src]');
for(var f=0;f<frames.length;f++){var fs=frames[f].src;if(/(greenhouse\\.io|lever\\.co|ashbyhq\\.com|jobs\\.personio\\.|smartrecruiters\\.com|join\\.com|recruitee\\.com|workable\\.com)/i.test(fs)){job.atsUrl=fs;break;}}
var canon=document.querySelector('link[rel="canonical"]');
job.jobUrl=location.href;
if(canon&&canon.href&&/^https?:/.test(canon.href)&&!/linkedin\\.|indeed\\./.test(h))job.jobUrl=canon.href;
job.source=h.replace(/^www\\./,'');
job.location=job.location.slice(0,200);
job.description=String(job.description||'').slice(0,20000);
var w=window.open(APP+'/save#job='+encodeURIComponent(JSON.stringify(job)),'jobtrack-save','width=520,height=780');
if(!w)alert('JobTrack: allow pop-ups for this site, then click the button again.');
})();
`;

/** Builds the bookmarklet for this JobTrack instance (its origin goes in). */
export function buildBookmarklet(appOrigin: string) {
    const code = SOURCE.replace("__APP__", appOrigin.replace(/'/g, ""))
        .split("\n")
        .map((line) => line.trim())
        .join("");
    return `javascript:${encodeURIComponent(code)}`;
}

/** The extractor alone (no window.open), for testing on a page. */
export function extractorForTesting() {
    return SOURCE.replace(/var w=window\.open[\s\S]*?\n\}\)\(\);/, "return job;})();").replace("__APP__", "");
}
