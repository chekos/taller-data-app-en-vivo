// Fase 5 · API pública de solo lectura sobre la tabla tipo_cambio (D1).
// Contrato: README.md, sección "## API".

const SERIE = "USD/MXN";
const FUENTE = "Banco de México (www.banxico.org.mx), vía Frankfurter";
const CACHE_OK = "public, max-age=3600";

type Fila = { fecha: string; valor: number };

class ErrorApi extends Error {
	constructor(readonly status: number, message: string) {
		super(message);
	}
}

export async function manejarApi(request: Request, env: Env): Promise<Response> {
	try {
		if (request.method !== "GET" && request.method !== "HEAD") {
			const r = error(405, "Método no permitido. Usa GET.");
			r.headers.set("Allow", "GET, HEAD");
			return r;
		}
		const url = new URL(request.url);
		const ruta = url.pathname.replace(/\/+$/, "");
		if (ruta === "/api/ultimo") return await ultimo(env);
		if (ruta === "/api/tipo-cambio") return await tipoCambio(url, env);
		return error(404, `No existe la ruta ${url.pathname}. Prueba /api/ultimo o /api/tipo-cambio.`);
	} catch (e) {
		if (e instanceof ErrorApi) return error(e.status, e.message);
		console.error("api", e);
		return error(500, "Error interno al consultar los datos.");
	}
}

// GET /api/ultimo: el dato más reciente y su cambio contra el día hábil anterior.
async function ultimo(env: Env): Promise<Response> {
	const { results } = await env.DB
		.prepare("SELECT fecha, valor FROM tipo_cambio ORDER BY fecha DESC LIMIT ?")
		.bind(2)
		.all<Fila>();
	const [hoy, ayer] = results;
	if (!hoy) throw sinDatos();
	const variacion = ayer ? redondear(hoy.valor - ayer.valor, 4) : null;
	const variacion_pct = ayer ? redondear(((hoy.valor - ayer.valor) / ayer.valor) * 100, 2) : null;
	return json({
		serie: SERIE,
		fecha: hoy.fecha,
		valor: hoy.valor,
		anterior: ayer ? { fecha: ayer.fecha, valor: ayer.valor } : null,
		variacion,
		variacion_pct,
		fuente: FUENTE,
	});
}

// GET /api/tipo-cambio?desde&hasta[&formato=csv]: la serie en un rango, de la más vieja a la más nueva.
async function tipoCambio(url: URL, env: Env): Promise<Response> {
	const p = url.searchParams;
	const formato = (p.get("formato") ?? "json").toLowerCase();
	if (formato !== "json" && formato !== "csv") {
		throw new ErrorApi(400, `Formato desconocido: "${p.get("formato")}". Usa formato=json o formato=csv.`);
	}
	const desdePedido = leerFecha(p.get("desde"), "desde");
	const hastaPedido = leerFecha(p.get("hasta"), "hasta");
	if (desdePedido && hastaPedido && desdePedido > hastaPedido) {
		throw new ErrorApi(400, `"desde" (${desdePedido}) es posterior a "hasta" (${hastaPedido}).`);
	}

	const maximo = await env.DB.prepare("SELECT MAX(fecha) AS fecha FROM tipo_cambio").first<{ fecha: string | null }>();
	if (!maximo?.fecha) throw sinDatos();

	const hasta = hastaPedido ?? maximo.fecha;
	const desde = desdePedido ?? unAnioAntes(hasta);

	const { results: datos } = await env.DB
		.prepare("SELECT fecha, valor FROM tipo_cambio WHERE fecha >= ? AND fecha <= ? ORDER BY fecha ASC")
		.bind(desde, hasta)
		.all<Fila>();

	if (formato === "csv") {
		const csv = "fecha,valor\n" + datos.map(d => `${d.fecha},${d.valor}`).join("\n") + (datos.length ? "\n" : "");
		return new Response(csv, {
			headers: {
				"Content-Type": "text/csv; charset=utf-8",
				"Content-Disposition": `attachment; filename="tipo-cambio_MXN-USD_${desde}_${hasta}.csv"`,
				"Cache-Control": CACHE_OK,
			},
		});
	}
	return json({ serie: SERIE, desde, hasta, n: datos.length, datos, fuente: FUENTE });
}

// Acepta solo fechas reales en AAAA-MM-DD (rechaza 2026-02-30, 2026-13-01, etc.).
function leerFecha(valor: string | null, nombre: string): string | null {
	if (valor === null || valor === "") return null;
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
	if (m) {
		const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
		const f = new Date(Date.UTC(a, mes - 1, d));
		if (f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d) return valor;
	}
	throw new ErrorApi(400, `"${nombre}" no es una fecha válida: "${valor}". Usa AAAA-MM-DD, por ejemplo 2026-12-16.`);
}

// Misma fecha un año antes; el 29 de febrero pasa al 28.
function unAnioAntes(fecha: string): string {
	const [a, m, d] = fecha.split("-").map(Number);
	const ultimoDia = new Date(Date.UTC(a - 1, m, 0)).getUTCDate();
	return `${String(a - 1).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(d, ultimoDia)).padStart(2, "0")}`;
}

function redondear(n: number, decimales: number): number {
	const f = 10 ** decimales;
	return Math.round(n * f) / f;
}

function sinDatos(): ErrorApi {
	return new ErrorApi(503, "Todavía no hay datos cargados. Intenta más tarde.");
}

function json(cuerpo: unknown): Response {
	return Response.json(cuerpo, { headers: { "Cache-Control": CACHE_OK } });
}

function error(status: number, mensaje: string): Response {
	return Response.json({ error: mensaje }, { status, headers: { "Cache-Control": "no-store" } });
}
