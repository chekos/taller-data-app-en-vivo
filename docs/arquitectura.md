# Arquitectura

Un solo Worker de Cloudflare hace tres trabajos. Todo cabe en el plan gratuito.

```
                 cada día hábil, 19:30 UTC
 Frankfurter ───────────────────────────────▶ Worker: scheduled()
 (FIX de Banxico)                                │ upsert de los últimos 10 días
                                                 ▼
                                             D1: tipo_cambio
                                                 │
 Navegador ──▶ Cloudflare Access ──▶ Worker: fetch()
 (correo + PIN)                        ├─ /api/tipo-cambio   JSON o CSV por rango
                                       ├─ /api/ultimo        último dato y variación
                                       └─ /                  dashboard (public/)
```

## Las piezas

| Pieza | Qué hace | Límite del plan gratuito que nos importa |
|---|---|---|
| `scheduled()` | Pide a Frankfurter los últimos 10 días y los guarda sin duplicar. | 10 ms de CPU por ejecución: por eso solo trae unos cuantos días. |
| D1 `tipo_cambio` | Nuestra copia de la serie, ~8,800 renglones. | 5 millones de renglones leídos al día: unas 560 consultas de la serie completa. |
| `/api/*` | Lee D1 y responde JSON o CSV. | 100,000 peticiones al día. |
| `public/` | HTML + Observable Plot, sin paso de build. | Gratis e ilimitado. |
| Cloudflare Access | Solo entran los correos de la lista, con un PIN por correo. | Gratis hasta 50 personas. |

## La carga histórica

No la hace el Worker. [`scripts/backfill.mjs`](../scripts/backfill.mjs) (`npm run backfill`) pide la serie completa en una sola llamada, valida cada renglón con las mismas reglas que la ingesta diaria y escribe `scripts/out/backfill.sql` (para leerlo) y `scripts/out/backfill.json` (para cargarlo) con `INSERT … ON CONFLICT` en bloques de 30 renglones. Se carga con el CLI `cf` como un batch, una sentencia por bloque, porque D1 rechaza una sola sentencia tan larga:

```sh
npx cf d1 raw <id-de-la-base> --local --batch="$(cat scripts/out/backfill.json)"   # sin --local para la base remota
```

Correrlo otra vez no duplica nada: la fecha es la llave primaria.

## La tabla

[`migrations/0001_tipo_cambio.sql`](../migrations/0001_tipo_cambio.sql)

| Columna | Tipo | Ejemplo | Para qué |
|---|---|---|---|
| `fecha` | TEXT, llave primaria | `2026-12-16` | En ISO para que ordenar por texto sea ordenar por fecha. La llave primaria impide duplicados. |
| `valor` | REAL | `19.966` | Pesos por dólar. Tiene que ser mayor que cero. |
| `serie` | TEXT | `USD/MXN` | Por si después agregamos otra moneda. |
| `fuente` | TEXT | `BANXICO via Frankfurter` | De dónde salió el renglón. |
| `actualizado_en` | TEXT | `2026-12-16T19:30:02Z` | Cuándo lo escribimos. |

## La API de afuera, protegida

Access cubre todo el dominio `*.workers.dev`, la API incluida. Para que un script (no una persona) consulte la API se usa un **service token** de Access, también gratis: el script manda `CF-Access-Client-Id` y `CF-Access-Client-Secret`.

## Comandos de `cf` que usamos

Todo con el CLI `cf` (nunca Wrangler). La base D1 se identifica por su ID, que está en `cloudflare.config.ts`.

| Para qué | Comando |
|---|---|
| Servidor local | `npm run dev` (`cf dev`) |
| Aplicar migraciones | `cf d1 migrations apply <ID>` (agrega `--local` para la base local) |
| Generar la carga histórica | `npm run backfill` → `scripts/out/backfill.json` |
| Cargar la historia | `cf d1 raw <ID> --batch="$(cat scripts/out/backfill.json)"` |
| Consultar | `cf d1 raw <ID> --sql="SELECT COUNT(*) FROM tipo_cambio"` |
| Desplegar | `npm run deploy` (`cf deploy`) |

Detalles que nos costaron:

- `cf d1 query --local` no existe; para la base local usa `cf d1 raw … --local`.
- `cf` no ejecuta un archivo `.sql` completo: por eso el backfill también genera el JSON por lotes.
- La plantilla de `cf init workers` pedía `@cloudflare/vite-plugin@beta`, que no existe en npm; usamos `^2.1.1`.
- El disparador programado no se puede invocar desde el explorador local de `cf dev`; lo verificamos en los logs después de desplegar.

## Access

- Equipo de Zero Trust: `cimarronio` (ya existía en la cuenta), con entrada por código de un solo uso al correo.
- Aplicación de Access "Taller heymaestro.app · Tipo de cambio": cubre `tipo-de-cambio.chekos.workers.dev` y las URLs de vista previa `*-tipo-de-cambio.chekos.workers.dev`.
- Política "Estudiantes del taller de heymaestro.app": permite solo los correos de la lista. Para agregar a alguien, edita la política en el panel de Zero Trust o con `cf zero-trust access applications update`.
- Sin sesión, la página, `/api/*` y los archivos estáticos redirigen al login de Access. Los scripts usan un service token (ver arriba).
