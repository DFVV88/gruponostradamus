'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {findActivePlan, calculateOfficialPlan} = require('../lib/pricing');
const root = path.resolve(__dirname, '../..');
const source = file => fs.readFileSync(path.join(root,file),'utf8');

test('Nivelación Escolar tiene un ID único y una ruta común en catálogo, menú, formulario y panel', () => {
  for (const file of ['assets/js/admin-tarifario.js','assets/js/preinscripcion-firebase.js','assets/js/nostra-cycle-pricing.js','assets/js/nostra-ciclos-catalog-dynamic.js','assets/js/admin-alumnos-manuales.js','assets/js/admin-alumnos-manuales-editor.js','assets/js/admin-alumnos-manuales-layout.js']) {
    assert.match(source(file), /'nivelacion-escolar'/, file);
  }
  assert.match(source('assets/js/shared-header.js'), /\['Nivelación Escolar', 'ciclo-nivelacion-escolar.html'\]/);
  const page = source('ciclo-nivelacion-escolar.html');
  assert.match(page, /id="nivelacion-pricing"/);
  assert.match(page, /preinscripcion\.html\?programa=nivelacion-escolar/);
  assert.doesNotMatch(page, /S\/\.?\s*\d+/);
  assert.match(page, /verano interdiario/i);
  assert.match(source('assets/js/nostra-ciclo-detalle-pro.js'), /Verano interdiario/);
  assert.match(source('assets/js/admin-tarifario.js'), /Clases interdiarias/);
});
test('se conserva la situación académica y se exige grado para el nuevo ciclo en ambas vías y reglas', () => {
  for (const file of ['assets/js/preinscripcion-firebase.js','assets/js/preinscripcion-culqi-preparacion.js','firestore.rules','.nostrachat/firestore-rules-parts/part-01.rules']) {
    for (const grade of ['1ro secundaria','2do secundaria','3ro secundaria','4to secundaria','5to secundaria']) assert.ok(source(file).includes(grade), file + ': ' + grade);
  }
  assert.match(source('firestore.rules'), /d\.programaId != 'nivelacion-escolar' \|\| d\.situacion in/);
  assert.match(source('assets/js/admin-tarifario.js'), /program\.id === 'nivelacion-escolar' \? remote\.publicado === true/);
  assert.match(source('assets/js/preinscripcion-firebase.js'), /data\.publicado === true \? data\.planes/);
});
test('un plan de nivelación utiliza el motor oficial y rechaza planes inactivos', () => {
  const program = {planes:[{id:'prueba',activo:true,tipoCobro:'mensual',precio:100,matricula:20},{id:'oculto',activo:false,precio:100}]};
  assert.equal(calculateOfficialPlan(findActivePlan(program,'prueba')).totalInicialCentimos,12000);
  assert.throws(() => findActivePlan(program,'oculto'), /PLAN_NO_DISPONIBLE/);
});
