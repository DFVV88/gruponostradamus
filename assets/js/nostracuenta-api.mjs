// Only HTTPS and signed Firebase ID tokens; credentials never stored in this module.
const URL='https://us-central1-nostrachat-grupo-nostradamus.cloudfunctions.net/nostraCuentaApi';
export async function accountApi(token,action,data={}){
  const response=await fetch(URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({...data,action}),cache:'no-store'});
  let result;try{result=await response.json();}catch(_){throw new Error('No se pudo conectar con el servicio de NostraCUENTA. Intenta de nuevo.');}
  if(!response.ok||!result.ok){const error=new Error(result.message||'No se pudo completar la solicitud.');error.code=result.error||'ERROR_SERVIDOR';throw error;}
  return result;
}
export function accountEmail(value){return String(value||'').trim().toLowerCase();}
export function accountBlocked(account){return account.blocked===true||account.status==='blocked';}
export function duplicateMatches(account,accounts){
  const email=accountEmail(account.institutionalEmail),ms=account.microsoftUid;
  return accounts.filter(other=>other.id!==account.id&&((email&&accountEmail(other.institutionalEmail)===email)||(ms&&ms===other.microsoftUid)));
}
