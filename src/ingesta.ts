// Fase 4 · Ingesta diaria.
// Pide a Frankfurter (FIX de Banxico) los últimos `dias` días y los guarda en D1
// sin duplicar: si la fecha ya existe, solo actualiza el valor.

/** Un renglón tal como lo regresa Frankfurter. */
interface RenglonFrankfurter {
	date: string;
	base: string;
	quote: string;
	rate: number;
}

/** Un renglón ya validado, listo para D1. */
export interface Dato {
	fecha: string;
	valor: number;
}

export interface ResultadoIngesta {
	pedidos: number; // renglones que regresó Frankfurter
	validos: number; // renglones que pasaron la validación
	guardados: number; // renglones escritos (insertados o actualizados) en D1
	desde: string; // primer día pedido (AAAA-MM-DD)
	hasta: string; // último día pedido (AAAA-MM-DD)
}

// D1 acepta máximo 100 parámetros por consulta; usamos una consulta por renglón
// (2 parámetros) y mandamos varias juntas en un batch.
const RENGLONES_POR_BATCH = 50;

const UPSERT = `INSERT INTO tipo_cambio (fecha, valor, actualizado_en)
VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
ON CONFLICT(fecha) DO UPDATE SET
  valor = excluded.valor,
  actualizado_en = excluded.actualizado_en`;

/** Fecha UTC en formato AAAA-MM-DD. */
function isoUTC(d: Date): string {
	return d.toISOString().slice(0, 10);
}

/** ¿Es una fecha real en formato AAAA-MM-DD? */
function esFechaISO(texto: unknown): texto is string {
	if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
	const d = new Date(`${texto}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && isoUTC(d) === texto;
}

/**
 * Valida un renglón de Frankfurter. Regresa el dato limpio o null si no sirve.
 * Un peso por dólar fuera de 1–50 es casi seguro un error de la fuente.
 */
export function validar(r: unknown): Dato | null {
	if (!r || typeof r !== "object") return null;
	const { date, base, quote, rate } = r as Partial<RenglonFrankfurter>;
	if (!esFechaISO(date)) return null;
	if (base !== "USD" || quote !== "MXN") return null;
	if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 1 || rate > 50) return null;
	return { fecha: date, valor: rate };
}

export async function ingestar(env: Env, dias: number): Promise<ResultadoIngesta> {
	const hoy = new Date();
	const desde = isoUTC(new Date(hoy.getTime() - dias * 86_400_000));
	const hasta = isoUTC(hoy);

	const url = new URL(env.FRANKFURTER_URL);
	url.searchParams.set("from", desde);
	url.searchParams.set("to", hasta);
	url.searchParams.set("base", "USD");
	url.searchParams.set("quotes", "MXN");

	let respuesta: Response;
	try {
		respuesta = await fetch(url, {
			headers: { "User-Agent": env.USER_AGENT, Accept: "application/json" },
		});
	} catch (e) {
		throw new Error(`Ingesta: no se pudo conectar con Frankfurter (${String(e)})`);
	}
	if (!respuesta.ok) {
		throw new Error(`Ingesta: Frankfurter respondió ${respuesta.status} ${respuesta.statusText}`);
	}

	let cuerpo: unknown;
	try {
		cuerpo = await respuesta.json();
	} catch {
		throw new Error("Ingesta: Frankfurter no regresó JSON válido");
	}
	if (!Array.isArray(cuerpo)) {
		throw new Error("Ingesta: se esperaba una lista de renglones de Frankfurter");
	}
	if (cuerpo.length === 0) {
		throw new Error(`Ingesta: Frankfurter no regresó datos entre ${desde} y ${hasta}`);
	}

	const datos = cuerpo.map(validar).filter((d): d is Dato => d !== null);
	const descartados = cuerpo.length - datos.length;
	if (descartados > 0) console.warn(`Ingesta: se descartaron ${descartados} renglones inválidos`);
	if (datos.length === 0) {
		throw new Error("Ingesta: ningún renglón de Frankfurter pasó la validación");
	}

	const consulta = env.DB.prepare(UPSERT);
	let guardados = 0;
	for (let i = 0; i < datos.length; i += RENGLONES_POR_BATCH) {
		const bloque = datos.slice(i, i + RENGLONES_POR_BATCH);
		const resultados = await env.DB.batch(bloque.map(d => consulta.bind(d.fecha, d.valor)));
		guardados += resultados.reduce((suma, r) => suma + (r.meta.changes ?? 0), 0);
	}

	return { pedidos: cuerpo.length, validos: datos.length, guardados, desde, hasta };
}
