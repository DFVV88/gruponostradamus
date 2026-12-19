import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';

const firebaseConfig = {
  apiKey:'AIzaSyCO5jiS9vcEMmBMkGoD5XnNPm_OQILehkM',
  authDomain:'nostrachat-grupo-nostradamus.firebaseapp.com',
  projectId:'nostrachat-grupo-nostradamus',
  storageBucket:'nostrachat-grupo-nostradamus.firebasestorage.app',
  messagingSenderId:'869749182265',
  appId:'1:869749182265:web:5f5c9174680585f142e2e8'
};
const ADMIN_EMAIL = 'fernandodaniel8888@gmail.com';
const ADMIN_ENDPOINT = 'https://us-central1-nostrachat-grupo-nostradamus.cloudfunctions.net/asistenciaAdmin';
const PUBLIC_ENDPOINT = 'https://us-central1-nostrachat-grupo-nostradamus.cloudfunctions.net/asistenciaRegistrar';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
const $ = id => document.getElementById(id);
const clean = value => String(value == null ? '' : value).replace(/\s+/g,' ').trim();
const esc = value => clean(value).replace(/[&<>'\"]/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','\"':'&quot;'}[char]));

let currentUser = null;
let state = null;
let currentToken = null;
let qrTimer = null;
let qrCountdownTimer = null;
let tokenGeneration = false;
let stateLoading = false;
let roster = null, rosterBusy = false, rosterGeneration = 0;
let selectedPersonalRule = null, personalRuleBusy = false, personalRuleGeneration = 0;

