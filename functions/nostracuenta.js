'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const {getApps,initializeApp,getApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {createHash,randomUUID}=require('node:crypto');
const {PublicError,bodyOf,requirePost,send,clean}=require('./lib/common');
const policy=require('./lib/nostracuenta-policy');
const app=getApps().length?getApp():initializeApp();
const auth=getAuth(app),db=getFirestore(app);
const ADMIN_EMAIL='fernandodaniel8888@gmail.com';
const OPTIONS={region:'us-central1',cors:['https://gruponostradamus.edu.pe','https://www.gruponostradamus.edu.pe','https://dfvv88.github.io','http://localhost:5500','http://127.0.0.1:5500'],timeoutSeconds:45,memory:'256MiB',maxInstances:3,minInstances:0};
const hash=v=>createHash('sha256').update(v).digest('hex');
const users=db.collection('users');
// Legacy profiles were not indexed by normalized email. Read only identity/status fields,
// including records without createdAt, to avoid missing mixed-case historical duplicates.
const identities=users.select('institutionalEmail','microsoftUid','username','status','blocked');
const profiles=snap=>snap.docs.map(d=>({...d.data(),id:d.id}));
const emailRef=email=>db.collection('nostracuenta_email_reservas').doc(hash(email));
const msRef=uid=>db.collection('nostracuenta_microsoft_reservas').doc(hash(uid));
function err(status,code,message){throw new PublicError(status,code,message)}
async function tokenOf(req){
  const header=clean(req.headers.authorization),match=/^Bearer\s+(\S+)$/i.exec(header);
  if(!match)err(401,'INICIA_SESION','Primero verifica tu identidad.');
  try{return await auth.verifyIdToken(match[1],true);}
  catch(_){err(401,'SESION_INVALIDA','Vuelve a iniciar sesión.');}
}
async function inspect(identity){
  const [all,email,ms]=await Promise.all([identities.get(),emailRef(identity.email).get(),msRef(identity.microsoftUid).get()]);
  const result=policy.existingResult(profiles(all),identity);
  if(result.exists)return result;
  if(email.exists||ms.exists)return {exists:true,message:'Hay un registro previo o en proceso. Contacta a Coordinación para recuperarlo.'};
  return {exists:false};
}
async function register(identity,body){
  const input=policy.validRegistration(body);
  const uid=randomUUID(),e=emailRef(identity.email),m=msRef(identity.microsoftUid),u=db.collection('usernames').doc(input.username),p=users.doc(uid);
  const refs=[e,m,u];
  // All three reservations are serialized in the same Firestore transaction.
  // Reading the legacy collection in that transaction also protects against
  // existing accounts regardless of case or account status.
  await db.runTransaction(async tx=>{
    const [emails,ms,username,all]=await Promise.all([tx.get(e),tx.get(m),tx.get(u),tx.get(identities)]);
    if(emails.exists||ms.exists||policy.matching(profiles(all),identity).length)
      err(409,'CORREO_REGISTRADO','Tu correo institucional ya tiene una NostraCUENTA. Ingresa con tu usuario existente o contacta a Coordinación.');
    if(username.exists||profiles(all).some(x=>policy.emailOf(x.username)===input.username))
      err(409,'USUARIO_EXISTE','Ese usuario corto ya existe. Elige otro.');
    const reservation={uid,state:'creating',createdAt:FieldValue.serverTimestamp()};
    tx.create(e,reservation);tx.create(m,reservation);tx.create(u,{...reservation,institutionalEmail:identity.email});
  });
  try{
    // No user can enter before the Firestore profile has been committed.
    await auth.createUser({uid,email:input.authEmail,password:input.password,displayName:input.name,disabled:true});
  }catch(error){
    // Release only this operation's locks on a definite pre-creation failure.
    // Ambiguous failures are deliberately fail-closed for admin reconciliation.
    if(['auth/email-already-exists','auth/uid-already-exists','auth/invalid-password','auth/invalid-email'].includes(error?.code)){
      await db.runTransaction(async tx=>{
        const snaps=await Promise.all(refs.map(r=>tx.get(r)));
        for(let i=0;i<refs.length;i++)if(snaps[i].exists&&snaps[i].data().uid===uid&&snaps[i].data().state==='creating')tx.delete(refs[i]);
      });
      err(409,'USUARIO_NO_DISPONIBLE','No se puede utilizar ese usuario corto. Elige otro o consulta a Coordinación.');
    }
    throw error;
  }
  await db.runTransaction(async tx=>{
    const snaps=await Promise.all(refs.map(r=>tx.get(r)));
    if(snaps.some(s=>!s.exists||s.data().uid!==uid||s.data().state!=='creating'))
      err(409,'RESERVA_INCONSISTENTE','Tu registro requiere revisión de Coordinación.');
    const stamp=FieldValue.serverTimestamp();
    tx.create(p,{uid,username:input.username,usernameLower:input.username,authEmail:input.authEmail,institutionalEmail:identity.email,microsoftUid:identity.microsoftUid,microsoftVerified:true,name:input.name,role:input.role,roleLabel:input.role==='teacher'?'Docente':'Alumno',detail:input.detail,status:'pending',blocked:false,createdAt:stamp});
    for(const ref of refs)tx.update(ref,{state:'registered',updatedAt:stamp});
  });
  // A failure here leaves a complete pending profile with a disabled Auth user.
  // Admin can investigate it; the server never silently creates a second account.
  await auth.updateUser(uid,{disabled:false});
  return {created:true,username:input.username};
}
async function review(token,body){
  if(token.email_verified!==true||policy.emailOf(token.email)!==ADMIN_EMAIL)err(403,'NO_AUTORIZADO','Se requiere una sesión administrativa.');
  const uid=typeof body.uid==='string'?body.uid.trim():'',action=body.reviewAction;
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||!['activate','block','unblock','pending','rejected'].includes(action))err(400,'DATOS_INVALIDOS','Cuenta o acción inválida.');
  const ref=users.doc(uid);
  // Verify Authentication outside the transaction; do not activate a missing or disabled credential.
  if(action==='activate'){
    let credential;try{credential=await auth.getUser(uid);}catch(error){if(error?.code==='auth/user-not-found')err(409,'AUTH_NO_EXISTE','La cuenta no tiene credenciales en Authentication. Revisa su registro.');throw error;}
    if(credential.disabled)err(409,'AUTH_DESHABILITADO','La credencial está deshabilitada. Revisa su registro antes de aprobar.');
  }
  await db.runTransaction(async tx=>{
    const [doc,all]=await Promise.all([tx.get(ref),tx.get(identities)]);
    if(!doc.exists)err(404,'NO_EXISTE','La cuenta no existe.');
    const target={...doc.data(),id:doc.id},rows=profiles(all);
    policy.checkReview(rows,target,action);
    const stamp=FieldValue.serverTimestamp();
    const patch={updatedAt:stamp,reviewedAt:stamp,reviewedBy:token.email};
    if(action==='activate')Object.assign(patch,{status:'active',blocked:false,activatedAt:stamp,approvedAt:stamp,everActivated:true});
    else if(action==='block')Object.assign(patch,{status:'blocked',blocked:true,blockedAt:stamp});
    else if(action==='rejected')Object.assign(patch,{status:'rejected',blocked:true,blockedAt:stamp});
    else Object.assign(patch,{status:'pending',blocked:false,...(action==='unblock'?{unblockedAt:stamp}:{})});
    tx.update(ref,patch);
  });
  return {updated:true};
}
// Formerly approved duplicates require a verified surviving account. Academic records
// are never deleted. The durable audit/lock makes failures retryable, not destructive to siblings.
async function deleteRequest(token,body){
  if(token.email_verified!==true||policy.emailOf(token.email)!==ADMIN_EMAIL)err(403,'NO_AUTORIZADO','Se requiere una sesión administrativa.');
  const uid=typeof body.uid==='string'?body.uid.trim():'';
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||uid===token.uid)err(400,'DATOS_INVALIDOS','Cuenta inválida.');
  const ref=users.doc(uid),audit=db.collection('nostracuenta_eliminaciones').doc(uid);
  const references=[
    db.collection('nostraportal_vinculos').doc(uid),
    db.collection('nostraportal_vinculos_inversos').where('uid','==',uid).limit(1),
    db.collection('reportes_alumnos').doc(uid),
    db.collection('reportes_alumnos').doc(uid).collection('documentos').limit(1),
    db.collection('finanzas_docentes').where('userUid','==',uid).limit(1)
  ];
  const previousAudit=await audit.get();
  const priorRetained=previousAudit.exists&&previousAudit.data().state==='deleting'?previousAudit.data().retainedUid:'';
  const requestedRetained=typeof body.retainUid==='string'?body.retainUid.trim():'';
  const retainUid=priorRetained||requestedRetained;
  if((retainUid&&!/^[A-Za-z0-9_-]{1,128}$/.test(retainUid))||retainUid===uid||(priorRetained&&requestedRetained&&priorRetained!==requestedRetained))
    err(400,'CONSERVAR_CUENTA','Selecciona una cuenta diferente para conservar. Si es un reintento, conserva la elección original.');
  const retainedRef=retainUid?users.doc(retainUid):null;
  const retainingAudits=db.collection('nostracuenta_eliminaciones').where('retainedUid','==',uid);
  let credential,retainedCredential;
  if(retainUid)try{retainedCredential=await auth.getUser(retainUid);}catch(error){if(error?.code!=='auth/user-not-found')throw error;}
  try{credential=await auth.getUser(uid);}catch(error){if(error?.code!=='auth/user-not-found')throw error;}
  const username=await db.runTransaction(async tx=>{
    const [p,a,retaining,retained,...links]=await Promise.all([tx.get(ref),tx.get(audit),tx.get(retainingAudits),retainedRef?tx.get(retainedRef):Promise.resolve(null),...references.map(r=>tx.get(r))]);
    if(!p.exists){
      if(a.exists&&a.data().state==='deleted'&&a.data().username===body.confirmUsername)return null;
      err(404,'NO_EXISTE','La solicitud no existe.');
    }
    const name=policy.checkDeletion(p.data(),body.confirmUsername);
    if(retaining.docs.some(d=>d.data().state==='deleting'))
      err(409,'CUENTA_EN_CONSERVACION','Esta cuenta está protegida mientras se elimina otra duplicada. Finaliza primero esa eliminación.');
    // A previously approved account (or a survivor chosen in a previous cleanup)
    // must not be deleted without an independently viable, explicitly selected sibling.
    const target={...p.data(),id:uid};
    const needsRetained=policy.wasApproved(target)||retaining.docs.some(d=>d.data().state==='deleted');
    let retainedUsername='';
    if(needsRetained||retainUid){
      if(!retained?.exists)err(409,'CONSERVAR_CUENTA','Debes seleccionar la otra cuenta del mismo alumno que deseas conservar.');
      retainedUsername=policy.checkRetained(target,{...retained.data(),id:retained.id},retainedCredential);
    }
    if(links.some(x=>x.exists||x.docs?.length)||p.data().preinscripcionId||p.data().matriculaId||p.data().dni||p.data().confirmedDni)
      err(409,'DATOS_ACADEMICOS','Esta cuenta tiene datos o vínculos académicos y no puede eliminarse desde aquí.');
    if(credential&&(policy.emailOf(credential.email)!==name+policy.INTERNAL||(credential.providerData||[]).some(x=>x.providerId!=='password')))
      err(409,'CREDENCIAL_PROTEGIDA','La credencial no es una NostraCUENTA corta independiente. No se ha eliminado nada.');
    if(a.exists&&(a.data().state!=='deleting'||a.data().username!==name||p.data().status!=='deleting'||(a.data().retainedUid||'')!==(retainUid||'')))
      err(409,'AUDITORIA_INCONSISTENTE','La solicitud requiere revisión técnica.');
    if(!a.exists){
      const stamp=FieldValue.serverTimestamp();
      tx.create(audit,{uid,username:name,state:'deleting',requestedBy:token.email,requestedAt:stamp,previousStatus:p.data().status,previouslyApproved:policy.wasApproved(target),...(retainUid?{retainedUid:retainUid,retainedUsername}: {})});
      tx.update(ref,{status:'deleting',blocked:true,deletionPending:true,updatedAt:stamp});
    }
    return name;
  });
  if(username===null)return {deleted:true};
  // A missing Auth user is safe: either an orphaned request or a retry after Auth deletion.
  try{await auth.deleteUser(uid);}catch(error){if(error?.code!=='auth/user-not-found')throw error;}
  await db.runTransaction(async tx=>{
    const ownership=['usernames','nostracuenta_email_reservas','nostracuenta_microsoft_reservas'].map(name=>db.collection(name).where('uid','==',uid));
    const [p,a,...locks]=await Promise.all([tx.get(ref),tx.get(audit),...ownership.map(r=>tx.get(r))]);
    if(!p.exists&&a.exists&&a.data().state==='deleted')return;
    if(!p.exists||!a.exists||a.data().state!=='deleting'||p.data().status!=='deleting'||a.data().username!==username)
      err(409,'ELIMINACION_INCONSISTENTE','El registro requiere revisión técnica; no se liberaron reservas ajenas.');
    for(const snap of locks)for(const lock of snap.docs)if(lock.data().uid===uid)tx.delete(lock.ref);
    tx.delete(ref);
    tx.update(audit,{state:'deleted',deletedAt:FieldValue.serverTimestamp(),deletedBy:token.email});
  });
  return {deleted:true};
}
exports.nostraCuentaApi=onRequest(OPTIONS,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
    requirePost(req);
    const body=bodyOf(req),token=await tokenOf(req);
    if(body.action==='deleteRequest')return send(res,200,await deleteRequest(token,body));
    if(body.action==='review')return send(res,200,await review(token,body));
    if(!['inspect','register'].includes(body.action))err(400,'ACCION_INVALIDA','Acción inválida.');
    const user=await auth.getUser(token.uid),identity=policy.microsoftIdentity(token,user);
    return send(res,200,body.action==='inspect'?await inspect(identity):await register(identity,body));
  }catch(error){
    if(error instanceof PublicError)return send(res,error.status,{error:error.code,message:error.message});
    // Never log credentials, bearer tokens or request bodies.
    console.error('nostraCuentaApi:',String(error?.code||'unexpected').slice(0,100));
    return send(res,500,{error:'ERROR_INTERNO',message:'No se pudo completar. Si el registro está en proceso, contacta a Coordinación.'});
  }
});
