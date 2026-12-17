// Carga histórica del tipo de cambio USD/MXN (FIX de Banxico vía Frankfurter).
//
// Uso:
//   npm run backfill                       # escribe scripts/out/backfill.{sql,json}
//   node scripts/backfill.mjs 2020-01-01   # opcional: desde otra fecha
//
// Luego se carga con el CLI `cf` (sin Wrangler). backfill.json es la misma carga
// en formato batch (una sentencia por elemento), porque D1 rechaza una sola
// sentencia de ~280 KB (SQLITE_TOOBIG). En local:
//   npx cf d1 raw <id-de-la-base> --local --batch="$(cat scripts/out/backfill.json)"
// En la base remota es el mismo comando sin --local.
// backfill.sql queda para leerlo o revisarlo a mano.
//
// Pide la serie completa en una sola llamada, valida cada renglón igual que
// src/ingesta.ts y escribe INSERT … ON CONFLICT en bloques de 30 renglones
// (60 parámetros literales, por debajo del límite de 100 de D1).
// Correrlo dos veces no duplica nada: la fecha es llave primaria.
// No tiene dependencias: solo Node 18+.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const URL_FRANKFURTER = "https://api.frankfurter.dev/v2/providers/BANXICO/rates";
const USER_AGENT = "taller-data-app-en-vivo (+https://github.com/chekos/taller-data-app-en-vivo)";
const PRIMER_DIA = "1991-11-12"; // primer dato de la serie FIX en Frankfurter
const RENGLONES_POR_INSERT = 30;

const aqui = dirname(fileURLToPath(import.meta.url));
const salida = join(aqui, "out", "backfill.sql");
const salidaBatch = join(aqui, "out", "backfill.json");

const isoUTC = d => d.toISOString().slice(0, 10);

function esFechaISO(texto) {
	if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
	const d = new Date(`${texto}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && isoUTC(d) === texto;
}

// Mismas reglas que validar() en src/ingesta.ts.
function validar(r) {
	if (!r || typeof r !== "object") return null;
	const { date, base, quote, rate } = r;
	if (!esFechaISO(date)) return null;
	if (base !== "USD" || quote !== "MXN") return null;
	if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 1 || rate > 50) return null;
	return { fecha: date, valor: rate };
}

async function main() {
	const desde = process.argv[2] ?? PRIMER_DIA;
	if (!esFechaISO(desde)) throw new Error(`Fecha inicial inválida: ${desde} (usa AAAA-MM-DD)`);
	const hasta = isoUTC(new Date());

	const url = new URL(URL_FRANKFURTER);
	url.searchParams.set("from", desde);
	url.searchParams.set("to", hasta);
	url.searchParams.set("base", "USD");
	url.searchParams.set("quotes", "MXN");

	console.log(`Pidiendo ${desde} a ${hasta} a Frankfurter…`);
	let respuesta;
	try {
		respuesta = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
	} catch (e) {
		throw new Error(`No se pudo conectar con Frankfurter: ${e.message}`);
	}
	if (!respuesta.ok) throw new Error(`Frankfurter respondió ${respuesta.status} ${respuesta.statusText}`);
	const cuerpo = await respuesta.json();
	if (!Array.isArray(cuerpo) || cuerpo.length === 0) throw new Error("Frankfurter no regresó datos");

	// Validar y quitar fechas repetidas (gana la última).
	const porFecha = new Map();
	for (const r of cuerpo) {
		const d = validar(r);
		if (d) porFecha.set(d.fecha, d.valor);
	}
	const datos = [...porFecha].sort(([a], [b]) => a.localeCompare(b));
	if (datos.length === 0) throw new Error("Ningún renglón pasó la validación");

	const sentencias = [];
	for (let i = 0; i < datos.length; i += RENGLONES_POR_INSERT) {
		const valores = datos
			.slice(i, i + RENGLONES_POR_INSERT)
			.map(([fecha, valor]) => `('${fecha}', ${valor})`)
			.join(",\n  ");
		sentencias.push(
			`INSERT INTO tipo_cambio (fecha, valor) VALUES\n  ${valores}\n` +
				`ON CONFLICT(fecha) DO UPDATE SET valor = excluded.valor, ` +
				`actualizado_en = strftime('%Y-%m-%dT%H:%M:%SZ', 'now');`,
		);
	}

	const encabezado = `-- Carga histórica USD/MXN generada por scripts/backfill.mjs el ${new Date().toISOString()}\n` +
		`-- ${datos.length} renglones, de ${datos[0][0]} a ${datos.at(-1)[0]}\n`;
	await mkdir(dirname(salida), { recursive: true });
	await writeFile(salida, `${encabezado}${sentencias.join("\n")}\n`);
	await writeFile(salidaBatch, JSON.stringify(sentencias.map(sql => ({ sql }))));

	console.log(`Recibidos: ${cuerpo.length} · válidos: ${datos.length} · descartados: ${cuerpo.length - datos.length}`);
	console.log(`Rango: ${datos[0][0]} a ${datos.at(-1)[0]}`);
	console.log(`Escrito: ${salida} y ${salidaBatch} (${sentencias.length} sentencias)`);
}

main().catch(e => {
	console.error(`Error en la carga histórica: ${e.message}`);
	process.exit(1);
});
