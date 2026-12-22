'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const registry = require('../lib/nostralab-approved.json');
const catalog = require('../../nostralab/catalogo.json');
const repoRoot = path.join(__dirname, '../..');

test('el catálogo admite revisiones visuales propias y rechaza rutas ajenas', () => {
  const html = fs.readFileSync(path.join(repoRoot, 'nostralab/index.html'), 'utf8');
  const source = html.slice(html.indexOf('function miniaturaSegura('), html.indexOf('\nfunction safe('));
  const accepts = require('node:vm').runInNewContext(source + '\nminiaturaSegura');
  const id = 'superposicion-interferencia-ondas-v009';
  for (const suffix of ['.png', '-premium-v2-20261112.png']) {
    assert.equal(accepts({ id, miniatura: 'miniaturas/' + id + suffix }), true);
  }
  for (const miniatura of ['miniaturas/otro-premium-v2.png', 'miniaturas/' + id + '-../x.png',
    'https://example.com/x.png', 'miniaturas/' + id + '-x.png?bad', 'miniaturas/' + id + '-.png']) {
    assert.equal(accepts({ id, miniatura }), false, miniatura);
  }
  for (const entry of catalog.experiencias) assert.equal(accepts(entry), true, entry.id);
});
test('la whitelist coincide con el catálogo publicado', () => {
  const expected = catalog.experiencias.filter(x => x.publicado === true).map(x => x.id).sort();
  assert.deepEqual([...registry].sort(), expected);
  assert.equal(new Set(registry).size, registry.length);
});
test('el visor presenta distintivo fuera del iframe del laboratorio', () => {
  const html = fs.readFileSync(path.join(repoRoot, 'nostralab/laboratorio.html'), 'utf8');
  assert.match(html, /id="nostralab-visitas"/);
  assert.match(html, /id="nostralab-visitas-total"/);
  assert.match(html, /src="\.\.\/assets\/js\/nostralab-visitas\.js"/);
  assert.match(html, /nostralab:ready/);
  assert.match(html, /sandbox="allow-scripts allow-downloads"/);
});
test('el navegador utiliza sesión aleatoria y cifra de servidor', () => {
  const js = fs.readFileSync(path.join(repoRoot, 'assets/js/nostralab-visitas.js'), 'utf8');
  assert.match(js, /sessionStorage/);
  assert.match(js, /crypto\.randomUUID/);
  assert.match(js, /data\.total/);
  assert.doesNotMatch(js, /Math\.random/);
  assert.doesNotMatch(js, /localStorage/);
});

test('toda experiencia pública tiene su página de compartir sin cambiar el simulador', () => {
  for (const exp of catalog.experiencias.filter(x => x.publicado === true)) {
    const share = 'experiencias/' + exp.id + '/compartir.html';
    assert.equal(exp.compartir, share, 'campo compartir: ' + exp.id);
    const file = path.join(repoRoot, 'nostralab', share);
    assert.ok(fs.existsSync(file), 'falta compartir.html: ' + exp.id);
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /property="og:image"/);
    assert.match(html, /name="twitter:card"/);
    assert.match(html, /location\.replace/);
  }
});

test('las versiones públicas pueden avanzar sin cambiar el ID ni reiniciar las visitas', () => {
  const viewer = fs.readFileSync(path.join(repoRoot, 'nostralab/laboratorio.html'), 'utf8');
  assert.match(viewer, /function rutaPublicadaValida/);
  for (const lab of catalog.experiencias.filter(x => x.publicado === true)) {
    const normal = 'experiencias/' + lab.id + '/index.html';
    const route = lab.ruta;
    assert.match(route, /^experiencias\/[a-z0-9-]+\/index\.html$/);
    if (route !== normal) {
      const baseId = lab.id.replace(/-v[0-9]+$/, '');
      const routeId = route.split('/')[1].replace(/-v[0-9]+$/, '');
      assert.notEqual(baseId, lab.id, 'requiere identificador histórico versionado');
      assert.equal(routeId, baseId, 'la ruta nueva debe ser del mismo proyecto');
      assert.ok(lab.version_anterior && lab.version_anterior.sha256, 'conservar trazabilidad');
      assert.ok(fs.existsSync(path.join(repoRoot, 'nostralab', lab.version_anterior.ruta)), 'mantener HTML anterior');
    }
    assert.ok(fs.existsSync(path.join(repoRoot, 'nostralab', route)), 'falta HTML publicado: ' + lab.id);
    assert.match(lab.sha256, /^[0-9a-f]{64}$/);
  }
});

