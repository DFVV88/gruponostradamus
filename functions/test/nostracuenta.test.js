'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const policy=require('../lib/nostracuenta-policy');
const email='alumno@gruponostradamus.edu.pe',ms='microsoft-id-ficticio',uid='microsoft-firebase-uid';
const token={uid,email,auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'microsoft.com',identities:{'microsoft.com':[ms]}}};
const msUser={uid,email,providerData:[{providerId:'microsoft.com',uid:ms,email}]};
const administrator={uid:'administrator-test',email:'fernandodaniel8888@gmail.com',email_verified:true};
const body={action:'register',username:'alumno001',name:'Alumno Ficticio',password:'Example123',role:'student',detail:'NostraCUENTA'};
function fake(){
 const docs=new Map(),credentials=new Map([[uid,msUser]]),authTokens=new Map([['ms',token],['admin',administrator],['password',{...token,firebase:{sign_in_provider:'password',identities:{}}}]]);
 let pending=Promise.resolve(),creationCalls=0,failDelete=false;
 const snapshot=(key)=>({id:key.split('/').at(-1),ref:{key},exists:docs.has(key),data:()=>structuredClone(docs.get(key))});
 function coll(name){return {doc(id){const key=name+'/'+id;return {key,get:async()=>snapshot(key),collection:sub=>coll(key+'/'+sub)}},where(field,op,value){assert.equal(op,'==');return query(name,field,value)},limit(n){return query(name,null,null,n)},select(){return query(name)},get:async()=>scan(name)};}
 function query(name,field,value,n){return {name,field,value,n,limit:max=>query(name,field,value,max),get:async()=>scan(name,field,value,n)}}
 function scan(name,field,value,n){return {docs:[...docs.keys()].filter(k=>k.startsWith(name+'/')&&k.split('/').length===name.split('/').length+1&&(!field||docs.get(k)[field]===value)).slice(0,n||Infinity).map(snapshot)};}
 const db={collection:coll,runTransaction(callback){
  const result=pending.then(async()=>{
   const writes=[];const tx={get:async x=>x.key?snapshot(x.key):scan(x.name,x.field,x.value,x.n),create:(x,v)=>writes.push(['create',x.key,v]),update:(x,v)=>writes.push(['update',x.key,v]),delete:x=>writes.push(['delete',x.key])};
   const value=await callback(tx);
   for(const [op,k,v] of writes){if(op==='create'){assert(!docs.has(k));docs.set(k,structuredClone(v));}else if(op==='update'){assert(docs.has(k));docs.set(k,{...docs.get(k),...structuredClone(v)});}else docs.delete(k);}
   return value;
  });pending=result.catch(()=>{});return result;
 }};
 const auth={verifyIdToken:async x=>{assert(authTokens.has(x));return authTokens.get(x);},getUser:async x=>{if(!credentials.has(x)){const e=new Error();e.code='auth/user-not-found';throw e;}return credentials.get(x);},
 createUser:async p=>{creationCalls++;if([...credentials.values()].some(x=>x.email===p.email)){const e=new Error();e.code='auth/email-already-exists';throw e;}credentials.set(p.uid,{...p,password:undefined});return credentials.get(p.uid);},
 updateUser:async (id,p)=>{credentials.set(id,{...credentials.get(id),...p});},deleteUser:async id=>{if(failDelete){failDelete=false;throw Object.assign(new Error(),{code:'auth/internal-error'});}if(!credentials.delete(id))throw Object.assign(new Error(),{code:'auth/user-not-found'});}};
 const old=Module._load;
 Module._load=function(name,...args){if(name==='firebase-functions/v2/https')return {onRequest:(_,f)=>f};if(name==='firebase-admin/app')return {getApps:()=>[],initializeApp:()=>({}),getApp:()=>({})};if(name==='firebase-admin/auth')return {getAuth:()=>auth};if(name==='firebase-admin/firestore')return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>123}};return old.call(this,name,...args)};
 let handler;try{delete require.cache[require.resolve('../nostracuenta')];handler=require('../nostracuenta').nostraCuentaApi;}finally{Module._load=old;}
 async function call(data,session='ms'){let status,payload;const res={set(){return this},status(n){status=n;return this},json(v){payload=v;return this}};await handler({method:'POST',headers:session?{authorization:'Bearer '+session}:{},body:data},res);return {status,...payload};}
 function seed(id,data){docs.set('users/'+id,{uid:id,username:id,role:'student',institutionalEmail:email,microsoftVerified:true,status:'pending',blocked:false,...data});credentials.set(id,{uid:id,email:id+'@nostrachat.gruponostradamus.edu.pe',disabled:false});}
 return {docs,credentials,call,seed,failOnce:()=>{failDelete=true;},creationCalls:()=>creationCalls};
}
test('Microsoft token provider and identity are checked, with no client-trusted email',()=>{assert.deepEqual(policy.microsoftIdentity(token,msUser),{email,microsoftUid:ms});assert.throws(()=>policy.microsoftIdentity({...token,email:'other@gruponostradamus.edu.pe'},msUser),/correo institucional/i);assert.throws(()=>policy.microsoftIdentity({...token,auth_time:1},msUser),/Vuelve/);assert.throws(()=>policy.microsoftIdentity({...token,firebase:{sign_in_provider:'password'}},msUser));});
test('anonymous and password sessions are rejected',async()=>{const f=fake();assert.equal((await f.call(body,'')).status,401);assert.equal((await f.call(body,'password')).status,403);assert.equal(f.creationCalls(),0);});
test('legacy institutional email is normalized, pending active and blocked all prevent registration',async()=>{for(const status of ['pending','active','blocked']){const f=fake();f.seed('legacy',{institutionalEmail:'ALUMNO@gruponostradamus.edu.pe',status,blocked:status==='blocked'});assert.equal((await f.call(body)).error,'CORREO_REGISTRADO');assert.equal(f.creationCalls(),0);}});
test('inspection recovers existing username only for Microsoft owner',async()=>{const f=fake();f.seed('legacy001',{});const r=await f.call({action:'inspect'});assert.equal(r.username,'legacy001');assert.equal(r.exists,true);});
test('two simultaneous short usernames for one Microsoft identity: one profile only',async()=>{const f=fake();const results=await Promise.all([f.call(body),f.call({...body,username:'alumno002'})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(f.creationCalls(),1);const profiles=[...f.docs].filter(([k])=>k.startsWith('users/'));assert.equal(profiles.length,1);assert.equal(profiles[0][1].status,'pending');assert.equal(profiles[0][1].institutionalEmail,email);assert(!('password' in profiles[0][1]));assert.equal(f.credentials.get(profiles[0][1].uid).disabled,false);});
test('request cannot overwrite verified institutional identity or status',async()=>{const f=fake();const r=await f.call({...body,institutionalEmail:'other@gruponostradamus.edu.pe',status:'active',blocked:true});assert.equal(r.status,200);const p=[...f.docs].find(([k])=>k.startsWith('users/'))[1];assert.equal(p.institutionalEmail,email);assert.equal(p.status,'pending');assert.equal(p.blocked,false);});
test('username already reserved blocks registration',async()=>{const f=fake();f.docs.set('usernames/alumno001',{uid:'other'});assert.equal((await f.call(body)).error,'USUARIO_EXISTE');assert.equal(f.creationCalls(),0);});
test('unrelated existing Auth credential is not deleted; definite collision releases reservation',async()=>{const f=fake();f.credentials.set('orphan',{uid:'orphan',email:'alumno001@nostrachat.gruponostradamus.edu.pe'});assert.equal((await f.call(body)).error,'USUARIO_NO_DISPONIBLE');assert(f.credentials.has('orphan'));assert.equal(f.docs.size,0);assert.equal((await f.call({...body,username:'alumno003'})).status,200);});
test('admin cannot approve two historical duplicates; can block alternative and approve chosen',async()=>{const f=fake();f.seed('first01',{});f.seed('second01',{institutionalEmail:'ALUMNO@gruponostradamus.edu.pe'});const act=(id,reviewAction)=>f.call({action:'review',uid:id,reviewAction},'admin');assert.equal((await act('first01','activate')).error,'CUENTA_DUPLICADA');assert.equal((await act('second01','activate')).error,'CUENTA_DUPLICADA');assert.equal((await act('second01','block')).status,200);assert.equal((await act('first01','activate')).status,200);assert.equal(f.docs.get('users/first01').status,'active');assert.equal(f.docs.get('users/second01').status,'blocked');assert.equal((await act('second01','activate')).error,'CUENTA_BLOQUEADA');assert.equal((await f.call(body)).error,'CORREO_REGISTRADO');});
test('student cannot review; existing active profile stays unchanged',async()=>{const f=fake();f.seed('active01',{status:'active'});assert.equal((await f.call({action:'review',uid:'active01',reviewAction:'block'})).status,403);assert.equal(f.docs.get('users/active01').status,'active');});
test('matching stable Microsoft identity detects email changes',()=>{assert.equal(policy.existingResult([{id:'old',institutionalEmail:'old@gruponostradamus.edu.pe',microsoftUid:ms,username:'olduser',status:'active'}],{email,microsoftUid:ms}).exists,true);});
test('registration rejects reserved usernames and invalid passwords',()=>{assert.throws(()=>policy.validRegistration({...body,username:'administrador'}));assert.throws(()=>policy.validRegistration({...body,password:'weak'}));});

const remove=(f,id,confirmation=id,session='admin')=>f.call({action:'deleteRequest',uid:id,confirmUsername:confirmation},session);
test('delete needs admin and exact short username',async()=>{const f=fake();f.seed('first01',{});assert.equal((await remove(f,'first01','first01','ms')).status,403);assert.equal((await remove(f,'first01','wrong01')).status,400);assert(f.credentials.has('first01'));});
test('delete unapproved duplicate only, retain sibling and its locks, audit, and idempotency',async()=>{const f=fake();f.seed('first01',{});f.seed('second01',{});f.docs.set('usernames/first01',{uid:'first01'});f.docs.set('usernames/second01',{uid:'second01'});f.docs.set('nostracuenta_email_reservas/myhash',{uid:'second01'});f.docs.set('nostracuenta_microsoft_reservas/anotherhash',{uid:'first01'});assert.equal((await remove(f,'first01')).status,200);assert(!f.credentials.has('first01'));assert(!f.docs.has('users/first01'));assert(!f.docs.has('usernames/first01'));assert(!f.docs.has('nostracuenta_microsoft_reservas/anotherhash'));assert(f.docs.has('users/second01'));assert(f.docs.has('nostracuenta_email_reservas/myhash'));assert(f.credentials.has('second01'));assert.equal(f.docs.get('nostracuenta_eliminaciones/first01').state,'deleted');assert.equal((await remove(f,'first01')).status,200);assert.equal((await f.call({action:'review',uid:'second01',reviewAction:'activate'},'admin')).status,200);});
test('protect active, formerly approved, teachers, direct and inverse links, reports and academic data',async()=>{for(const data of [{status:'active'},{status:'blocked',approvedAt:123},{everActivated:true},{role:'teacher'},{dni:'12345678'}]){const f=fake();f.seed('first01',data);assert.equal((await remove(f,'first01')).status,409);assert(f.credentials.has('first01'));}for(const entry of [['nostraportal_vinculos/first01',{}],['nostraportal_vinculos_inversos/enrollment',{uid:'first01'}],['reportes_alumnos/first01/documentos/report',{}],['finanzas_docentes/teacher',{userUid:'first01'}]]){const f=fake();f.seed('first01',{});f.docs.set(...entry);assert.equal((await remove(f,'first01')).error,'DATOS_ACADEMICOS');assert(f.credentials.has('first01'));}});
test('protect a Microsoft-linked credential and mismatched email',async()=>{const f=fake();f.seed('first01',{});f.credentials.get('first01').providerData=[{providerId:'microsoft.com'}];assert.equal((await remove(f,'first01')).error,'CREDENCIAL_PROTEGIDA');assert(f.credentials.has('first01'));});
test('transient Auth failure locks review and is retryable',async()=>{const f=fake();f.seed('first01',{});f.failOnce();assert.equal((await remove(f,'first01')).status,500);assert.equal(f.docs.get('users/first01').status,'deleting');assert.equal((await f.call({action:'review',uid:'first01',reviewAction:'unblock'},'admin')).error,'ELIMINACION_EN_CURSO');assert.equal((await remove(f,'first01')).status,200);assert(!f.docs.has('users/first01'));});
test('orphan pending request with missing Auth can be removed, sibling unaffected',async()=>{const f=fake();f.seed('first01',{});f.seed('second01',{});f.credentials.delete('first01');assert.equal((await remove(f,'first01')).status,200);assert(f.credentials.has('second01'));});
test('concurrent activation and deletion cannot both succeed',async()=>{const f=fake();f.seed('first01',{});const result=await Promise.all([remove(f,'first01'),f.call({action:'review',uid:'first01',reviewAction:'activate'},'admin')]);assert.equal(result.filter(r=>r.status===200).length,1);});
const removeKeeping=(f,id,retainUid)=>f.call({action:'deleteRequest',uid:id,confirmUsername:id,retainUid},'admin');
test('historical duplicate downgraded to pending can be removed with explicit viable sibling',async()=>{
 const f=fake();f.seed('first01',{approvedAt:111,activatedAt:111});f.seed('second01',{everActivated:true,institutionalEmail:'ALUMNO@gruponostradamus.edu.pe'});
 assert.equal((await remove(f,'first01')).error,'CONSERVAR_CUENTA');
 assert.equal((await removeKeeping(f,'first01','second01')).status,200);
 assert(!f.credentials.has('first01'));assert(!f.docs.has('users/first01'));
 assert(f.credentials.has('second01'));assert.equal(f.docs.get('nostracuenta_eliminaciones/first01').retainedUsername,'second01');
 assert.equal((await remove(f,'second01')).error,'CONSERVAR_CUENTA');
 assert.equal((await f.call({action:'review',uid:'second01',reviewAction:'activate'},'admin')).status,200);
});
test('formerly approved blocked duplicate may be removed, currently active or linked never',async()=>{
 const f=fake();f.seed('first01',{status:'active',everActivated:true});f.seed('second01',{});
 assert.equal((await removeKeeping(f,'first01','second01')).error,'CUENTA_PROTEGIDA');
 await f.call({action:'review',uid:'first01',reviewAction:'block'},'admin');
 f.docs.set('nostraportal_vinculos/first01',{preinscripcionId:'test'});
 assert.equal((await removeKeeping(f,'first01','second01')).error,'DATOS_ACADEMICOS');
 f.docs.delete('nostraportal_vinculos/first01');
 assert.equal((await removeKeeping(f,'first01','second01')).status,200);
 assert(f.credentials.has('second01'));
});
test('historical deletion rejects missing, mismatched, blocked, teacher or disabled survivor',async()=>{
 for(const data of [{institutionalEmail:'otro@gruponostradamus.edu.pe'},{status:'blocked',blocked:true},{role:'teacher'},{status:'deleting',deletionPending:true}]){
  const f=fake();f.seed('first01',{approvedAt:111});f.seed('second01',data);
  assert.equal((await removeKeeping(f,'first01','second01')).error,'CONSERVAR_CUENTA');assert(f.credentials.has('first01'));
 }
 for(const state of ['missing','disabled','wrong-email']){
  const f=fake();f.seed('first01',{everActivated:true});f.seed('second01',{});
  if(state==='missing')f.credentials.delete('second01');else if(state==='disabled')f.credentials.get('second01').disabled=true;else f.credentials.get('second01').email='wrong@gruponostradamus.edu.pe';
  assert.equal((await removeKeeping(f,'first01','second01')).error,'CONSERVAR_CUENTA');assert(f.credentials.has('first01'));
 }
});
test('simultaneous reciprocal historical deletes preserve exactly one viable account',async()=>{
 const f=fake();f.seed('first01',{everActivated:true});f.seed('second01',{everActivated:true});
 const results=await Promise.all([removeKeeping(f,'first01','second01'),removeKeeping(f,'second01','first01')]);
 assert.equal(results.filter(r=>r.status===200).length,1);
 assert.equal(['first01','second01'].filter(id=>f.credentials.has(id)).length,1);
});
test('historical retry preserves selected survivor and blocks its deletion until completed',async()=>{
 const f=fake();f.seed('first01',{everActivated:true});f.seed('second01',{});f.seed('third01',{});
 f.failOnce();assert.equal((await removeKeeping(f,'first01','second01')).status,500);
 assert.equal((await remove(f,'second01')).error,'CUENTA_EN_CONSERVACION');
 assert.equal((await removeKeeping(f,'first01','third01')).error,'CONSERVAR_CUENTA');
 assert.equal((await remove(f,'first01')).status,200);
 assert.equal((await remove(f,'second01')).error,'CONSERVAR_CUENTA');
 assert(f.credentials.has('second01'));
});
