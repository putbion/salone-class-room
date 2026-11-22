const crypto=require('crypto');
const {profileAccess}=require('./_profile-access');
const {json,enforceRate,bodyTooLarge}=require('./_security');
const clean=(v,n=500)=>String(v??'').trim().slice(0,n);
const hashPassword=(p,s)=>crypto.scryptSync(p,s,64).toString('hex');
exports.handler=async(event)=>{
 if(bodyTooLarge(event,32768))return json(413,{error:'Request is too large.'});
 const generalLimit=enforceRate(event,{name:'admin-api',limit:120,windowMs:60000});if(generalLimit)return generalLimit;
 const U=process.env.SUPABASE_URL,K=process.env.SUPABASE_SERVICE_ROLE_KEY,A=(process.env.ADMIN_EMAIL||'').toLowerCase().trim();
 if(!U||!K)return json(500,{error:'Server configuration incomplete.'});
 const sf=(p,o={})=>fetch(U+p,{...o,headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json',...(o.headers||{})}});
 const arr=async p=>{const r=await sf(p);return r.ok?await r.json():[]};
 let b={};if(event.httpMethod==='POST'){try{b=JSON.parse(event.body||'{}')}catch{return json(400,{error:'Invalid request.'})}}
 const adminAllowed=async(email)=>{email=(email||'').toLowerCase().trim();if(A&&email===A)return {allowed:true,role:'owner'};const rows=await arr('/rest/v1/admin_users?email=eq.'+encodeURIComponent(email)+'&active=eq.true&select=email,role,active&limit=1');return rows[0]?{allowed:true,role:rows[0].role||'assistant'}:{allowed:false,role:null}};
 if(event.httpMethod==='POST'&&b.action==='admin_login'){
   const rl=enforceRate(event,{name:'admin-login',limit:8,windowMs:15*60*1000});if(rl)return rl;
   const email=clean(b.email,180).toLowerCase(),password=String(b.password||'');if(password.length>128)return json(401,{error:'Administrator email or password is incorrect.'});const access=await adminAllowed(email);if(!access.allowed)return json(401,{error:'Administrator email or password is incorrect.'});
   const lr=await fetch(U+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:K,'Content-Type':'application/json'},body:JSON.stringify({email,password})});
   const ld=await lr.json().catch(()=>({}));if(!lr.ok)return json(401,{error:ld.error_description||ld.msg||'Administrator email or password is incorrect.'});
   return json(200,{access_token:ld.access_token,expires_in:ld.expires_in||3600,email,role:access.role});
 }
 const auth=event.headers.authorization||'',t=auth.startsWith('Bearer ')?auth.slice(7):'';
 const vr=await fetch(U+'/auth/v1/user',{headers:{apikey:K,Authorization:'Bearer '+t}});if(!vr.ok)return json(401,{error:'Sign in required.'});
 const au=await vr.json(),access=await adminAllowed((au.email||'').toLowerCase());if(!access.allowed)return json(403,{error:'Not authorized.'});
 if(event.httpMethod==='POST'){
  if(b.action==='admin_add'){
   if(access.role!=='owner')return json(403,{error:'Only the main administrator can add or remove administrators.'});
   const email=clean(b.email,180).toLowerCase(),password=String(b.password||''),role='assistant';if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<12||password.length>128)return json(400,{error:'Enter a valid email and a temporary password of at least 12 characters.'});
   let uid=null;const cr=await fetch(U+'/auth/v1/admin/users',{method:'POST',headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true,user_metadata:{salone_admin_role:role}})});if(cr.ok){const cd=await cr.json();uid=cd.id||cd.user?.id||null}else{const txt=await cr.text();if(!txt.toLowerCase().includes('already'))return json(500,{error:'Unable to create the assistant administrator login.'})}
   const row={email,role,active:true,auth_user_id:uid,added_by:(au.email||'').toLowerCase(),updated_at:new Date().toISOString()};const r=await sf('/rest/v1/admin_users?on_conflict=email',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to authorize the assistant administrator.'});
  }
  if(b.action==='admin_toggle'){
   if(access.role!=='owner')return json(403,{error:'Only the main administrator can change administrator access.'});const email=clean(b.email,180).toLowerCase();if(A&&email===A)return json(400,{error:'The main administrator cannot be disabled here.'});const r=await sf('/rest/v1/admin_users?email=eq.'+encodeURIComponent(email),{method:'PATCH',body:JSON.stringify({active:!!b.active,updated_at:new Date().toISOString()})});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to update administrator access.'});
  }
  if(b.action==='password_reset_resolve'){
   const r=await sf('/rest/v1/password_reset_requests?id=eq.'+encodeURIComponent(b.id),{method:'PATCH',body:JSON.stringify({status:'resolved',resolved_at:new Date().toISOString(),resolved_by:(au.email||'').toLowerCase()})});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to update reset request.'});
  }
  if(b.action==='update_announcement'){
   if(!b.id)return json(400,{error:'Announcement ID is required.'});const row={message:clean(b.message,1000),active:!!b.active,starts_at:b.starts_at||null,ends_at:b.ends_at||null,target_category:clean(b.target_category,30)||null};const r=await sf('/rest/v1/announcements?id=eq.'+encodeURIComponent(b.id),{method:'PATCH',body:JSON.stringify(row)});if(r.ok&&b.active)await sf('/rest/v1/announcements?active=eq.true&id=neq.'+encodeURIComponent(b.id),{method:'PATCH',body:'{"active":false}'});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to update announcement.'});
  }
  if(b.action==='delete_announcement'){
   if(!b.id)return json(400,{error:'Announcement ID is required.'});const r=await sf('/rest/v1/announcements?id=eq.'+encodeURIComponent(b.id),{method:'DELETE'});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to delete announcement.'});
  }
  if(b.action==='save_announcement'){
   const row={message:clean(b.message,1000),active:!!b.active,starts_at:b.starts_at||null,ends_at:b.ends_at||null,target_category:clean(b.target_category,30)||null};
   const r=await sf('/rest/v1/announcements',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});if(!r.ok)return json(500,{error:'Unable to save announcement.'});const saved=(await r.json().catch(()=>[]))[0];if(b.active&&saved?.id)await sf('/rest/v1/announcements?active=eq.true&id=neq.'+encodeURIComponent(saved.id),{method:'PATCH',body:'{"active":false}'});return json(200,{ok:true});
  }
  if(b.action==='end_free_period'){
   if(access.role!=='owner')return json(403,{error:'Only the main administrator can end free access.'});
   const r=await sf('/rest/v1/platform_settings?id=eq.1',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({free_access_enabled:false,primary_free:false,jss_free:false,sss_free:false,teacher_free:false,university_free:false,free_access_until:new Date(Date.now()-1000).toISOString(),updated_at:new Date().toISOString()})});
   return r.ok&&(await r.json()).length?json(200,{ok:true}):json(500,{error:'Unable to end the free period.'});
  }
  if(b.action==='set_monthly_price'){
   if(access.role!=='owner')return json(403,{error:'Only the main administrator can change all subscription prices.'});
   const amount=Number(b.amount);
   if(!Number.isFinite(amount)||amount<=0||amount>1000000)return json(400,{error:'Enter a valid monthly price.'});
   const row={price_primary:amount,price_jss:amount,price_sss:amount,price_teacher:amount,price_university:amount};
   const r=await sf('/rest/v1/platform_settings?id=eq.1',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({...row,updated_at:new Date().toISOString()})});
   const saved=r.ok?(await r.json().catch(()=>[]))[0]:null;
   if(!saved||!Object.keys(row).every(k=>Number(saved[k])===amount))return json(500,{error:'Price update could not be verified. Refresh the dashboard before retrying.'});
   return json(200,{ok:true,amount});
  }
  if(b.action==='save_settings'){
   const p=b.prices||{},row={id:1,free_access_enabled:!!b.free_access_enabled,free_access_start:b.free_access_start||null,free_access_until:b.free_access_until||null,orange_money_number:clean(b.orange_money_number,60),price_primary:+p.primary||0,price_jss:+p.jss||0,price_sss:+p.sss||0,price_teacher:+p.teacher||0,price_university:+p.university||0,ai_enabled:b.ai_enabled!==false,ai_model:clean(b.ai_model,80)||'openai/gpt-oss-20b',primary_free:!!b.primary_free,jss_free:!!b.jss_free,sss_free:!!b.sss_free,teacher_free:!!b.teacher_free,university_free:!!b.university_free,updated_at:new Date().toISOString()};
   const r=await sf('/rest/v1/platform_settings?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to save settings.'});
  }
  if(b.action==='verify_session')return json(200,{ok:true});
  if(b.action==='profile_access'){
   const id=clean(b.id,80);
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return json(400,{error:'Select a registered user.'});
   const now=new Date();
   const row={updated_at:now.toISOString()};
   if(b.mode==='end'){
    Object.assign(row,{free_access_source:'ended',free_access_end:row.updated_at,paid_access_end:row.updated_at,paid_active:false});
   }else if(b.mode==='grant'){
    const days=Number(b.days);
    if(!Number.isInteger(days)||days<1||days>365)return json(400,{error:'Choose a valid number of days.'});
    Object.assign(row,{account_status:'active',free_access_source:'individual',free_access_start:row.updated_at,free_access_end:new Date(now.getTime()+days*86400000).toISOString()});
   }else{
    if(!['active','blocked'].includes(b.account_status))return json(400,{error:'Select a valid account status.'});
    row.account_status=b.account_status;
    if(b.mode!=='status'){
     for(const key of ['free_access_start','free_access_end','paid_access_start','paid_access_end']){
      const value=b[key];
      if(value&&!Number.isFinite(Date.parse(value)))return json(400,{error:'Enter valid access dates.'});
      row[key]=value?new Date(value).toISOString():null;
     }
     if(b.update_free_access===true){
      row.free_access_source='individual';
     }else{
      delete row.free_access_start;
      delete row.free_access_end;
     }
     row.paid_active=b.paid_active===true;
     if(row.paid_active&&!row.paid_access_end)return json(400,{error:'Enter an end date for paid access.'});
     row.admin_note=clean(b.admin_note,1000)||null;
    }
   }
   const checkVersion=Object.hasOwn(b,'expected_updated_at');
   if(checkVersion&&b.expected_updated_at!==null&&!Number.isFinite(Date.parse(b.expected_updated_at)))return json(400,{error:'Refresh the user record before saving.'});
   const versionFilter=checkVersion?'&updated_at='+(b.expected_updated_at===null?'is.null':'eq.'+encodeURIComponent(b.expected_updated_at)):'';
   const r=await sf('/rest/v1/user_profiles?id=eq.'+encodeURIComponent(id)+versionFilter,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
   if(!r.ok)return json(500,{error:'Unable to update user access.'});
   const [saved]=await r.json();
   if(!saved)return checkVersion?json(409,{error:'This user’s access changed. Reopen Full Settings and check the current dates before saving.'}):json(404,{error:'User not found.'});
   if(row.account_status==='blocked')await sf('/rest/v1/user_sessions?profile_id=eq.'+encodeURIComponent(id),{method:'DELETE'}).catch(()=>{});
   const [settings]=await arr('/rest/v1/platform_settings?id=eq.1&select=*');
   return json(200,{ok:true,access:profileAccess(saved,settings)});
  }
  if(b.action==='profile_remove'){
   await sf('/rest/v1/user_sessions?profile_id=eq.'+encodeURIComponent(b.id),{method:'DELETE'}).catch(()=>{});const r=await sf('/rest/v1/user_profiles?id=eq.'+encodeURIComponent(b.id),{method:'DELETE'});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to remove user.'});
  }
  if(b.action==='profile_reset_password'){
   const password=String(b.password||'');if(password.length<6||password.length>128)return json(400,{error:'Temporary password must contain 6 to 128 characters.'});const salt=crypto.randomBytes(16).toString('hex');const r=await sf('/rest/v1/user_profiles?id=eq.'+encodeURIComponent(b.id),{method:'PATCH',body:JSON.stringify({password_salt:salt,password_hash:hashPassword(password,salt),updated_at:new Date().toISOString()})});await sf('/rest/v1/user_sessions?profile_id=eq.'+encodeURIComponent(b.id),{method:'DELETE'}).catch(()=>{});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to reset password.'});
  }
  if(b.action==='manual_payment_save'){
   const id=clean(b.id,80),profile_id=clean(b.profile_id,80),amount=Number(b.amount),sender_number=clean(b.sender_number,30),transaction_reference=clean(b.transaction_reference,150);
   if(!/^[0-9a-f-]{36}$/i.test(profile_id)||!Number.isFinite(amount)||amount<=0||amount>100000000||!sender_number||!transaction_reference)return json(400,{error:'Valid subscriber, amount, sender and transaction reference are required.'});
   const profiles=await arr('/rest/v1/user_profiles?id=eq.'+encodeURIComponent(profile_id)+'&select=id&limit=1');if(!profiles.length)return json(400,{error:'Subscriber not found.'});
   const row={profile_id,amount,sender_number,transaction_reference};
   if(id){const old=await arr('/rest/v1/payment_requests?id=eq.'+encodeURIComponent(id)+'&select=id,status&limit=1');if(!old.length)return json(404,{error:'Payment not found.'});if(old[0].status==='verified')return json(409,{error:'Verified payments cannot be edited.'});const r=await sf('/rest/v1/payment_requests?id=eq.'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(row)});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to edit payment.'});}
   const r=await sf('/rest/v1/payment_requests',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({...row,status:'pending'})});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to save payment. Check database requirements.'});
  }
  if(b.action==='manual_payment_delete'){
   const id=clean(b.id,80);if(!id)return json(400,{error:'Payment ID required.'});const old=await arr('/rest/v1/payment_requests?id=eq.'+encodeURIComponent(id)+'&select=id,status&limit=1');if(!old.length)return json(404,{error:'Payment not found.'});if(old[0].status==='verified')return json(409,{error:'Verified payments cannot be deleted here.'});const r=await sf('/rest/v1/payment_requests?id=eq.'+encodeURIComponent(id),{method:'DELETE'});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to delete payment.'});
  }
  if(b.action==='payment_status'){
   const id=clean(b.id,80);
   if(!id||!['verified','rejected','pending'].includes(b.status))return json(400,{error:'Select a payment and a valid status.'});
   const path='/rest/v1/payment_requests?id=eq.'+encodeURIComponent(id);
   const [payment]=await arr(path+'&select=id,profile_id,status&limit=1');
   if(!payment)return json(404,{error:'Payment not found.'});
   if(payment.status===b.status)return json(200,{ok:true,profile_id:payment.profile_id});
   if(payment.status==='verified')return json(409,{error:'This payment is already verified.'});
   // Payment verification records the receipt. Only the individual access editor sets access dates.
   const row={status:b.status,verified_at:b.status==='verified'?new Date().toISOString():null};
   const response=await sf(path+'&status=eq.'+encodeURIComponent(payment.status),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
   if(!response.ok)return json(500,{error:'Unable to update payment.'});
   const [saved]=await response.json();
   if(!saved)return json(409,{error:'This payment changed. Refresh and try again.'});
   return json(200,{ok:true,profile_id:saved.profile_id});
  }

  if(b.action==='reply_feedback'){
   const id=clean(b.id,90),reply=clean(b.reply,3000);
   if(!/^[0-9a-f-]{8,90}$/i.test(id)||!reply)return json(400,{error:'Select a message and enter a reply.'});
   const msg=(await arr('/rest/v1/support_messages?id=eq.'+encodeURIComponent(id)+'&select=id&limit=1'))[0];
   if(!msg)return json(404,{error:'Message not found.'});
   const r=await sf('/rest/v1/support_message_replies',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({message_id:id,reply_text:reply,replied_by:(au.email||'').toLowerCase()})});
   if(!r.ok){console.error('[admin-api][reply]',r.status,(await r.text()).slice(0,300));return json(503,{error:'Reply could not be saved. Check SQL setup.'})}
   await sf('/rest/v1/support_messages?id=eq.'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({status:'replied'})});
   return json(200,{ok:true});
  }
  if(b.action==='feature_save'){
   const key=clean(b.feature_key,80).toLowerCase().replace(/[^a-z0-9_-]+/g,'_'),name=clean(b.feature_name,120);if(!key||!name)return json(400,{error:'Feature key and feature name are required.'});
   const row={feature_key:key,feature_name:name,section:clean(b.section,30)||'general',description:clean(b.description,800)||null,target_category:clean(b.target_category,30)||'all',enabled:b.enabled!==false,paid:!!b.paid,price:Math.max(0,+b.price||0),display_order:Math.max(0,+b.display_order||100),updated_at:new Date().toISOString()};
   let r;if(b.id)r=await sf('/rest/v1/platform_features?id=eq.'+encodeURIComponent(b.id),{method:'PATCH',body:JSON.stringify(row)});else r=await sf('/rest/v1/platform_features?on_conflict=feature_key',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to save feature.'});
  }
  if(b.action==='feature_toggle'){const r=await sf('/rest/v1/platform_features?id=eq.'+encodeURIComponent(b.id),{method:'PATCH',body:JSON.stringify({enabled:!!b.enabled,updated_at:new Date().toISOString()})});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to update feature.'});}

  if(b.action==='save_orange_api_settings'){
   const row={id:1,orange_payment_mode:clean(b.payment_mode,20)||'manual',orange_api_base_url:clean(b.api_base_url,500)||null,orange_merchant_id:clean(b.merchant_id,180)||null,orange_webhook_url:clean(b.webhook_url,500)||null,orange_api_enabled:!!b.api_enabled};let r=await sf('/rest/v1/platform_settings?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});return r.ok?json(200,{ok:true}):json(500,{error:'Unable to save Orange Money API settings.'});
  }
  if(b.action==='test_orange_api'){const sr=await arr('/rest/v1/platform_settings?id=eq.1&select=orange_payment_mode,orange_api_base_url,orange_merchant_id,orange_webhook_url,orange_api_enabled'),s=sr[0]||{};if(s.orange_payment_mode!=='api'||!s.orange_api_enabled)return json(400,{error:'Orange Money API mode is not enabled.'});if(!s.orange_api_base_url||!s.orange_merchant_id||!s.orange_webhook_url)return json(400,{error:'Complete the Orange Money API URL, merchant ID and webhook URL first.'});const ready=!!(process.env.ORANGE_MONEY_CLIENT_ID&&process.env.ORANGE_MONEY_CLIENT_SECRET);return ready?json(200,{ok:true,message:'Orange Money API configuration is present.'}):json(400,{error:'Orange Money API secrets are not yet configured in Netlify Environment Variables.'});}
 }
 const fetchPaged=async(path,maxPages=25)=>{const out=[];for(let i=0,offset=0;i<maxPages;i++){const url=path+(path.includes('?')?'&':'?')+'limit=1000&offset='+offset;const response=await sf(url);if(!response.ok)throw new Error('Database pagination failed: '+response.status);const rows=await response.json();if(!Array.isArray(rows))throw new Error('Unexpected database response');if(!rows.length)return out;out.push(...rows);offset+=rows.length;}throw new Error('Pagination safety limit reached; totals unavailable');};
 let users=[];try{let r=await sf('/auth/v1/admin/users?per_page=1000');if(r.ok)users=(await r.json()).users||[]}catch{}
 const [events,messages,profiles,payments,settings,anns,aiUsage,admins,resetRequests,features]=await Promise.all([arr('/rest/v1/app_events?select=*&order=created_at.desc&limit=500'),arr('/rest/v1/support_messages?select=*&order=created_at.desc&limit=300'),fetchPaged('/rest/v1/user_profiles?select=id,device_id,full_name,contact,email,phone,category,town,paid_active,account_status,last_login_at,last_seen_at,current_tool,free_access_source,free_access_start,free_access_end,paid_access_start,paid_access_end,admin_note,created_at,updated_at&order=created_at.desc,id.asc').catch(err=>{console.error('Profile statistics unavailable:',err.message);return null}),arr('/rest/v1/payment_requests?select=*,user_profiles(full_name,category)&order=created_at.desc&limit=500'),arr('/rest/v1/platform_settings?id=eq.1&select=*'),arr('/rest/v1/announcements?select=*&order=active.desc,created_at.desc&limit=1'),arr('/rest/v1/ai_usage_log?select=*&order=created_at.desc&limit=1000'),arr('/rest/v1/admin_users?select=*&order=created_at.asc'),arr('/rest/v1/password_reset_requests?select=*,user_profiles(full_name,contact,email,phone)&order=created_at.desc&limit=200'),arr('/rest/v1/platform_features?select=*&order=display_order.asc,feature_name.asc')]);
 if(!profiles)return json(503,{error:'User statistics could not be loaded. Please refresh.'});
 for(const profile of profiles)profile.access=profileAccess(profile,settings[0]);
 const countAll=async(table,filter='')=>{try{const r=await sf('/rest/v1/'+table+'?select=id'+filter,{headers:{Prefer:'count=exact',Range:'0-0'}});if(!r.ok)return null;const range=r.headers.get('content-range')||'';const m=range.match(/\/(\d+)$/);return m?Number(m[1]):null}catch{return null}};
 const now=Date.now(), snapshotAt=new Date(now).toISOString(), today=Date.parse(snapshotAt.slice(0,10)+'T00:00:00Z');
 const since=(days)=>'&created_at=gte.'+encodeURIComponent(new Date(now-days*86400000).toISOString());

 const [installations,newMessages]=await Promise.all([
  fetchPaged('/rest/v1/pwa_installations?select=profile_id&order=profile_id.asc,device_id.asc').catch(()=>null),
  countAll('support_messages','&or=(status.eq.new,status.is.null)')
 ]);
 const pwaDevices=installations?.length??null;
 const pwaUsers=installations?new Set(installations.filter(row=>row.profile_id).map(row=>row.profile_id)).size:null;
 const [dayAI,weekAI,monthAI,eventAI24,eventAI7,eventAI30]=await Promise.all([countAll('ai_usage_log',since(1)),countAll('ai_usage_log',since(7)),countAll('ai_usage_log',since(30)),countAll('app_events','&event_type=eq.ai_usage'+since(1)),countAll('app_events','&event_type=eq.ai_usage'+since(7)),countAll('app_events','&event_type=eq.ai_usage'+since(30))]);

 let aiComplete=[];try{aiComplete=await fetchPaged('/rest/v1/ai_usage_log?select=*&created_at=gte.'+encodeURIComponent(new Date(now-30*86400000).toISOString())+'&order=created_at.desc,id.asc')}catch(err){console.error('AI detail history unavailable:',err.message)}
 const replyRows=await arr('/rest/v1/support_message_replies?select=message_id,reply_text,replied_at&order=replied_at.desc&limit=500');
 const replyMap=new Map();for(const r of replyRows)if(!replyMap.has(String(r.message_id)))replyMap.set(String(r.message_id),r);
 for(const msg of messages)msg.admin_reply=replyMap.get(String(msg.id))||null;
 let completeEvents=null;try{completeEvents=await fetchPaged('/rest/v1/app_events?select=*&created_at=gte.'+encodeURIComponent(new Date(now-30*86400000).toISOString())+'&order=created_at.desc,id.asc')}catch(err){console.error('Activity breakdown unavailable:',err.message)}
 const learningTypes=new Set(['learning','tutor','assignment','review','topics','proposal','dissertation','defense','teacher','teacher_prep','teacher_exam','teacher_exam_objective','teacher_exam_theory','teacher_marking_scheme','quiz','lecturer','theory_quiz','mark_theory','teacher_marking_guide','explain_wrong_answer']);
 const profileIds=new Set(profiles.map(profile=>String(profile.id)));
 const learningUsers={};
 const verifiedEvents=(completeEvents||[]).filter(event=>event.event_type==='learning_delivered'&&profileIds.has(String(event.section))&&Date.parse(event.created_at)<=now);
 const closedFreePeriod=!['free_access_enabled','primary_free','jss_free','sss_free','teacher_free','university_free'].some(key=>settings[0]?.[key]===true);
 const freeEnd=Date.parse(settings[0]?.free_access_until);
 const windows={recent:now-300000,today,day:now-86400000};
 if(closedFreePeriod&&freeEnd<=now&&freeEnd>=now-30*86400000)windows.after_free=freeEnd;
 for(const [key,start] of Object.entries(windows)){
  if(completeEvents===null){learningUsers[key]=null;continue;}
  const people=new Map();
  for(const event of verifiedEvents){
   const time=Date.parse(event.created_at);
   if(!(time>=start))continue;
   const id=String(event.section);
   let person=people.get(id);
   if(!person){person={id,responses:0,last_response:null,access_reason:null};people.set(id,person);}
   person.responses++;
   if(!person.last_response||time>Date.parse(person.last_response)){
    person.last_response=event.created_at;
    try{person.access_reason=JSON.parse(event.detail).access;}catch{}
   }
  }
  learningUsers[key]=[...people.values()].sort((a,b)=>Date.parse(b.last_response)-Date.parse(a.last_response));
 }
 const e30=(completeEvents||[]).filter(event=>learningTypes.has(event.event_type));
 const eventCount30=completeEvents===null?null:e30.length;
 const contains=(e,w)=>w.some(x=>((e.event_type||'')+' '+(e.section||'')+' '+String(e.detail||'').split(' | ')[0]).toLowerCase().includes(x));
 const c={primary:e30.filter(e=>contains(e,['primary','npse'])).length,jss:e30.filter(e=>contains(e,['jss','bece'])).length,sss:e30.filter(e=>contains(e,['sss','wassce'])).length,teachers:e30.filter(e=>contains(e,['teacher','lesson note','scheme of work'])).length,university:e30.filter(e=>contains(e,['university','topic finder','proposal','dissertation','defense','lecturer'])).length};
 const m={npseCount:e30.filter(e=>contains(e,['npse'])).length,beceCount:e30.filter(e=>contains(e,['bece'])).length,wassceCount:e30.filter(e=>contains(e,['wassce'])).length,reviewCount:e30.filter(e=>contains(e,['review'])).length,teacherEvents:c.teachers,schemeEvents:e30.filter(e=>contains(e,['scheme of work'])).length,lessonEvents:e30.filter(e=>contains(e,['lesson note','lesson plan'])).length,otherTeacherEvents:c.teachers,universityEvents:c.university,topicEvents:e30.filter(e=>contains(e,['topic finder'])).length,proposalEvents:e30.filter(e=>contains(e,['proposal','research'])).length,dissertationEvents:e30.filter(e=>contains(e,['dissertation','defense','thesis'])).length};
 if(completeEvents===null){for(const k of Object.keys(c))c[k]=null;for(const k of Object.keys(m))m[k]=null;}
 const matchingProfiles=(field,start)=>profiles.filter(profile=>{
  const time=Date.parse(profile[field]);
  return time>=start&&time<=now;
 }).sort((a,b)=>Date.parse(b[field])-Date.parse(a[field]));
 const activeToday=matchingProfiles('last_seen_at',today);
 const totalProfiles=profiles.length;
 const metricUsers={today:activeToday.map(profile=>profile.id)};
 const activeWindows={};
 for(const [key,days] of Object.entries({day:1,week:7,month:30})){
  const start=now-days*86400000;
  const active=matchingProfiles('last_seen_at',start).map(profile=>profile.id);
  const activeIds=new Set(active);
  const inactive=profiles.filter(profile=>!activeIds.has(profile.id)).map(profile=>profile.id);
  metricUsers['active_'+days]=active;
  metricUsers['inactive_'+days]=inactive;
  metricUsers['registration_'+days]=matchingProfiles('created_at',start).map(profile=>profile.id);
  activeWindows[key]={active:active.length,inactive:inactive.length};
 }
 const dayProfiles=metricUsers.registration_1.length;
 const weekProfiles=metricUsers.registration_7.length;
 const monthProfiles=metricUsers.registration_30.length;
 const active5=matchingProfiles('last_seen_at',now-300000).length;
 const aiCount=(dedicated,legacy)=>dedicated>0?dedicated:legacy??dedicated;
 const pays=payments.map(p=>({...p,full_name:p.user_profiles?.full_name,category:p.user_profiles?.category}));
 const fallbackAI=events.filter(e=>e.event_type==='ai_usage').map(e=>{let d={};try{d=JSON.parse(e.detail||'{}')}catch{};const section=String(e.section||'');const matched=profiles.find(p=>String(p.id)===section||!!section&&String(p.device_id||'')===section);return {id:'event_'+e.id,profile_id:matched?matched.id:null,device_id:matched?matched.device_id:section,tool_key:d.tool_key||'learning-tool',model:d.model||'',source:d.source||'ai',created_at:e.created_at};});
 const dedicatedKeys=new Set(aiUsage.map(x=>[String(x.profile_id||''),String(x.tool_key||''),String(x.created_at||'').slice(0,16)].join('|')));
 const matchedAI=aiComplete.map(x=>{if(x.profile_id)return x;const match=profiles.find(p=>x.device_id&&String(p.device_id||'')===String(x.device_id));return match?{...x,profile_id:match.id}:x});
 const mergedAI=[...matchedAI,...fallbackAI.filter(x=>!dedicatedKeys.has([String(x.profile_id||''),String(x.tool_key||''),String(x.created_at||'').slice(0,16)].join('|')))];
 return json(200,{dashboard_revision:3,snapshot_at:snapshotAt,metric_users:metricUsers,learning_users:learningUsers,free_period_end:windows.after_free===undefined?null:new Date(windows.after_free).toISOString(),features,admin_identity:{email:(au.email||'').toLowerCase(),role:access.role},admins,reset_requests:resetRequests,summary:{registered_users:totalProfiles,new_users_24h:dayProfiles,new_users_today:matchingProfiles('created_at',today).length,new_users_7d:weekProfiles,new_users_30d:monthProfiles,ai_calls_24h:aiCount(dayAI,eventAI24),ai_calls_7d:aiCount(weekAI,eventAI7),ai_calls_30d_exact:aiCount(monthAI,eventAI30),events_30d:eventCount30,new_messages:newMessages,online_now:active5,active_today:activeToday.length,active_last_24h:activeWindows.day.active,activity_windows:activeWindows,pwa_installed_devices:pwaDevices,pwa_installed_users:pwaUsers,pwa_tracking_note:"Only confirmed installation events recorded after deployment are counted.",ai_logging_status:monthAI===0&&fallbackAI.length>0?"Dedicated AI usage table has no recent records; event fallback detected.":"See AI usage logs for individual records.",ai_calls_30d:aiCount(monthAI,eventAI30)},categories:c,metrics:m,users,events,messages,profiles,payments:pays,ai_usage:mergedAI,platform_settings:settings[0]||{},announcement:anns[0]||null,system:{supabase:true,events_table:completeEvents!==null,messages_table:newMessages!==null}});
}
;
