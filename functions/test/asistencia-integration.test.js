'use strict';
// Pruebas de handlers reales con Firebase simulado en memoria, sin credenciales
// ni red. No sustituyen las pruebas de emulador o producción.
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createRequire}=require('node:module');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const dir=path.join(__dirname,'..');
function harness(){
 let now=Date.parse('2026-12-18T13:15:00Z'); // viernes, 08:15 en Lima
 const RealDate=Date;
 class FixedDate extends RealDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const stamp=ms=>({toMillis:()=>ms,toDate:()=>new RealDate(ms)});
 const collections=new Map();
 function map(name){if(!collections.has(name))collections.set(name,new Map());return collections.get(name);}
 function ref(name,id){
  const collection=map(name);
  return {id,collection:n=>query(name+'/'+id+'/'+n),
   async get(){const exists=collection.has(id);return {id,exists,data:()=>collection.get(id),ref:this};},
   async set(data,options){const saved=options?.merge?{...collection.get(id)}:{};for(const [k,v] of Object.entries(data))saved[k]=v?.__inc!==undefined?(saved[k]||0)+v.__inc:v;collection.set(id,saved);},
   async update(data){if(!collection.has(id))throw Error('missing doc');await this.set(data,{merge:true});}
  };
 }
 function query(name,filters=[],max=Infinity){
  return {doc:id=>ref(name,id),where:(field,op,value)=>{assert.equal(op,'==');return query(name,[...filters,[field,value]],max);},limit:n=>query(name,filters,n),
   async get(){const ids=[...map(name)].filter(([,d])=>filters.every(([k,v])=>d[k]===v)).slice(0,max).map(([id])=>id);const docs=await Promise.all(ids.map(id=>ref(name,id).get()));return {docs,size:docs.length,empty:docs.length===0};}};
 }
 const db={collection:query,runTransaction:async callback=>{
   const writes=[];const result=await callback({get:r=>r.get(),set:(r,d)=>writes.push(()=>r.set(d)),update:(r,d)=>writes.push(()=>r.update(d))});
   for(const write of writes)await write();return result;
 }};
 function load(file){
  const absolute=path.join(dir,file),source=fs.readFileSync(absolute,'utf8'),native=createRequire(absolute);
  const adminEmail=source.match(/const ADMIN_EMAIL\s*=\s*'([^']+)'/)?.[1];
  const requireStub=id=>{
   if(id==='firebase-functions/v2/https')return {onRequest:(_options,fn)=>fn};
   if(id==='firebase-functions/logger')return {error(){}};
   if(id==='firebase-admin/app')return {getApps:()=>[{}],getApp:()=>({}),initializeApp:()=>({})};
   if(id==='firebase-admin/auth')return {getAuth:()=>({verifyIdToken:async(token,revoked)=>{
    assert.equal(revoked,true);if(token==='admin')return {uid:'fake-admin',email:adminEmail,email_verified:true};if(token==='student')return {uid:'fake_student_uid1',email:'test@example.invalid',email_verified:true};throw Error('bad token');
   }})};
   if(id==='firebase-admin/firestore')return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>stamp(now),increment:n=>({__inc:n})},Timestamp:{now:()=>stamp(now),fromMillis:stamp}};
   if(id==='./lib/nostrareportes-policy')return {authorizedDoc:()=>false};
   return native(id);
  };
  const module={exports:{}};
  vm.runInNewContext(source,{require:requireStub,exports:module.exports,module,Date:FixedDate,Intl,console:{error(){}},Buffer},{filename:absolute});return module.exports;
 }
 const endpoints=load('asistencia.js'),portal=load('nostraportal.js');
 async function call(fn,body,token){
  let status,value;await fn({method:'POST',body,headers:token?{authorization:'Bearer '+token}:{}},{status(s){status=s;return this;},json(v){value=v;return this;}});
  return {status,body:value};
 }
 function seed(name,id,data){map(name).set(id,data);}
 const student={matriculaAprobada:true,estado:'matriculado',dni:'12345678',nombre:'Alumno ficticio',ciclo:'Power',turno:'Mañana'};
 const teacher={numeroDocumento:'23456789',nombre:'Docente ficticio',cursoPrincipal:'Física',estado:'activo'};
 seed('preinscripciones','fake_enrollment1',student);seed('finanzas_docentes','fake_teacher1',teacher);
 seed('asistencia_personas','fake_staff1',{dni:'34567890',nombre:'Personal ficticio',tipo:'administrativo',activo:true});
 seed('asistencia_config','general',{activo:true,horaGeneral:'08:00',toleranciaGeneral:10,modoRegistro:'entrada'});
 seed('users','fake_student_uid1',{role:'student',status:'active'});
 seed('nostraportal_vinculos','fake_student_uid1',{preinscripcionId:'fake_enrollment1'});
 seed('nostraportal_vinculos_inversos','fake_enrollment1',{uid:'fake_student_uid1'});
 const qr='a'.repeat(48),expired='b'.repeat(48);
 seed('asistencia_tokens',qr,{activo:true,expiresAt:stamp(now+3*86400000),sede:'Pruebas'});
 seed('asistencia_tokens',expired,{activo:true,expiresAt:stamp(now-1)});
 const api=(body,token='admin')=>call(endpoints.asistenciaAdmin,body,token);
 const register=body=>call(endpoints.asistenciaRegistrar,body);
 const studentState=(token='student')=>call(portal.nostraportalApi,{action:'student_state'},token);
 return {api,register,studentState,seed,map,qr,expired,setTime:iso=>{now=Date.parse(iso);}};
}
const personal={horaIngreso:'08:00',toleranciaMinutos:0,modoRegistro:'entrada'};
const fri={sinHorario:false,horaIngreso:'08:30',toleranciaMinutos:0,modoRegistro:'entrada'};
test('handlers: lista institucional protegida y regla semanal validada y persistida',async()=>{
 const h=harness();
 assert.equal((await h.api({action:'institution_roster'},'student')).status,403);
 const list=await h.api({action:'institution_roster'});assert.equal(list.status,200);
 assert.deepEqual(Array.from(list.body.data.rows.map(r=>r.tipo)).sort(),['administrativo','alumno','docente']);
 const payload={action:'save_person_rule',personId:'fake_teacher1',source:'finanzas_docentes'};
 assert.equal((await h.api({...payload,personal:{...personal,semana:{9:fri}}})).status,400);
 assert.equal((await h.api({...payload,personal:{...personal,semana:{5:fri}}},'student')).status,403);
 assert.equal((await h.api({...payload,source:'users',personal})).status,400);
 assert.equal((await h.api({...payload,personal:{...personal,semana:{5:fri}}})).status,200);
 const saved=h.map('asistencia_reglas_personales').get(hash('23456789'));
 assert.equal(saved.actualizadoPorUid,'fake-admin');assert.equal(saved.semana['5'].horaIngreso,'08:30');
 const result=await h.api({...payload,action:'get_person_rule'});assert.equal(result.body.data.efectivo.horaIngreso,'08:30');
});
test('handlers: QR aplica viernes y domingo sin horario, conserva registros y evita duplicados',async()=>{
 const h=harness(),off={sinHorario:true,horaIngreso:null,toleranciaMinutos:null,modoRegistro:null};
 await h.api({action:'save_person_rule',personId:'fake_teacher1',source:'finanzas_docentes',personal:{...personal,semana:{5:fri,0:off}}});
 assert.equal((await h.register({dni:'23456789',token:h.expired})).status,410);
 const mark=await h.register({dni:'23456789',token:h.qr});assert.equal(mark.status,200);assert.equal(mark.body.asistencia.estado,'puntual');
 const duplicate=await h.register({dni:'23456789',token:h.qr});assert.equal(duplicate.body.asistencia.duplicado,true);assert.equal(h.map('asistencia_registros').size,1);
 h.setTime('2026-12-20T20:00:00Z');
 const sunday=await h.register({dni:'23456789',token:h.qr});assert.equal(sunday.body.asistencia.estado,'sin_horario');assert.equal(sunday.body.asistencia.minutosTardanza,0);
 assert.equal(h.map('asistencia_registros').get(hash('2026-12-18|23456789')).horaProgramada,'08:30');
});
test('handlers: entrada manual se refleja solo en NostraCUENTA vinculada y pausa impide nuevas marcaciones',async()=>{
 const h=harness();
 const manual={action:'institution_entry',personId:'fake_enrollment1',source:'preinscripciones',date:'2026-12-18'};
 assert.equal((await h.api(manual,'student')).status,403);assert.equal((await h.api({...manual,date:'2026-12-17'})).status,409);
 const mark=await h.api(manual);assert.equal(mark.status,200);
 assert.equal((await h.api(manual)).body.data.duplicado,true);
 const record=h.map('asistencia_registros').get(hash('2026-12-18|12345678'));assert.equal(record.registradoPorUid,'fake-admin');
 await h.register({dni:'23456789',token:h.qr});
 const state=await h.studentState();assert.equal(state.status,200);assert.equal(state.body.data.asistencias.length,1);
 assert.equal(state.body.data.asistencias[0].fecha,'2026-12-18');assert.equal(state.body.data.asistencias[0].dni,undefined);
 assert.equal((await h.studentState('invalid')).status,401);
 h.seed('asistencia_config','general',{activo:false});
 assert.equal((await h.register({dni:'34567890',token:h.qr})).status,503);
 assert.equal(h.map('asistencia_registros').size,2);
});

test('handlers: salida manual respeta entrada previa, tiempo mínimo, autor y duplicación',async()=>{
 const h=harness();
 const payload={personId:'fake_staff1',source:'asistencia_personas',date:'2026-12-18'};
 assert.equal((await h.api({...payload,action:'institution_exit'})).status,409);
 await h.api({...payload,action:'institution_entry'});
 assert.equal((await h.api({...payload,action:'institution_exit'})).status,409);
 h.setTime('2026-12-18T18:30:00Z');
 const exit=await h.api({...payload,action:'institution_exit'});assert.equal(exit.status,200);assert.equal(exit.body.data.movimiento,'salida');
 const stored=h.map('asistencia_registros').get(hash('2026-12-18|34567890'));
 assert.equal(stored.salidaHora,'13:30:00');assert.equal(stored.salidaPorUid,'fake-admin');
 assert.equal((await h.api({...payload,action:'institution_exit'})).body.data.duplicado,true);
 assert.equal(h.map('asistencia_registros').size,1);
});