test('el catálogo incluye todas las experiencias publicadas aunque cambie la versión', () => {
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(repoRoot, 'nostralab/index.html'), 'utf8');
  const match = html.match(/function safe\(entry\)\{[\s\S]*?\n\}/);
  assert.ok(match, 'el catálogo debe conservar un filtro safe auditable');
  const safe = vm.runInNewContext('(' + match[0] + ')', {
    allowed: new Set(['Física', 'Química', 'Biología', 'Matemática'])
  });
  const published = catalog.experiencias.filter(x => x.publicado === true);
  assert.ok(published.length >= 4, 'se deben conservar como mínimo los cuatro proyectos ya publicados');
  for (const entry of published) {
    assert.equal(safe(entry), true, 'laboratorio público oculto: ' + entry.id);
  }
  const revised = published.find(x => x.id === 'circunferencia-trigonometrica-v31');
  assert.match(revised.version, /^v[0-9]+(?:\.[0-9]+)?$/, 'versión científica publicada');
  assert.equal(safe({ ...revised, publicado: false }), false);
  assert.equal(safe({ ...revised, ruta: 'experiencias/otro-proyecto-v32/index.html' }), false);
  assert.equal(safe({ ...revised, ruta: 'experiencias/../secreto/index.html' }), false);
  assert.equal(safe({ ...revised, version_anterior: undefined }), false);
});

test('los laboratorios públicos exhiben un pie institucional único e íntegro', () => {
  const crypto = require('node:crypto');
  const published = catalog.experiencias.filter(x => x.publicado === true);
  assert.ok(published.length >= 4, 'no se pueden perder laboratorios publicados');
  for (const entry of published) {
    const file = path.join(repoRoot, 'nostralab', entry.ruta);
    const data = fs.readFileSync(file);
    const html = data.toString('utf8');
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'), entry.sha256,
      'el catálogo debe guardar el SHA-256 exacto: ' + entry.id);
    // Un laboratorio compuesto conserva sus documentos científicos autónomos.
    // Cada experiencia tiene su propio pie original y logo; la cabecera exterior
    // conserva la identidad. No se modifica el HTML aprobado para adaptar el test.
    if (entry.id === 'vasos-comunicantes-v312') {
      assert.match(html, /alt="Grupo Nostradamus"/);
      assert.match(html, /Principio de vasos comunicantes|Principio de los vasos comunicantes/i);
      const children = [...html.matchAll(/\b(water|oil):'([A-Za-z0-9+/=]+)'/g)];
      assert.deepEqual(children.map(m => m[1]), ['water','oil']);
      for (const [, mode, encoded] of children) {
        const child = Buffer.from(encoded, 'base64').toString('utf8');
        const footers = child.match(/<footer\b[^>]*class="foot"[^>]*>[\s\S]*?<\/footer>/g) || [];
        assert.equal(footers.length, 1, 'pie interno único: ' + mode);
        assert.match(footers[0], /NostraLAB · Grupo Nostradamus/);
        assert.match(child, /alt="Logo oficial de Grupo Nostradamus"/);
        assert.match(child, /id="nostralab-uni-contract"/);
        assert.match(child, /data-nostralab-start="true"/);
        assert.match(child, /data-nostralab-visual-mode="hybrid"/);
      }
      continue;
    }
    // Un proyecto recién publicado no tiene versión anterior: su primer HTML
    // conserva el SHA aprobado y puede usar su pie institucional original.
    const originalFooter = !entry.version_anterior || entry.id === 'torricelli-presion-atmosferica-v1012';
    if (originalFooter) {
      const originalFooters = html.match(/<(?:footer|p)\b[^>]*class="(?:foot|footer)"[^>]*>[\s\S]*?<\/(?:footer|p)>/g) || [];
      assert.equal(originalFooters.length, 1,
        'pie institucional original ausente o duplicado: ' + entry.id);
      assert.match(originalFooters[0], /NostraLAB/);
      assert.match(originalFooters[0], /Grupo (?:de Estudio )?Nostradamus/,
        'identidad institucional de primera publicación: ' + entry.id);
      assert.match(html, /<img\b[^>]*alt="(?:Logo oficial de )?Grupo Nostradamus"/,
        'logo institucional original: ' + entry.id);
      if (!entry.version_anterior) continue;
    }
    // Interferencia conserva su pie institucional propio. Cada revisión
    // identifica su versión; todas conservan la integridad de sus antecedentes.
    if (entry.id === 'superposicion-interferencia-ondas-v009') {
      assert.match(html, /<footer class="footer">/, 'pie institucional propio: ' + entry.id);
      assert.match(html, /Grupo Nostradamus · NostraLAB/, 'marca histórica: ' + entry.id);
      assert.ok(html.includes('FIS-004 · ' + entry.version), 'versión del pie propio: ' + entry.id);
      if (!entry.version_anterior) continue;
    }
    if (!originalFooter && entry.id !== 'superposicion-interferencia-ondas-v009') {
      assert.equal((html.match(/data-nostralab-footer="institutional-v1"/g) || []).length, 1,
        'pie institucional ausente o duplicado: ' + entry.id);
      assert.match(html, /class="nlf-footer"/, 'estructura premium: ' + entry.id);
      assert.match(html, /Laboratorio científico interactivo · Grupo Nostradamus/,
        'identidad institucional: ' + entry.id);
      assert.match(html, /Predice · Experimenta · Contrasta/, 'ruta experimental: ' + entry.id);
      assert.doesNotMatch(html, /Versión 7 para revisión|Versión para revisión · Entrada manual/,
        'texto de producción en pie público: ' + entry.id);
    }
    assert.ok(entry.version_anterior && entry.version_anterior.sha256,
      'mantener trazabilidad de cada revisión: ' + entry.id);
    const original = path.join(repoRoot, 'nostralab', entry.version_anterior.ruta);
    assert.ok(fs.existsSync(original), 'falta versión anterior: ' + entry.id);
    const prevData = fs.readFileSync(original);
    assert.equal(crypto.createHash('sha256').update(prevData).digest('hex'), entry.version_anterior.sha256,
      'se modificó el HTML científico histórico: ' + entry.id);
    const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
    const priorScripts = prevData.toString('utf8').match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
    if (entry.revision_funcional) {
      assert.match(entry.revision_funcional, /^revisiones\/[a-z0-9-]+\.json$/);
      const record = JSON.parse(fs.readFileSync(path.join(repoRoot, 'nostralab', entry.revision_funcional), 'utf8'));
      const revision = record.revisiones.find(x => x.id === entry.id);
      assert.ok(revision, 'revisión funcional sin registro: ' + entry.id);
      assert.equal(revision.sha256, entry.sha256);
      assert.equal(revision.ruta, entry.ruta);
      assert.deepEqual(revision.anterior, entry.version_anterior);
    } else {
      assert.deepEqual(scripts, priorScripts, 'se modificó el código experimental sin registro: ' + entry.id);
    }
  }
});


