# Tipo de cambio peso-dólar, en vivo

App de datos construida en vivo en un taller de [heymaestro.app](https://heymaestro.app): el tipo de cambio FIX del Banco de México, cuántos pesos mexicanos (MXN) cuesta un dólar estadounidense (USD), desde 1991. Corre en Cloudflare y solo entran los correos invitados.

- **Dashboard:** gráfica por periodo, cifras clave y promedios móviles.
- **API:** los mismos datos en JSON o CSV.
- **Descargas:** CSV, Excel y PDF del periodo elegido.
- **Se actualiza sola** cada día hábil a las 19:30 UTC, después de que Banxico publica.
- **Todo en el plan gratuito** de Cloudflare.

Datos: Banco de México (www.banxico.org.mx), vía Frankfurter (api.frankfurter.dev).

## Cómo está hecha

Un solo Worker de Cloudflare hace tres trabajos:

| Pieza | Qué hace | Dónde vive |
|---|---|---|
| Tarea programada | Trae los últimos 10 días de Frankfurter y los guarda sin duplicar | `src/ingesta.ts` |
| API | `/api/ultimo` y `/api/tipo-cambio` leen de D1 | `src/api.ts` |
| Dashboard | Página estática que consume la API | `public/index.html` |

La base es D1 (SQLite), con una tabla `tipo_cambio`: [`migrations/0001_tipo_cambio.sql`](migrations/0001_tipo_cambio.sql). Cloudflare Access protege la página y la API con un código de un solo uso al correo. Detalles en [la arquitectura](docs/arquitectura.md) y en [de dónde salen los datos](docs/fuente.md).

## Correrla en tu máquina

Necesitas Node y el CLI [`cf`](https://developers.cloudflare.com/) de Cloudflare, con sesión iniciada (`cf auth whoami`).

```bash
npm install
npm run backfill
```

Con eso tienes las dependencias y `scripts/out/backfill.json`, la historia completa desde 1991. Luego crea la tabla y carga la historia en la base local (`<ID>` es el de la base D1 en `cloudflare.config.ts`):

```bash
cf d1 migrations apply <ID> --local
cf d1 raw <ID> --local --batch="$(cat scripts/out/backfill.json)"
npm run dev
```

Abre la URL que imprime `cf dev`.

## Desplegarla en tu cuenta

1. Crea la base: `cf d1 create --name tipo-de-cambio` y pon su ID en `cloudflare.config.ts`.
2. Aplica la migración y carga la historia con los mismos comandos de arriba, sin `--local`.
3. Despliega: `npm run deploy`. Te da la URL `*.workers.dev` y registra la tarea diaria.
4. Protégela con Access: en Zero Trust crea una aplicación *self-hosted* para tu URL `workers.dev` y para `*-<tu-worker>.<tu-subdominio>.workers.dev` (las vistas previas), con una política que permita solo tu lista de correos y entrada por código de un solo uso.
5. Prueba el candado en una ventana privada: un correo de la lista entra, otro no.

Para llamar la API desde un script detrás de Access, usa un *service token*: la sección técnica del dashboard explica cómo crearlo y trae ejemplos en seis lenguajes.

El plan del taller, fase por fase, está en [`artefactos/flujo-de-trabajo.html`](artefactos/flujo-de-trabajo.html).

## API

Todas las respuestas citan la fuente. Las fechas van en `AAAA-MM-DD`.

### `GET /api/ultimo`

El dato más reciente y cuánto cambió contra el día hábil anterior.

```json
{
  "serie": "USD/MXN",
  "fecha": "2026-12-16",
  "valor": 19.966,
  "anterior": { "fecha": "2026-12-15", "valor": 19.8737 },
  "variacion": 0.0923,
  "variacion_pct": 0.46,
  "fuente": "Banco de México (www.banxico.org.mx), vía Frankfurter"
}
```

`variacion` positiva quiere decir que el peso se depreció: cuesta más comprar un dólar.

### `GET /api/tipo-cambio?desde=AAAA-MM-DD&hasta=AAAA-MM-DD`

La serie en un rango, ordenada de la fecha más vieja a la más nueva.

- Sin `hasta`: hasta el último dato.
- Sin `desde`: un año antes de `hasta`.
- `formato=csv` devuelve un CSV para abrir en Excel.

```json
{
  "serie": "USD/MXN",
  "desde": "2026-12-10",
  "hasta": "2026-12-16",
  "n": 5,
  "datos": [
    { "fecha": "2026-12-10", "valor": 19.8703 },
    { "fecha": "2026-12-11", "valor": 19.9222 },
    { "fecha": "2026-12-14", "valor": 19.8735 },
    { "fecha": "2026-12-15", "valor": 19.8737 },
    { "fecha": "2026-12-16", "valor": 19.966 }
  ],
  "fuente": "Banco de México (www.banxico.org.mx), vía Frankfurter"
}
```

Errores: `400` con `{ "error": "…" }` si una fecha no es válida o `desde` es posterior a `hasta`. Las respuestas se pueden guardar en caché una hora.
