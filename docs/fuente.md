# De dónde salen los datos

El tipo de cambio es el **FIX** que publica el Banco de México: pesos mexicanos por un dólar, un dato por día hábil bancario. Lo traemos por **Frankfurter** (api.frankfurter.dev), un servicio gratis y sin llave que copia las cifras oficiales de varios bancos centrales. Es la misma fuente que usa el reporte semanal.

## Por qué Frankfurter y no la API de Banxico directo

| | Frankfurter | API SIE de Banxico |
|---|---|---|
| Llave | No necesita | Token personal (se pide con un captcha) |
| Historia completa | Una sola llamada, 8,821 días | Hay que pedirla por partes, con límite de 200 consultas cada 5 minutos |
| Formato | Fecha ISO y número | Fecha `dd/mm/aaaa`, valor como texto y `N/E` sin dato |
| Riesgo | Es un intermediario y no garantiza disponibilidad | Es la fuente oficial |

Para cubrir el riesgo guardamos nuestra propia copia en D1: si Frankfurter no responde un día, la página sigue mostrando lo último que guardamos.

## La llamada

```bash
curl -s -A "taller-data-app-en-vivo" \
  "https://api.frankfurter.dev/v2/providers/BANXICO/rates?from=2026-12-10&to=2026-12-16&base=USD&quotes=MXN"
```

- `providers/BANXICO`: solo cifras del Banco de México.
- `base=USD&quotes=MXN`: pesos por un dólar.
- `from` y `to` en `AAAA-MM-DD`. Sin `to` trae hasta hoy.
- **Sin `from` ni `to` trae solo el último dato.** Eso usa la tarea diaria.
- Mandamos un `User-Agent` que diga quiénes somos.

## La respuesta

Una lista, un objeto por día hábil ([ejemplo guardado](../datos/muestra-frankfurter.json)):

```json
[
  { "date": "2026-12-15", "base": "USD", "quote": "MXN", "rate": 19.8737 },
  { "date": "2026-12-16", "base": "USD", "quote": "MXN", "rate": 19.966 }
]
```

## Lo que revisamos (17 de diciembre de 2026)

- Primer dato: **12/11/1991** (3.0735). Último: **16/12/2026** (19.966).
- 8,821 días, sin fechas repetidas y todos los valores son números.
- Mínimo 3.0606, máximo 25.1185.
- Fines de semana y días feriados no aparecen: no hay huecos que rellenar, simplemente no hay renglón.
- Responde con `Access-Control-Allow-Origin: *` y guarda en caché unas 6 horas.
- Desde 1991 la serie ya está en "nuevos pesos" (la reforma de 1993 le quitó tres ceros al peso), así que no hay que ajustar nada.

## Cuándo sale el dato nuevo

Banxico publica el FIX a partir de las **12:00 de Ciudad de México** (18:00 UTC) los días hábiles bancarios. Nuestra tarea diaria corre a las **19:30 UTC de lunes a viernes** y pide los últimos 10 días, no solo uno: si un día falló, al siguiente se corrige solo.

## Cómo citarlo

Banco de México autoriza usar y reproducir su información citando la fuente. En la página y en la API ponemos:

> Datos: Banco de México (www.banxico.org.mx), vía Frankfurter (api.frankfurter.dev).
