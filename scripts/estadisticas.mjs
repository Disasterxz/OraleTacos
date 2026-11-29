// Registra el conteo de descargas de cada asset de los releases de GitHub
// y genera el resumen mensual. Lo ejecuta el workflow diario
// .github/workflows/estadisticas.yml. Requiere Node 20+ (fetch nativo).

import { readFile, writeFile, mkdir } from 'node:fs/promises';

const REPO = process.env.GITHUB_REPOSITORY || 'Disasterxz/OraleTacos';
const TOKEN = process.env.GITHUB_TOKEN || '';
const DATA = 'stats/descargas.json';
const MD = 'stats/DESCARGAS.md';

const headers = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

async function todosLosReleases() {
  const out = [];
  for (let page = 1; ; page++) {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, { headers });
    if (!r.ok) throw new Error(`GitHub releases respondió ${r.status}: ${await r.text()}`);
    const lote = await r.json();
    out.push(...lote);
    if (lote.length < 100) break;
  }
  return out;
}

const hoy = new Date().toISOString().slice(0, 10);
const mes = hoy.slice(0, 7);

let datos = { creado: hoy, historial: [] };
try {
  datos = JSON.parse(await readFile(DATA, 'utf8'));
} catch {
  // primera ejecución: no hay historial todavía
}

const releases = await todosLosReleases();
const assets = {};
const versiones = {};
for (const rel of releases) {
  for (const a of rel.assets) {
    assets[a.name] = a.download_count;
    versiones[a.name] = rel.tag_name;
  }
}
const total = Object.values(assets).reduce((s, n) => s + n, 0);

// Una foto por día: si ya existe la de hoy, se reemplaza (la ejecución es idempotente).
datos.historial = datos.historial.filter((s) => s.fecha !== hoy);
datos.historial.push({ fecha: hoy, total, assets });
datos.historial.sort((a, b) => a.fecha.localeCompare(b.fecha));
datos.actualizado = hoy;

// Descargas por mes: acumulado al cierre del mes menos acumulado al cierre del mes anterior.
// Para el primer mes registrado la base es 0: incluye todo lo descargado antes
// (GitHub no guarda historial), por eso se marca como aproximado.
function resumenMensual(historial, valor) {
  const porMes = new Map();
  for (const s of historial) {
    const m = s.fecha.slice(0, 7);
    if (!porMes.has(m)) porMes.set(m, []);
    porMes.get(m).push(s);
  }
  const meses = [...porMes.keys()].sort();
  let anterior = null;
  return meses.map((m) => {
    const fotos = porMes.get(m);
    const cierre = valor(fotos[fotos.length - 1]);
    const primero = anterior === null;
    const base = anterior ?? 0;
    anterior = cierre;
    return { mes: m, descargas: Math.max(0, cierre - base), acumulado: cierre, aproximado: primero };
  });
}

const nombres = [...new Set(datos.historial.flatMap((s) => Object.keys(s.assets)))].sort();
const mensual = resumenMensual(datos.historial, (s) => s.total);
const porAsset = Object.fromEntries(
  nombres.map((n) => [n, resumenMensual(datos.historial, (s) => s.assets[n] ?? 0)]),
);
datos.mensual = mensual;

await mkdir('stats', { recursive: true });
await writeFile(DATA, JSON.stringify(datos, null, 2) + '\n');

const filas = (arr) => arr.map((r) => `| ${r.mes} | ${r.descargas} | ${r.acumulado} |`).join('\n');
const md = `# Descargas de ¡Órale Tacos!

Generado automáticamente el ${hoy} por \`scripts/estadisticas.mjs\`.
Fuente: contador \`download_count\` de cada asset de los releases de GitHub.

**Total acumulado: ${total} descargas**

## Por versión (acumulado)

| Asset | Versión | Descargas |
|---|---|---|
${nombres.map((n) => `| ${n} | ${versiones[n] ?? '—'} | ${assets[n] ?? 0} |`).join('\n')}

## Por mes (total)

| Mes | Descargas del mes | Acumulado al cierre |
|---|---|---|
${filas(mensual)}

${mensual.some((r) => r.aproximado) ? '> El primer mes incluye todas las descargas previas al registro (es aproximado).\n' : ''}
## Por mes y asset

${nombres.map((n) => `### ${n}\n\n| Mes | Descargas del mes | Acumulado al cierre |\n|---|---|---|\n${filas(porAsset[n])}\n`).join('\n')}
> Notas: GitHub no guarda historial; el mes se calcula con las fotos diarias de \`stats/descargas.json\`.
> Cada descarga cuenta, incluidas las que hace la actualización automática y las de pruebas.
> Esto mide descargas de archivos, no jugadores activos.
`;
await writeFile(MD, md);

console.log(`Total: ${total} | assets: ${nombres.length} | meses: ${mensual.length}`);
