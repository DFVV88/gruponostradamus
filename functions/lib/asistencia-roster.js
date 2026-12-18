'use strict';
const { DNI, isEnrolled, text } = require('./nostraportal-policy');
const excluded = new Set(['retirado','retirada','cancelado','cancelada','anulado','anulada','inactivo','inactiva']);
function eligibleEnrollment(d) {
  return !!d && isEnrolled(d) && DNI.test(String(d.dni || '')) && d.activo !== false &&
    !excluded.has(String(d.estado || '').toLowerCase());
}
function rosterRows(enrollments, marks) {
  const byDni = new Map(marks.map(m => [String(m.dni), m]));
  return enrollments.filter(({data}) => eligibleEnrollment(data)).map(({id,data:d}) => {
    const mark = byDni.get(String(d.dni));
    return { id, dni: String(d.dni), nombre: text(d.nombre || 'Alumno',140),
      ciclo: text(d.ciclo || d.programaNombre || d.programaId,110),
      turno: text(d.turno,80), grupo: text(d.grupoId || d.salon,100),
      entrada: text(mark?.entradaHora,12), salida: text(mark?.salidaHora,12),
      registrado: !!mark, estado: text(mark?.estado,30), minutosTardanza: Number(mark?.minutosTardanza)||0 };
  }).sort((a,b) => a.nombre.localeCompare(b.nombre,'es') || a.id.localeCompare(b.id));
}
module.exports = { eligibleEnrollment, rosterRows };
