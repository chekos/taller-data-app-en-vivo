# Tipo de cambio peso-dólar, en vivo

App de datos construida en vivo en un taller de G-Maestro: el tipo de cambio FIX del Banco de México (pesos por dólar) desde 1991, servido desde Cloudflare y protegido con Cloudflare Access.

- Una página con la gráfica y las cifras clave.
- Una API JSON con los datos detrás de la gráfica.
- Todo en el plan gratuito de Cloudflare.

El plan del taller está en [`artefactos/flujo-de-trabajo.html`](artefactos/flujo-de-trabajo.html).

Datos: Banco de México (www.banxico.org.mx), vía Frankfurter (api.frankfurter.dev).

## Documentos

- [De dónde salen los datos](docs/fuente.md)
- [Arquitectura y tabla](docs/arquitectura.md)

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
