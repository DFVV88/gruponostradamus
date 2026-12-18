'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {eligibleEnrollment,rosterRows}=require('../lib/asistencia-roster');
const approved={dni:'12345678',nombre:'Prueba',matriculaAprobada:true,ciclo:'Power',turno:'Mañana'};
test('solo matrículas válidas con documento, no retiradas',()=>{
 assert.equal(eligibleEnrollment(approved),true);
 assert.equal(eligibleEnrollment({...approved,estado:'retirado'}),false);
 assert.equal(eligibleEnrollment({...approved,dni:'abc'}),false);
 assert.equal(eligibleEnrollment({...approved,matriculaAprobada:false}),false);
 assert.equal(eligibleEnrollment({...approved,matriculaAprobada:false,estado:'matriculado'}),true);
});
test('cruce por DNI conserva marcación y no inventa faltas',()=>{
 const rows=rosterRows([{id:'x',data:approved},{id:'y',data:{...approved,dni:'87654321'}},{id:'z',data:{...approved,estado:'cancelado'}}],[{dni:'12345678',entradaHora:'08:08:00',estado:'tardanza',minutosTardanza:8}]);
 assert.equal(rows.length,2); assert.equal(rows[0].registrado,true);assert.equal(rows[0].minutosTardanza,8);
 assert.equal(rows[1].registrado,false);assert.equal(rows[1].estado,'');
});

test('directorio y docentes activos comparten la lista sin duplicar personal',()=>{
 const staff=[
  {source:'finanzas_docentes',id:'t1',data:{numeroDocumento:'23456789',nombre:'Profesor',cursoPrincipal:'Física'}},
  {source:'asistencia_personas',id:'t2',data:{dni:'23456789',nombre:'Profesor',tipo:'docente',detalle:'Física'}},
  {source:'asistencia_personas',id:'a1',data:{dni:'34567890',nombre:'Recepción',tipo:'administrativo'}},
  {source:'finanzas_docentes',id:'no',data:{numeroDocumento:'45678901',nombre:'Inactivo',estado:'inactivo'}},
  {source:'asistencia_personas',id:'no2',data:{dni:'56789012',nombre:'No personal',tipo:'alumno'}}
 ];
 const result=rosterRows([{id:'s1',data:approved}], [{dni:'23456789',entradaHora:'08:00:00',salidaHora:'13:00:00',estado:'puntual'}],staff);
 assert.equal(result.length,3);
 const teacher=result.find(r=>r.tipo==='docente');
 assert.equal(teacher.origen,'asistencia_personas');assert.equal(teacher.registrado,true);assert.equal(teacher.salida,'13:00:00');
 const admin=result.find(r=>r.tipo==='administrativo');assert.equal(admin.registrado,false);
 assert.ok(result.some(r=>r.tipo==='alumno'));
});
