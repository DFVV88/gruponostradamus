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