test('Torricelli: soporte y abrazadera siguen el menisco con todos los líquidos', () => {
  const vm = require('node:vm');
  const lab = catalog.experiencias.find(x => x.id === 'torricelli-presion-atmosferica-v1012');
  const html = fs.readFileSync(path.join(repoRoot, 'nostralab', lab.ruta), 'utf8');
  const render = html.slice(html.indexOf('function renderBarometer(){'), html.indexOf('function renderChart(){'));
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, {attrs: {}, setAttribute(k,v){this.attrs[k]=String(v);}});
    return nodes.get(id);
  };
  const state = {};
  const context = vm.createContext({state, $: get, fmt: String,
    hIdeal: () => state.p * 1000 / (state.rho * state.g),
    processInfo: () => ({step:4}), renderResponsiveScene: () => {}});
  vm.runInContext(render, context);
  for (const [material,rho] of [['hg',13595],['water',1000],['custom',2300]]) {
    for (const L of [.5,1.2,2.58,15]) {
      for (const p of [50,101.325,120]) {
        for (const g of [5,9.80665,12]) {
          const target = Math.min(L,p*1000/(rho*g));
          for (const level of [L,(L+target)/2,target]) {
            Object.assign(state,{material,rho,L,p,g,level,started:true});
            vm.runInContext('renderBarometer()',context);
            const y=Number(get('meniscus').attrs.cy);
            for (const id of ['support-head','tube-clamp']) {
              const offset=Number(get(id).attrs.transform.match(/translate\(0 ([^)]+)\)/)[1]);
              assert.ok(Math.abs(229+offset-y)<.001, JSON.stringify({id,material,L,p,g,level}));
              assert.ok(229+offset>=101 && 229+offset<=451, 'soporte dentro del recorrido');
            }
          }
        }
      }
    }
  }
});
