'use strict';
const { DNI, isEnrolled, text } = require('./nostraportal-policy');
const excluded = new Set(['retirado','retirada','cancelado','cancelada','anulado','anulada','inactivo','inactiva']);
function eligibleEnrollment(d) {
  return !!d && isEnrolled(d) && DNI.test(String(d.dni || '')) && d.activo !== false &&
    !excluded.has(String(d.estado || '').toLowerCase());
}
function staffPerson(source, id, d) {
  if (!d || d.activo === false || excluded.has(String(d.estado || '').toLowerCase())) return null;
  const directory = source === 'asistencia_personas';
  if (!directory && source !== 'finanzas_docentes') return null;
  const tipo = directory ? d.tipo : 'docente';
  if (!['docente','administrativo'].includes(tipo)) return null;
  const dni = String(directory ? d.dni || '' : d.numeroDocumento || '');
  if (!DNI.test(dni)) return null;
  return { id, dni, tipo, origen: source, nombre: text(d.nombre || (tipo==='docente'?'Docente':'Personal'),140),
    detalle: text(directory ? (d.detalle || d.cargo || d.grupo) : d.cursoPrincipal,140),
    ciclo: text(d.ciclo,110), turno: text(d.turno,80), grupo: text(d.grupo || d.grupoId,100) };
}
function markFields(mark) {
  return { entrada: text(mark?.entradaHora,12), salida: text(mark?.salidaHora,12),
    registrado: !!mark, estado: text(mark?.estado,30), minutosTardanza: Number(mark?.minutosTardanza)||0 };
}
function rosterRows(enrollments, marks, staff=[]) {
  const byDni = new Map(marks.map(m => [String(m.dni), m]));
  const students = enrollments.filter(({data}) => eligibleEnrollment(data)).map(({id,data:d}) => {
    const mark = byDni.get(String(d.dni));
    return { id, origen:'preinscripciones', tipo:'alumno', dni: String(d.dni), nombre: text(d.nombre || 'Alumno',140),
      ciclo: text(d.ciclo || d.programaNombre || d.programaId,110),
      turno: text(d.turno,80), grupo: text(d.grupoId || d.salon,100),
      ...markFields(mark) };
  });
  const staffByDni = new Map();
  for (const {source,id,data} of staff) {
    const person = staffPerson(source,id,data);
    if (!person) continue;
    const previous = staffByDni.get(person.dni);
    if (!previous || (source==='asistencia_personas' && previous.origen!=='asistencia_personas')) staffByDni.set(person.dni,person);
  }
  return [...students,...[...staffByDni.values()].map(person=>({...person,...markFields(byDni.get(person.dni))}))]
    .sort((a,b) => a.nombre.localeCompare(b.nombre,'es') || a.id.localeCompare(b.id));
}
const MODES = new Set(['entrada','salida','entrada_salida']);
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
function normalizeRuleFields(input) {
  if (!input || typeof input!=='object' || Array.isArray(input)) return null;
  const { horaIngreso, toleranciaMinutos, modoRegistro } = input;
  if (!(horaIngreso===null || (typeof horaIngreso==='string' && CLOCK.test(horaIngreso))) ||
      !(toleranciaMinutos===null || (Number.isInteger(toleranciaMinutos) && toleranciaMinutos>=0 && toleranciaMinutos<=120)) ||
      !(modoRegistro===null || MODES.has(modoRegistro))) return null;
  return {horaIngreso,toleranciaMinutos,modoRegistro};
}
function normalizePersonalRule(input) {
  const rule=normalizeRuleFields(input);
  if(!rule) return null;
  if(input.semana===undefined) return rule; // compatibilidad con reglas ya guardadas
  if(!input.semana || typeof input.semana!=='object' || Array.isArray(input.semana))return null;
  const semana={};
  for(const [day,value] of Object.entries(input.semana)){
    if(!/^[0-6]$/.test(day)||typeof value?.sinHorario!=='boolean')return null;
    const fields=normalizeRuleFields(value);
    if(!fields)return null;
    if(value.sinHorario && Object.values(fields).some(v=>v!==null))return null;
    if(value.sinHorario||Object.values(fields).some(v=>v!==null))semana[day]={...fields,sinHorario:value.sinHorario};
  }
  return {...rule,semana};
}
function effectiveRule(general, role, personal, weekday) {
  const base = role?.activo ? role : null;
  const override = normalizePersonalRule(personal);
  const day=Number.isInteger(weekday)&&weekday>=0&&weekday<=6?override?.semana?.[String(weekday)]:null;
  return {activo:true,
    horaIngreso:day?.sinHorario?'':(day?.horaIngreso ?? override?.horaIngreso ?? base?.horaIngreso ?? general.horaGeneral),
    toleranciaMinutos:day?.toleranciaMinutos ?? override?.toleranciaMinutos ?? base?.toleranciaMinutos ?? general.toleranciaGeneral,
    modoRegistro:day?.modoRegistro ?? override?.modoRegistro ?? (base?.modoRegistro || general.modoRegistro)
  };
}
module.exports = { eligibleEnrollment, rosterRows, staffPerson, normalizePersonalRule, effectiveRule };
