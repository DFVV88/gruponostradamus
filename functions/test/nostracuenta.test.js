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
 let pending=Promise.resolve(),creationCalls=0;
 const snapshot=(key)=>({id:key.split('/').at(-1),exists:docs.has(key),data:()=>structuredClone(docs.get(key))});
 function coll(name){return {doc(id){const key=name+'/'+id;return {key,get:async()=>snapshot(key)}},select(){return {name,get:async()=>scan(name)}},get:async()=>scan(name)};}
 function scan(name){return {docs:[...docs.keys()].filter(k=>k.startsWith(name+'/')).map(snapshot)};}
 const db={collection:coll,runTransaction(callback){
  const result=pending.then(async()=>{
   const writes=[];const tx={get:async x=>x.key?snapshot(x.key):scan(x.name),create:(x,v)=>writes.push(['create',x.key,v]),update:(x,v)=>writes.push(['update',x.key,v]),delete:x=>writes.push(['delete',x.key])};
   const value=await callback(tx);
   for(const [op,k,v] of writes){if(op==='create'){assert(!docs.has(k));docs.set(k,structuredClone(v));}else if(op==='update'){assert(docs.has(k));docs.set(k,{...docs.get(k),...structuredClone(v)});}else docs.delete(k);}
   return value;
  });pending=result.catch(()=>{});return result;
 }};
 const auth={verifyIdToken:async x=>{assert(authTokens.has(x));return authTokens.get(x);},getUser:async x=>{if(!credentials.has(x)){const e=new Error();e.code='auth/user-not-found';throw e;}return credentials.get(x);},
 createUser:async p=>{creationCalls++;if([...credentials.values()].some(x=>x.email===p.email)){const e=new Error();e.code='auth/email-already-exists';throw e;}credentials.set(p.uid,{...p,password:undefined});return credentials.get(p.uid);},
 updateUser:async (id,p)=>{credentials.set(id,{...credentials.get(id),...p});}};
 const old=Module._load;
 Module._load=function(name,...args){if(name==='firebase-functions/v2/https')return {onRequest:(_,f)=>f};if(name==='firebase-admin/app')return {getApps:()=>[],initializeApp:()=>({}),getApp:()=>({})};if(name==='firebase-admin/auth')return {getAuth:()=>auth};if(name==='firebase-admin/firestore')return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>123}};return old.call(this,name,...args)};
 let handler;try{delete require.cache[require.resolve('../nostracuenta')];handler=require('../nostracuenta').nostraCuentaApi;}finally{Module._load=old;}
 async function call(data,session='ms'){let status,payload;const res={set(){return this},status(n){status=n;return this},json(v){payload=v;return this}};await handler({method:'POST',headers:session?{authorization:'Bearer '+session}:{},body:data},res);return {status,...payload};}
 function seed(id,data){docs.set('users/'+id,{uid:id,username:id,institutionalEmail:email,microsoftVerified:true,status:'pending',blocked:false,...data});credentials.set(id,{uid:id,email:id+'@nostrachat.gruponostradamus.edu.pe',disabled:false});}
 return {docs,credentials,call,seed,creationCalls:()=>creationCalls};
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
