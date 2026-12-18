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

test('reglas individuales: validación estricta, cero minutos válido y herencia por campo',()=>{
 const {normalizePersonalRule,effectiveRule}=require('../lib/asistencia-roster');
 const general={horaGeneral:'08:00',toleranciaGeneral:10,modoRegistro:'entrada'};
 const role={activo:true,horaIngreso:'09:00',toleranciaMinutos:5,modoRegistro:'entrada_salida'};
 const personal={horaIngreso:'15:00',toleranciaMinutos:0,modoRegistro:null};
 assert.deepEqual(normalizePersonalRule(personal),personal);
 assert.equal(normalizePersonalRule({...personal,horaIngreso:'25:00'}),null);
 assert.equal(normalizePersonalRule({...personal,toleranciaMinutos:'5'}),null);
 assert.equal(normalizePersonalRule({...personal,modoRegistro:'desconocido'}),null);
 assert.deepEqual(effectiveRule(general,role,personal),{activo:true,horaIngreso:'15:00',toleranciaMinutos:0,modoRegistro:'entrada_salida'});
 assert.deepEqual(effectiveRule(general,{...role,activo:false},null),{activo:true,horaIngreso:'08:00',toleranciaMinutos:10,modoRegistro:'entrada'});
 assert.deepEqual(effectiveRule(general,role,{horaIngreso:null,toleranciaMinutos:null,modoRegistro:null}),{activo:true,horaIngreso:'09:00',toleranciaMinutos:5,modoRegistro:'entrada_salida'});
});

test('horario semanal: herencia por campo, cero minutos, días sin horario y validación estricta',()=>{
 const {normalizePersonalRule,effectiveRule}=require('../lib/asistencia-roster');
 const general={horaGeneral:'08:00',toleranciaGeneral:10,modoRegistro:'entrada'};
 const role={activo:true,horaIngreso:'09:00',toleranciaMinutos:5,modoRegistro:'entrada_salida'};
 const base={horaIngreso:'15:00',toleranciaMinutos:8,modoRegistro:null};
 const empty={sinHorario:false,horaIngreso:null,toleranciaMinutos:null,modoRegistro:null};
 const weekly={...base,semana:{1:{...empty,horaIngreso:'07:30',toleranciaMinutos:0},3:{...empty,modoRegistro:'entrada'},0:{...empty,sinHorario:true},6:empty}};
 assert.equal(effectiveRule(general,role,weekly,1).horaIngreso,'07:30');
 assert.equal(effectiveRule(general,role,weekly,1).toleranciaMinutos,0);
 assert.equal(effectiveRule(general,role,weekly,1).modoRegistro,'entrada_salida');
 assert.equal(effectiveRule(general,role,weekly,3).modoRegistro,'entrada');
 assert.equal(effectiveRule(general,role,weekly,2).horaIngreso,'15:00');
 assert.equal(effectiveRule(general,role,weekly,0).horaIngreso,'');
 assert.equal(Object.hasOwn(normalizePersonalRule(weekly).semana,'6'),false);
 assert.equal(normalizePersonalRule({...base,semana:{7:empty}}),null);
 assert.equal(normalizePersonalRule({...base,semana:{1:{...empty,sinHorario:true,horaIngreso:'10:00'}}}),null);
 assert.equal(normalizePersonalRule({...base,semana:[]}),null);
});