function localDate(){
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const map = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type,p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function dateTimeLabel(value){
  if(!value) return '-';
  const date = new Date(value);
  if(Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('es-PE',{timeZone:'America/Lima',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
}

function message(id,type,text){
  const element = $(id);
  if(!element) return;
  element.className = `msg show ${type}`;
  element.textContent = text;
}

function clearMessage(id){
  const element = $(id);
  if(element) element.className = 'msg';
}

async function adminApi(action,payload={}){
  if(!currentUser) throw new Error('LOGIN_REQUERIDO');
  const idToken = await currentUser.getIdToken();
  const response = await fetch(ADMIN_ENDPOINT,{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':`Bearer ${idToken}`},
    body:JSON.stringify({action,...payload})
  });
  const body = await response.json().catch(() => ({}));
  if(!response.ok || !body.ok){
    const error = new Error(body.message || 'No se pudo completar la operación.');
    error.code = body.error || 'ERROR';
    throw error;
  }
  return body.data;
}

async function publicRegister(dni){
  if(!currentToken?.token) throw new Error('Genera un QR vigente primero.');
  const response = await fetch(PUBLIC_ENDPOINT,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({dni,token:currentToken.token})
  });
  const body = await response.json().catch(() => ({}));
  if(!response.ok || !body.ok){
    const error = new Error(body.message || 'No se pudo registrar.');
    error.code = body.error || 'ERROR';
    throw error;
  }
  return body.asistencia;
}

function setAdminVisible(visible){
  $('auth-card').classList.toggle('hidden',visible);
  $('admin-panel').classList.toggle('hidden',!visible);
  $('logout-btn').classList.toggle('hidden',!visible);
}

function ensureModeOptions(){
  const select = $('cfg-modo');
  if(!select || select.querySelector('option[value="salida"]')) return;
  const option = document.createElement('option');
  option.value = 'salida';
  option.textContent = 'Solo salida';
  const entradaSalida = select.querySelector('option[value="entrada_salida"]');
  select.insertBefore(option,entradaSalida || null);
}

function injectDirectoryStyles(){
  if(document.getElementById('directory-enhancements-style')) return;
  const style = document.createElement('style');
  style.id = 'directory-enhancements-style';
  style.textContent = `
    .directory-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 12px}
    .directory-toolbar input,.directory-toolbar select{border:1px solid var(--line);border-radius:12px;padding:9px 10px;font:inherit;font-size:11px;background:#fbfdfe;min-width:150px}
    .directory-toolbar .directory-search{flex:1;min-width:220px}
    .directory-quick{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
    .directory-quick .btn{padding:9px 11px}
    #person-form.directory-form{grid-template-columns:1fr 1.35fr .85fr 1.1fr 1.1fr auto}
    #person-form.directory-form .person-cycle-field.is-hidden{display:none}
    .pending-action{white-space:nowrap}
    .pending-action .btn{padding:7px 10px;font-size:9px}
    .directory-focus{outline:3px solid rgba(7,140,149,.14);outline-offset:4px;border-radius:14px}
    .directory-origin{font-size:8px;font-weight:900;color:#647482}
    @media(max-width:1180px){#person-form.directory-form{grid-template-columns:1fr 1fr 1fr}.directory-quick{margin-left:0}}
    @media(max-width:680px){#person-form.directory-form{grid-template-columns:1fr}.directory-toolbar>*{width:100%}.directory-quick{width:100%}.directory-quick .btn{flex:1}}
  `;
  document.head.appendChild(style);
}

function updatePersonFieldLabels(){
  const type = $('person-type')?.value || '';
  const detail = $('person-detail');
  const detailLabel = detail?.closest('label');
  const detailSpan = detailLabel?.querySelector('span');
  const cycleField = document.querySelector('.person-cycle-field');
  const cycleSpan = cycleField?.querySelector('span');
  const cycleInput = $('person-cycle');
  if(!detail || !detailSpan || !cycleField || !cycleSpan || !cycleInput) return;

  cycleField.classList.remove('is-hidden');
  if(type === 'docente'){
    detailSpan.textContent = 'Curso / especialidad';
    detail.placeholder = 'Ej. Física';
    cycleSpan.textContent = 'Ciclo / programa';
    cycleInput.placeholder = 'Ej. NostraPOWER';
  }else if(type === 'alumno'){
    detailSpan.textContent = 'Grupo / turno';
    detail.placeholder = 'Ej. Mañana A';
    cycleSpan.textContent = 'Ciclo / programa';
    cycleInput.placeholder = 'Ej. NostraWEEKEND';
  }else if(type === 'administrativo'){
    detailSpan.textContent = 'Cargo / área';
    detail.placeholder = 'Ej. Recepción';
    cycleInput.value = '';
    cycleField.classList.add('is-hidden');
  }else{
    detailSpan.textContent = 'Curso / ciclo / cargo';
    detail.placeholder = 'Selecciona primero el tipo';
    cycleSpan.textContent = 'Ciclo / programa';
    cycleInput.placeholder = 'Opcional';
  }
}

function resetPersonForm(type=''){
  const form = $('person-form');
  if(!form) return;
  form.reset();
  $('person-type').value = type;
  $('person-dni').readOnly = false;
  $('person-dni').dataset.pendingLink = '';
  updatePersonFieldLabels();
  clearMessage('person-msg');
}

function focusPersonForm(){
  const form = $('person-form');
  if(!form) return;
  form.classList.add('directory-focus');
  form.scrollIntoView({behavior:'smooth',block:'center'});
  window.setTimeout(() => form.classList.remove('directory-focus'),1800);
}

function prefillPending(dni){
  resetPersonForm('');
  $('person-dni').value = String(dni || '').replace(/\D/g,'').slice(0,12);
  $('person-dni').readOnly = true;
  $('person-dni').dataset.pendingLink = '1';
  message('person-msg','info',`DNI ${$('person-dni').value} listo para vincular. Selecciona Alumno, Docente o Administrativo y completa sus datos.`);
  focusPersonForm();
  $('person-type').focus();
}

function enhanceDirectoryUi(){
  const form = $('person-form');
  const pendingBody = $('pending-body');
  if(!form || form.dataset.enhanced === '1') return;
  form.dataset.enhanced = '1';
  injectDirectoryStyles();

  const section = form.closest('.section');
  const title = section?.querySelector('.section-head h2');
  const subtitle = section?.querySelector('.section-head p');
  if(title) title.textContent = 'Directorio institucional de asistencia';
  if(subtitle) subtitle.textContent = 'Identifica manualmente alumnos, docentes y administrativos que aún no estén completos en otros módulos. La asistencia y el historial quedan vinculados por DNI.';

  const typeSelect = $('person-type');
  if(typeSelect && !typeSelect.querySelector('option[value=""]')){
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Seleccionar tipo...';
    typeSelect.insertBefore(placeholder,typeSelect.firstChild);
    typeSelect.value = '';
    typeSelect.required = true;
  }

  const detailLabel = $('person-detail')?.closest('label');
  if(detailLabel && !$('person-cycle')){
    const cycleLabel = document.createElement('label');
    cycleLabel.className = 'person-cycle-field';
    cycleLabel.innerHTML = '<span>Ciclo / programa</span><input id="person-cycle" maxlength="120" placeholder="Opcional">';
    detailLabel.insertAdjacentElement('afterend',cycleLabel);
  }

  form.classList.add('directory-form');
  const submitButton = form.querySelector('button[type="submit"]');
  if(submitButton) submitButton.textContent = 'Guardar persona';

  const toolbar = document.createElement('div');
  toolbar.className = 'directory-toolbar';
  toolbar.innerHTML = `
    <input class="directory-search" id="people-search" placeholder="Buscar por nombre, DNI, curso, ciclo o cargo">
    <select id="people-type-filter">
      <option value="">Todos los tipos</option>
      <option value="alumno">Alumnos</option>
      <option value="docente">Docentes</option>
      <option value="administrativo">Administrativos</option>
    </select>
    <div class="directory-quick">
      <button class="btn btn-light" type="button" data-new-person="alumno">+ Alumno</button>
      <button class="btn btn-light" type="button" data-new-person="docente">+ Docente</button>
      <button class="btn btn-light" type="button" data-new-person="administrativo">+ Administrativo</button>
    </div>`;
  form.parentNode.insertBefore(toolbar,form);

  const peopleTable = $('people-body')?.closest('table');
  if(peopleTable){
    peopleTable.style.minWidth = '820px';
    const row = peopleTable.querySelector('thead tr');
    if(row) row.innerHTML = '<th>Persona</th><th>DNI</th><th>Tipo</th><th>Curso / ciclo / cargo</th><th>Origen</th><th>Estado</th>';
  }

  const pendingTable = pendingBody?.closest('table');
  if(pendingTable){
    pendingTable.style.minWidth = '760px';
    const row = pendingTable.querySelector('thead tr');
    if(row) row.innerHTML = '<th>DNI</th><th>Registros</th><th>Primera vez</th><th>Última vez</th><th>Estado</th><th>Acciones</th>';
  }

  updatePersonFieldLabels();
}

function populateConfig(){
  if(!state) return;
  ensureModeOptions();
  const cfg = state.config || {};
  $('cfg-sede').value = cfg.sede || 'Sede principal';
  $('cfg-activo').value = cfg.activo === false ? 'false' : 'true';
  $('cfg-public-url').value = 'https://gruponostradamus.edu.pe/asistencia';
  $('cfg-hora').value = cfg.horaGeneral || '08:00';
  $('cfg-tolerancia').value = cfg.toleranciaGeneral ?? 10;
  $('cfg-rotacion').value = cfg.qrRotacionSegundos ?? 60;
  $('cfg-vigencia').value = cfg.qrVigenciaSegundos ?? 120;
  $('cfg-duplicado').value = cfg.duplicateWindowMinutes ?? 5;
  $('cfg-modo').value = cfg.modoRegistro || 'entrada';
  $('cfg-min-salida').value = cfg.minSalidaMinutos ?? 45;
  $('terminal-sede').textContent = cfg.sede || 'Sede principal';

  ['alumno','docente','administrativo'].forEach(type => {
    const card = document.querySelector(`[data-role="${type}"]`);
    const rule = state.rules?.[type] || {};
    if(!card) return;
    card.querySelector('[data-field="hora"]').value = rule.horaIngreso || '08:00';
    card.querySelector('[data-field="tolerancia"]').value = rule.toleranciaMinutos ?? (type === 'docente' ? 5 : 10);
    card.querySelector('[data-field="activo"]').checked = rule.activo !== false;
    card.querySelector('[data-field="modo"]').value = rule.modoRegistro || '';
  });
}

function badge(record){
  if(record.estado === 'tardanza') return `<span class="badge orange">Tardanza · ${Number(record.minutosTardanza||0)} min</span>`;
  if(record.estado === 'sin_horario') return '<span class="badge blue">Sin horario</span>';
  if(record.estado === 'puntual') return '<span class="badge green">Puntual</span>';
  return `<span class="badge blue">${esc(record.estado || 'Registrado')}</span>`;
}

function filteredRecords(){
  if(!state) return [];
  const term = clean($('records-search').value).toLowerCase();
  const filter = $('records-filter').value;
  return (state.records || []).filter(record => {
    const hay = `${record.nombre || ''} ${record.dni || ''} ${record.ciclo || ''} ${record.detalle || ''}`.toLowerCase();
    const matchesFilter = !filter
      || (filter === 'pendiente' ? record.estadoVinculacion === 'pendiente' : record.estado === filter);
    return (!term || hay.includes(term)) && matchesFilter;
  });
}

function renderStats(){
  const records = state?.records || [];
  $('stat-total').textContent = records.length;
  $('stat-puntuales').textContent = records.filter(r => r.estado === 'puntual').length;
  $('stat-tardanzas').textContent = records.filter(r => r.estado === 'tardanza').length;
  $('stat-pendientes').textContent = state?.pending?.length || 0;
  $('stat-minutos').textContent = records.reduce((sum,r) => sum + Number(r.minutosTardanza || 0),0);
}

function renderRecords(){
  const data = filteredRecords();
  $('record-count').textContent = `${data.length} registro${data.length === 1 ? '' : 's'}`;
  const body = $('records-body');
  if(!data.length){ body.innerHTML = '<tr><td colspan="7" class="empty">No hay asistencias con este filtro.</td></tr>'; return; }
  body.innerHTML = data.map(record => `<tr>
    <td><b>${esc(record.nombre || 'DNI pendiente')}</b><br><small>DNI: ${esc(record.dni)}</small></td>
    <td>${esc(record.tipo || 'Por identificar')}<br><small>${esc(record.ciclo || record.detalle || '')}</small></td>
    <td><b>${esc(record.entradaHora || '-')}</b></td>
    <td>${esc(record.horaProgramada || '-')}<br><small>Tol. ${Number(record.toleranciaMinutos || 0)} min</small></td>
    <td>${badge(record)}</td>
    <td>${esc(record.salidaHora || '-')}</td>
    <td>${record.estadoVinculacion === 'vinculado' ? '<span class="badge green">Vinculado</span>' : '<span class="badge blue">Pendiente</span>'}</td>
  </tr>`).join('');
}

function renderPending(){
  const data = state?.pending || [];
  const body = $('pending-body');
  if(!data.length){ body.innerHTML = '<tr><td colspan="6" class="empty">No hay DNI pendientes de vinculación.</td></tr>'; return; }
  body.innerHTML = data.map(item => `<tr>
    <td><b>${esc(item.dni)}</b></td>
    <td>${Number(item.registros || 1)}</td>
    <td>${esc(dateTimeLabel(item.firstSeenAt))}</td>
    <td>${esc(dateTimeLabel(item.lastSeenAt))}</td>
    <td><span class="badge blue">Pendiente</span></td>
    <td class="pending-action"><button class="btn btn-light" type="button" data-link-pending="${esc(item.dni)}">Vincular persona</button></td>
  </tr>`).join('');
}

function sourceLabel(item){
  const origin = clean(item.origen || item.origenPersona || '').toLowerCase();
  if(origin.includes('manual') || origin.includes('directorio')) return 'Manual';
  if(origin.includes('finanzas')) return 'Finanzas docentes';
  if(origin.includes('preinscripciones')) return 'Preinscripciones';
  return origin ? origin.replace(/_/g,' ') : 'Directorio';
}

function renderPeople(){
  const all = state?.people || [];
  const term = clean($('people-search')?.value).toLowerCase();
  const type = $('people-type-filter')?.value || '';
  const data = all.filter(item => {
    const hay = `${item.nombre || ''} ${item.dni || ''} ${item.tipo || ''} ${item.detalle || ''} ${item.ciclo || ''}`.toLowerCase();
    return (!term || hay.includes(term)) && (!type || item.tipo === type);
  });
  $('people-count').textContent = data.length === all.length
    ? `${all.length} persona${all.length === 1 ? '' : 's'}`
    : `${data.length} de ${all.length}`;
  const body = $('people-body');
  if(!data.length){ body.innerHTML = '<tr><td colspan="6" class="empty">No hay personas con este filtro.</td></tr>'; return; }
  body.innerHTML = data.map(item => `<tr>
    <td><b>${esc(item.nombre)}</b></td>
    <td>${esc(item.dni)}</td>
    <td><span class="badge blue">${esc(item.tipo)}</span></td>
    <td>${esc(item.ciclo || item.detalle || '-')}<br>${item.ciclo && item.detalle ? `<small>${esc(item.detalle)}</small>` : ''}</td>
    <td><span class="directory-origin">${esc(sourceLabel(item))}</span></td>
    <td>${item.activo === false ? '<span class="badge red">Inactivo</span>' : '<span class="badge green">Activo</span>'}</td>
  </tr>`).join('');
}

function renderState(){
  populateConfig();
  renderStats();
  renderRecords();
  renderPending();
  renderPeople();
}

async function loadState(date=$('records-date').value || localDate()){
  if(stateLoading || !currentUser) return;
  try{
    stateLoading = true;
    $('records-body').innerHTML = '<tr><td colspan="7" class="empty">Actualizando asistencia...</td></tr>';
    state = await adminApi('state',{date});
    $('records-date').value = state.date || date;
    renderState();
  }catch(error){
    console.error(error);
    $('records-body').innerHTML = `<tr><td colspan="7" class="empty">${esc(error.message)}</td></tr>`;
  }finally{
    stateLoading = false;
  }
}

function drawQr(url){
  const canvas = $('qr-canvas');
  const context = canvas.getContext('2d');
  context.clearRect(0,0,canvas.width,canvas.height);
  if(!window.QRCode?.toCanvas){
    context.fillStyle = '#061426';
    context.font = '16px sans-serif';
    context.fillText('QR no disponible',28,110);
    return;
  }
  window.QRCode.toCanvas(canvas,url,{width:220,margin:1,errorCorrectionLevel:'M'},error => {
    if(error) console.error('No se pudo dibujar el QR.',error);
  });
}

function startCountdown(){
  if(qrCountdownTimer) clearInterval(qrCountdownTimer);
  const update = () => {
    if(!currentToken){ $('qr-countdown').textContent = '--'; return; }
    const seconds = Math.max(0,Math.ceil((new Date(currentToken.expiresAt).getTime() - Date.now())/1000));
    $('qr-countdown').textContent = `${seconds}s`;
  };
  update();
  qrCountdownTimer = setInterval(update,1000);
}

function scheduleRotation(){
  if(qrTimer) clearTimeout(qrTimer);
  const seconds = Number(currentToken?.rotateAfterSeconds || state?.config?.qrRotacionSegundos || 60);
  qrTimer = setTimeout(() => generateToken(false),Math.max(30,seconds)*1000);
}

async function generateToken(showFeedback=true){
  if(tokenGeneration || !currentUser) return;
  try{
    tokenGeneration = true;
    if(showFeedback) $('manual-result').textContent = 'Generando nuevo QR...';
    currentToken = await adminApi('create_token');
    drawQr(currentToken.url);
    startCountdown();
    scheduleRotation();
    if(showFeedback) $('manual-result').textContent = 'QR renovado correctamente.';
  }catch(error){
    console.error(error);
    $('manual-result').textContent = error.message;
  }finally{
    tokenGeneration = false;
  }
}

async function saveConfig(){
  const button = $('save-config');
  const config = {
    activo:$('cfg-activo').value === 'true',
    sede:clean($('cfg-sede').value),
    publicBaseUrl:clean($('cfg-public-url').value),
    horaGeneral:$('cfg-hora').value,
    toleranciaGeneral:Number($('cfg-tolerancia').value),
    qrRotacionSegundos:Number($('cfg-rotacion').value),
    qrVigenciaSegundos:Number($('cfg-vigencia').value),
    duplicateWindowMinutes:Number($('cfg-duplicado').value),
    modoRegistro:$('cfg-modo').value,
    minSalidaMinutos:Number($('cfg-min-salida').value)
  };
  const rules = {};
  ['alumno','docente','administrativo'].forEach(type => {
    const card = document.querySelector(`[data-role="${type}"]`);
    rules[type] = {
      activo:card.querySelector('[data-field="activo"]').checked,
      horaIngreso:card.querySelector('[data-field="hora"]').value,
      toleranciaMinutos:Number(card.querySelector('[data-field="tolerancia"]').value),
      modoRegistro:card.querySelector('[data-field="modo"]').value
    };
  });
  try{
    button.disabled = true;
    message('config-msg','info','Guardando configuración...');
    await adminApi('save_config',{config,rules});
    message('config-msg','ok','Configuración guardada. Las siguientes asistencias usarán estas reglas.');
    await loadState();
    await generateToken(false);
  }catch(error){
    console.error(error);
    message('config-msg','err',error.message);
  }finally{
    button.disabled = false;
  }
}

async function registerManual(event){
  event.preventDefault();
  const input = $('manual-dni');
  const button = $('manual-submit');
  const dni = input.value.replace(/\D/g,'');
  if(!/^\d{8,12}$/.test(dni)){ $('manual-result').textContent = 'Ingresa un DNI válido.'; input.focus(); return; }
  try{
    button.disabled = true;
    button.textContent = 'Registrando...';
    const attendance = await publicRegister(dni);
    const name = attendance.persona?.nombre || `DNI ${dni}`;
    const stateLabel = attendance.estado === 'tardanza' ? ` · tardanza ${attendance.minutosTardanza} min` : '';
    $('manual-result').textContent = `${name}: ${attendance.movimiento} registrada a las ${attendance.hora}${stateLabel}.`;
    input.value = '';
    input.focus();
    await loadState();
  }catch(error){
    console.error(error);
    $('manual-result').textContent = error.message;
    if(error.code === 'QR_EXPIRADO') await generateToken(false);
  }finally{
    button.disabled = false;
    button.textContent = 'Registrar';
  }
}

async function crossPending(){
  const button = $('cross-pending');
  try{
    button.disabled = true;
    message('pending-msg','info','Cruzando DNI con alumnos, docentes y directorio institucional...');
    const result = await adminApi('cross_pending');
    message('pending-msg','ok',`Cruce terminado: ${result.vinculados} vinculados de ${result.revisados} revisados.`);
    await loadState();
  }catch(error){
    console.error(error);
    message('pending-msg','err',error.message);
  }finally{
    button.disabled = false;
  }
}

async function createPerson(event){
  event.preventDefault();
  const form = event.currentTarget;
  const dni = $('person-dni').value.replace(/\D/g,'');
  const tipo = $('person-type').value;
  if(!tipo){
    message('person-msg','err','Selecciona si la persona es alumno, docente o administrativo.');
    $('person-type').focus();
    return;
  }
  try{
    message('person-msg','info','Guardando persona y vinculando registros...');
    await adminApi('create_person',{
      dni,
      nombre:clean($('person-name').value),
      tipo,
      detalle:clean($('person-detail').value),
      ciclo:clean($('person-cycle')?.value)
    });
    await adminApi('cross_pending');
    const typeLabel = tipo === 'docente' ? 'Docente' : tipo === 'alumno' ? 'Alumno' : 'Administrativo';
    message('person-msg','ok',`${typeLabel} guardado y vinculado correctamente por DNI.`);
    form.reset();
    $('person-type').value = '';
    $('person-dni').readOnly = false;
    $('person-dni').dataset.pendingLink = '';
    updatePersonFieldLabels();
    await loadState();
  }catch(error){
    console.error(error);
    message('person-msg','err',error.message);
  }
}

function csvCell(value){
  const text = String(value == null ? '' : value).replace(/\"/g,'\"\"');
  return `\"${text}\"`;
}

function exportCsv(){
  const rows = filteredRecords();
  if(!rows.length){ alert('No hay registros para exportar.'); return; }
  const header = ['Fecha','DNI','Nombre','Tipo','Ciclo/Detalle','Entrada','Hora programada','Tolerancia','Estado','Minutos tardanza','Salida','Vinculación','Sede'];
  const lines = [header.map(csvCell).join(',')];
  rows.forEach(r => lines.push([
    r.fecha,r.dni,r.nombre,r.tipo,r.ciclo || r.detalle,r.entradaHora,r.horaProgramada,r.toleranciaMinutos,r.estado,r.minutosTardanza,r.salidaHora,r.estadoVinculacion,r.sede
  ].map(csvCell).join(',')));
  const blob = new Blob(['\ufeff'+lines.join('\n')],{type:'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `nostra-asistencia-${state?.date || localDate()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

let terminalPreviousScroll = 0;
let terminalNativeActive = false;

function closeTerminal(){
  if(!document.body.classList.contains('terminal-mode')) return;
  document.body.classList.remove('terminal-mode');
  terminalNativeActive = false;
  $('fullscreen-terminal').textContent = 'Pantalla completa';
  if(document.fullscreenElement && document.exitFullscreen){
    document.exitFullscreen().catch(() => {});
  }
  requestAnimationFrame(() => {
    window.scrollTo(0,terminalPreviousScroll);
    if(currentUser) $('fullscreen-terminal').focus({preventScroll:true});
  });
}

function toggleTerminal(){
  if(document.body.classList.contains('terminal-mode')){
    closeTerminal();
    return;
  }
  terminalPreviousScroll = window.scrollY;
  terminalNativeActive = false;
  document.body.classList.add('terminal-mode');
  $('fullscreen-terminal').textContent = 'Salir de pantalla completa';
  window.scrollTo(0,0);
  const terminal = $('terminal-section');
  if(terminal.requestFullscreen){
    // Keep the isolated viewport when fullscreen is unavailable or denied.
    terminal.requestFullscreen().catch(() => {});
  }
  $('close-terminal').focus({preventScroll:true});
}

function rosterOptions(id, values, label){
  const select = $(id), previous = select.value;
  select.replaceChildren(new Option(label,''));
  [...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es')).forEach(v=>select.add(new Option(v,v)));
  if([...select.options].some(o=>o.value===previous)) select.value=previous;
}
function rosterFiltered(){
  const term = clean($('roster-search').value).toLocaleLowerCase('es');
  const status = $('roster-status').value;
  return (roster?.rows || []).filter(r =>
    (!term || (r.nombre+' '+r.dni).toLocaleLowerCase('es').includes(term)) &&
    (!$('roster-type').value || r.tipo===$('roster-type').value) &&
    (!$('roster-cycle').value || r.ciclo===$('roster-cycle').value) &&
    (!$('roster-shift').value || r.turno===$('roster-shift').value) &&
    (!$('roster-group').value || r.grupo===$('roster-group').value) &&
    (!status || (status==='marked' ? r.registrado : !r.registrado)));
}
function renderRoster(){
  if(!roster)return;
  const data=rosterFiltered(), people=new Map(data.map(r=>[r.dni,r]));
  const marked=[...people.values()].filter(r=>r.registrado).length;
  $('roster-summary').textContent=roster.date+' · '+people.size+' personas únicas de las fichas filtradas · '+marked+' registrados · '+(people.size-marked)+' sin marcación'+(roster.incomplete?' · Consulta parcial: no tomar como total institucional':'');
  $('roster-body').replaceChildren();
  for(const r of data){
    const tr=document.createElement('tr');
    const cells=[r.nombre+' · DNI '+r.dni,[({alumno:'Alumno',docente:'Docente',administrativo:'Administrativo'})[r.tipo],r.ciclo,r.turno,r.grupo,r.detalle].filter(Boolean).join(' / ')||'—',r.entrada||'—',r.salida||'—',r.registrado?(r.estado==='tardanza'?'Tardanza · '+r.minutosTardanza+' min':r.estado==='puntual'?'Puntual':r.estado==='sin_horario'?'Sin horario':'Registrado'):'Sin marcación'];
    for(const value of cells){const td=document.createElement('td');td.textContent=value;tr.append(td);}
    const td=document.createElement('td');
    const actions=document.createElement('div'); actions.className='roster-actions';
    if(!r.registrado){
      const button=document.createElement('button');button.type='button';button.className='btn btn-green';button.textContent='Registrar entrada';
      button.disabled=rosterBusy || roster.date!==localDate();
      button.addEventListener('click',()=>markRoster(r));actions.append(button);
    }else {const label=document.createElement('span');label.textContent='✓ Registrado';actions.append(label);
      if(r.entrada&&!r.salida){const exit=document.createElement('button');exit.type='button';exit.className='btn btn-light';exit.textContent='Registrar salida';exit.disabled=rosterBusy||roster.date!==localDate();exit.addEventListener('click',()=>markRoster(r,'salida'));actions.append(exit);}}
    const configure=document.createElement('button');configure.type='button';configure.className='btn btn-light';configure.textContent='Configurar';configure.disabled=rosterBusy;
    configure.addEventListener('click',()=>openPersonalRule(r));actions.append(configure);td.append(actions);
    tr.append(td);$('roster-body').append(tr);
  }
  if(!data.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.className='empty';td.textContent='Sin personas para los filtros seleccionados.';tr.append(td);$('roster-body').append(tr);}
}
async function fetchRoster(){
  const generation=rosterGeneration, user=currentUser;
  const result=await adminApi('institution_roster');
  if(generation!==rosterGeneration || user!==currentUser)return;
  roster=result;
  rosterOptions('roster-cycle',roster.rows.map(r=>r.ciclo),'Todos los ciclos');
  rosterOptions('roster-shift',roster.rows.map(r=>r.turno),'Todos los turnos');
  rosterOptions('roster-group',roster.rows.map(r=>r.grupo),'Todos los grupos');
}
async function loadRoster(){
  if(rosterBusy||!currentUser)return;
  rosterBusy=true;$('roster-load').disabled=true;renderRoster();
  try{await fetchRoster();clearMessage('roster-msg');}
  catch(e){message('roster-msg','err',e.message);}
  finally{rosterBusy=false;$('roster-load').disabled=false;renderRoster();}
}
async function markRoster(row,movement='entrada'){
  if(rosterBusy||!currentUser||roster?.date!==localDate())return;
  if(!confirm('¿Confirmas la '+movement+' presencial de '+row.nombre+' ahora?'))return;
  const generation=rosterGeneration, user=currentUser;
  rosterBusy=true;renderRoster();$('roster-load').disabled=true;
  try{
    const result=await adminApi(movement==='salida'?'institution_exit':'institution_entry',{personId:row.id,source:row.origen,date:roster.date});
    if(generation!==rosterGeneration || user!==currentUser || !roster)return;
    for(const r of roster.rows)if(r.dni===row.dni){r.registrado=true;if(result.movimiento==='salida')r.salida=result.hora;else if(movement==='entrada')r.entrada=result.hora;r.estado=result.estado;r.minutosTardanza=result.minutosTardanza;}
    message('roster-msg','ok',result.duplicado?'La marcación ya existía. No se creó otra.':(movement==='salida'?'Salida registrada correctamente.':'Entrada registrada correctamente.'));
    if(result.duplicado&&movement==='salida')await fetchRoster();
    await loadState(localDate());
  }catch(e){message('roster-msg','err',e.message);}
  finally{rosterBusy=false;$('roster-load').disabled=false;renderRoster();}
}
const weekdays = [[1,'Lunes'],[2,'Martes'],[3,'Miércoles'],[4,'Jueves'],[5,'Viernes'],[6,'Sábado'],[0,'Domingo']];
let personalWeekReady=false;
function initPersonalWeek(){
  const root=$('personal-week-rows');
  for(const [day,label] of weekdays){
    const row=document.createElement('div');row.className='personal-week-row';
    // Plantilla estática: day y label provienen únicamente de weekdays.
    row.innerHTML='<strong>'+label+'</strong><label class="day-free"><input type="checkbox" id="week-off-'+day+'">Sin horario</label><label class="field"><span>Hora de ingreso</span><input type="time" id="week-hour-'+day+'"></label><label class="field"><span>Tolerancia (min)</span><input type="number" min="0" max="120" step="1" placeholder="Heredar" id="week-tol-'+day+'"></label><label class="field day-mode"><span>Modo QR</span><select id="week-mode-'+day+'"><option value="">Heredar</option><option value="entrada">Entrada</option><option value="entrada_salida">Entrada y salida</option><option value="salida">Salida</option></select></label>';
    root.append(row);
    $('week-off-'+day).addEventListener('change',()=>setWeekEnabled(day));
  }
}
function setWeekEnabled(day){
  const off=$('week-off-'+day);
  off.disabled=!personalWeekReady;
  for(const prefix of ['week-hour-','week-tol-','week-mode-']) $(prefix+day).disabled=!personalWeekReady||off.checked;
}
function personalWeekPayload(){
  const semana={};
  for(const [day] of weekdays){
    const off=$('week-off-'+day).checked, tol=$('week-tol-'+day).value;
    semana[day]=off?{sinHorario:true,horaIngreso:null,toleranciaMinutos:null,modoRegistro:null}:
      {sinHorario:false,horaIngreso:$('week-hour-'+day).value||null,toleranciaMinutos:tol===''?null:Number(tol),modoRegistro:$('week-mode-'+day).value||null};
  }
  return semana;
}
function personalRuleControls(enabled){
  for(const id of ['personal-rule-hour','personal-rule-tolerance','personal-rule-mode','personal-rule-save','personal-rule-reset']) $(id).disabled=!enabled;
  personalWeekReady=enabled;for(const [day] of weekdays)setWeekEnabled(day);
}
function personalPayload(row){return {personId:row.id,source:row.origen};}
function applyPersonalRuleFields(rule){
  $('personal-rule-hour').value=rule?.horaIngreso ?? '';
  $('personal-rule-tolerance').value=rule?.toleranciaMinutos ?? '';
  $('personal-rule-mode').value=rule?.modoRegistro ?? '';
  for(const [day] of weekdays){const d=rule?.semana?.[day];$('week-off-'+day).checked=d?.sinHorario===true;$('week-hour-'+day).value=d?.horaIngreso??'';$('week-tol-'+day).value=d?.toleranciaMinutos??'';$('week-mode-'+day).value=d?.modoRegistro??'';setWeekEnabled(day);}
}
const modeLabel=mode=>({entrada:'Solo entrada',salida:'Solo salida',entrada_salida:'Entrada y salida'})[mode]||'General';
async function openPersonalRule(row){
  if(!currentUser || personalRuleBusy || $('personal-rule-dialog').open)return;
  selectedPersonalRule=row;const generation=++personalRuleGeneration;
  $('personal-rule-name').textContent=row.nombre+' · '+row.tipo;
  $('personal-rule-default').textContent='Consultando reglas vigentes…';applyPersonalRuleFields(null);clearMessage('personal-rule-msg');personalRuleControls(false);
  $('personal-rule-dialog').showModal();
  personalRuleBusy=true;
  try{
    const result=await adminApi('get_person_rule',personalPayload(row));
    if(generation!==personalRuleGeneration || !currentUser)return;
    const base=result.predeterminado;
    $('personal-rule-default').textContent='Reglas heredadas: '+base.horaIngreso+' · '+base.toleranciaMinutos+' min · '+modeLabel(base.modoRegistro);
    applyPersonalRuleFields(result.personal);personalRuleControls(true);
  }catch(error){if(generation===personalRuleGeneration)message('personal-rule-msg','err',error.message);}
  finally{personalRuleBusy=false;}
}
async function savePersonalRule(reset=false){
  if(!selectedPersonalRule || personalRuleBusy || !currentUser)return;
  const generation=personalRuleGeneration,tolerance=$('personal-rule-tolerance').value;
  if(reset && !confirm('¿Restablecer las reglas heredadas para esta persona?'))return;
  const personal=reset?{horaIngreso:null,toleranciaMinutos:null,modoRegistro:null,semana:{}}:{
    horaIngreso:$('personal-rule-hour').value||null,toleranciaMinutos:tolerance===''?null:Number(tolerance),modoRegistro:$('personal-rule-mode').value||null,semana:personalWeekPayload()};
  if(!reset && ! $('personal-rule-form').reportValidity())return;
  personalRuleBusy=true;personalRuleControls(false);clearMessage('personal-rule-msg');
  try{
    await adminApi('save_person_rule',{...personalPayload(selectedPersonalRule),personal});
    if(generation!==personalRuleGeneration || !currentUser)return;
    applyPersonalRuleFields(personal);
    message('personal-rule-msg','ok',reset?'Reglas generales restablecidas.':'Configuración individual guardada.');
  }catch(error){if(generation===personalRuleGeneration)message('personal-rule-msg','err',error.message);}
  finally{personalRuleBusy=false;if(generation===personalRuleGeneration)personalRuleControls(true);}
}
function bind(){
  initPersonalWeek();
  $('personal-rule-close').addEventListener('click',()=>$('personal-rule-dialog').close());
  $('personal-rule-dialog').addEventListener('close',()=>{selectedPersonalRule=null;personalRuleGeneration++;personalRuleControls(false);});
  $('personal-rule-form').addEventListener('submit',event=>{event.preventDefault();savePersonalRule();});
  $('personal-rule-reset').addEventListener('click',()=>savePersonalRule(true));
  $('roster-load').addEventListener('click',loadRoster);
  ['roster-search','roster-type','roster-cycle','roster-shift','roster-group','roster-status'].forEach(id=>$(id).addEventListener(id==='roster-search'?'input':'change',renderRoster));
  $('login-btn').addEventListener('click',async () => {
    clearMessage('auth-msg');
    try{ await signInWithPopup(auth,provider); }
    catch(error){ console.error(error); message('auth-msg','err','No se pudo iniciar sesión con Google.'); }
  });
  $('logout-btn').addEventListener('click',() => signOut(auth));
  $('save-config').addEventListener('click',saveConfig);
  $('rotate-qr').addEventListener('click',() => generateToken(true));
  $('fullscreen-terminal').addEventListener('click',toggleTerminal);
  $('close-terminal').addEventListener('click',closeTerminal);
  document.addEventListener('keydown',event => {
    if(event.key === 'Escape' && document.body.classList.contains('terminal-mode') && !document.fullscreenElement){
      event.preventDefault(); closeTerminal();
    }
  });
  $('manual-form').addEventListener('submit',registerManual);
  $('cross-pending').addEventListener('click',crossPending);
  $('person-form').addEventListener('submit',createPerson);
  $('refresh-records').addEventListener('click',() => loadState($('records-date').value));
  $('records-date').addEventListener('change',() => loadState($('records-date').value));
  $('records-search').addEventListener('input',renderRecords);
  $('records-filter').addEventListener('change',renderRecords);
  $('export-csv').addEventListener('click',exportCsv);
  $('manual-dni').addEventListener('input',event => { event.target.value = event.target.value.replace(/\D/g,'').slice(0,12); });
  $('person-dni').addEventListener('input',event => { if(!event.target.readOnly) event.target.value = event.target.value.replace(/\D/g,'').slice(0,12); });
  $('person-type').addEventListener('change',updatePersonFieldLabels);
  $('people-search')?.addEventListener('input',renderPeople);
  $('people-type-filter')?.addEventListener('change',renderPeople);
  document.querySelector('.directory-quick')?.addEventListener('click',event => {
    const button = event.target.closest('[data-new-person]');
    if(!button) return;
    resetPersonForm(button.dataset.newPerson || '');
    focusPersonForm();
    $('person-dni').focus();
  });
  $('pending-body').addEventListener('click',event => {
    const button = event.target.closest('[data-link-pending]');
    if(!button) return;
    prefillPending(button.dataset.linkPending || '');
  });
  document.addEventListener('fullscreenchange',() => {
    if(document.fullscreenElement === $('terminal-section')){
      if(document.body.classList.contains('terminal-mode')) terminalNativeActive = true;
      else if(document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }else if(terminalNativeActive && !document.fullscreenElement){
      closeTerminal();
    }
  });
}

enhanceDirectoryUi();
bind();
ensureModeOptions();
$('records-date').value = localDate();
$('today-label').textContent = new Date().toLocaleDateString('es-PE',{timeZone:'America/Lima',weekday:'long',day:'2-digit',month:'long',year:'numeric'});

onAuthStateChanged(auth,async user => {
  currentUser = user && clean(user.email).toLowerCase() === ADMIN_EMAIL ? user : null;
  if(user && !currentUser){
    message('auth-msg','err','Esta cuenta no está autorizada para administrar asistencia.');
    await signOut(auth);
    return;
  }
  if(!currentUser) closeTerminal();
  setAdminVisible(Boolean(currentUser));
  if(!currentUser){
    state = null;
    rosterGeneration++; roster=null;
    if($('personal-rule-dialog').open)$('personal-rule-dialog').close();
    selectedPersonalRule=null;personalRuleGeneration++;
    $('roster-body').replaceChildren(); $('roster-summary').textContent='Carga la lista para empezar.';
    currentToken = null;
    if(qrTimer) clearTimeout(qrTimer);
    if(qrCountdownTimer) clearInterval(qrCountdownTimer);
    return;
  }
  await loadState();
  if(state?.config?.activo !== false) await generateToken(false);
});