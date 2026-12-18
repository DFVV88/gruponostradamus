'use strict';
const {PublicError,clean}=require('./common');
const DOMAIN='@gruponostradamus.edu.pe';
const INTERNAL='@nostrachat.gruponostradamus.edu.pe';
const RESERVED=new Set(['admin','administrador','docente','alumno','nostradamus','damus','soporte','root','moderador']);
const emailOf=v=>typeof v==='string'?v.trim().toLowerCase():'';
const institutional=v=>/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@gruponostradamus\.edu\.pe$/.test(emailOf(v))&&emailOf(v).length<=160;
const blocked=p=>p.blocked===true||p.status==='blocked';
function reject(status,code,message){throw new PublicError(status,code,message)}
function microsoftIdentity(token,user,nowSeconds=Math.floor(Date.now()/1000)){
  if(!token||!user||user.disabled||token.uid!==user.uid||token.firebase?.sign_in_provider!=='microsoft.com')
    reject(403,'MICROSOFT_REQUERIDO','Primero valida tu correo con Microsoft 365.');
  if(!Number.isFinite(token.auth_time)||nowSeconds-token.auth_time>900||token.auth_time>nowSeconds+60)
    reject(401,'MICROSOFT_EXPIRADO','Vuelve a verificar tu correo institucional con Microsoft 365.');
  const email=emailOf(token.email);
  const provider=(user.providerData||[]).find(p=>p.providerId==='microsoft.com');
  const identities=token.firebase?.identities?.['microsoft.com'];
  if(!institutional(email)||!provider||!provider.uid||!Array.isArray(identities)||!identities.includes(provider.uid)||emailOf(provider.email)!==email||emailOf(user.email)!==email)
    reject(403,'CORREO_NO_VALIDADO','Usa tu correo institucional de Microsoft 365. Si no puedes verificarlo, contacta a Coordinación.');
  return {email,microsoftUid:provider.uid};
}
function validRegistration(body){
  const username=emailOf(body.username),name=clean(body.name),role=body.role||'student',detail=clean(body.detail||'NostraCUENTA'),password=body.password;
  if(!/^[a-z0-9._]{5,20}$/.test(username)||RESERVED.has(username))reject(400,'USUARIO_INVALIDO','Usuario corto inválido: usa de 5 a 20 caracteres (letras, números, punto o guion bajo).');
  if(name.length<5||name.length>80||detail.length<3||detail.length>80||!['student','teacher'].includes(role))reject(400,'DATOS_INVALIDOS','Comprueba tus nombres, apellidos y datos académicos.');
  if(typeof password!=='string'||password.length<8||password.length>128||!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/.test(password))reject(400,'CLAVE_INVALIDA','La contraseña debe tener de 8 a 128 caracteres, una mayúscula, una minúscula y un número.');
  return {username,name,role,detail,password,authEmail:username+INTERNAL};
}
function matching(rows,identity){
  return rows.filter(p=>emailOf(p.institutionalEmail)===identity.email||(identity.microsoftUid&&p.microsoftUid===identity.microsoftUid));
}
function existingResult(rows,identity){
  const found=matching(rows,identity);
  if(!found.length)return {exists:false};
  if(found.length>1)return {exists:true,duplicate:true,message:'Tu correo institucional ya tiene cuentas registradas. Contacta a Coordinación para recuperar una sola cuenta.'};
  const p=found[0];
  return {exists:true,username:typeof p.username==='string'&&/^[a-z0-9._]{5,20}$/.test(p.username)?p.username:'',status:blocked(p)?'blocked':p.status==='active'?'active':'pending',message:'Tu correo institucional ya tiene una NostraCUENTA registrada. Ingresa con tu usuario existente o contacta a Coordinación.'};
}
function checkReview(rows,target,action){
  if(!['activate','block','unblock','pending','rejected'].includes(action))reject(400,'ACCION_INVALIDA','Acción administrativa inválida.');
  if(target.status==='deleting'||target.deletionPending===true)reject(409,'ELIMINACION_EN_CURSO','Esta cuenta tiene una eliminación en curso. Finalízala antes de realizar otra acción.');
  if(action!=='activate')return;
  if(blocked(target))reject(409,'CUENTA_BLOQUEADA','Desbloquea primero la cuenta y déjala pendiente.');
  if(!institutional(target.institutionalEmail))reject(409,'CORREO_INVALIDO','Revisa el correo institucional antes de aprobar la cuenta.');
  const siblings=matching(rows,{email:emailOf(target.institutionalEmail),microsoftUid:target.microsoftUid}).filter(p=>p.id!==target.id);
  if(siblings.some(p=>!blocked(p)))reject(409,'CUENTA_DUPLICADA','Hay otra cuenta no bloqueada con la misma identidad. Bloquea primero las alternativas y conserva solo la cuenta correcta.');
}
const wasApproved=p=>Boolean(p.activatedAt||p.approvedAt||p.approved===true||p.everActivated===true);
function checkDeletion(target,confirmation){
  if(target.role!=='student'||!['pending','blocked','rejected','deleting'].includes(target.status)||(wasApproved(target)&&target.status==='rejected'))
    reject(409,'CUENTA_PROTEGIDA','Sólo se pueden eliminar solicitudes de alumno pendientes o bloqueadas. Si está activa, pásala a pendiente primero.');
  const username=emailOf(target.username||target.usernameLower);
  if(!/^[a-z0-9._]{5,20}$/.test(username)||confirmation!==username||!institutional(target.institutionalEmail))
    reject(400,'CONFIRMACION_INVALIDA','Escribe exactamente el usuario corto de la solicitud que quieres eliminar.');
  if(target.authEmail&&emailOf(target.authEmail)!==username+INTERNAL)
    reject(409,'CREDENCIAL_PROTEGIDA','La credencial no corresponde al usuario corto. Solicita revisión técnica.');
  return username;
}
function checkRetained(target,retained,credential){
  const username=emailOf(retained?.username||retained?.usernameLower);
  const same=retained&&institutional(retained.institutionalEmail)&&
    (emailOf(retained.institutionalEmail)===emailOf(target.institutionalEmail)||(target.microsoftUid&&retained.microsoftUid===target.microsoftUid));
  if(!same||retained.id===target.id||retained.role!=='student'||!['pending','active'].includes(retained.status)||blocked(retained)||retained.deletionPending===true||
    !/^[a-z0-9._]{5,20}$/.test(username)||!credential||credential.uid!==retained.id||credential.disabled||emailOf(credential.email)!==username+INTERNAL||
    (credential.providerData||[]).some(p=>p.providerId!=='password'))
    reject(409,'CONSERVAR_CUENTA','Selecciona otra NostraCUENTA del mismo alumno, pendiente o activa y con credencial válida, para conservar.');
  return username;
}
module.exports={checkDeletion,checkRetained,wasApproved,DOMAIN,INTERNAL,emailOf,institutional,blocked,microsoftIdentity,validRegistration,matching,existingResult,checkReview};
