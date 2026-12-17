-- Tabla principal: un renglón por día hábil con el tipo de cambio FIX.
-- fecha en ISO (AAAA-MM-DD) para que ordenar y filtrar por texto funcione.
CREATE TABLE IF NOT EXISTS tipo_cambio (
  fecha          TEXT PRIMARY KEY,                          -- 2026-12-16
  valor          REAL NOT NULL CHECK (valor > 0),           -- pesos por dólar, 19.966
  serie          TEXT NOT NULL DEFAULT 'USD/MXN',
  fuente         TEXT NOT NULL DEFAULT 'BANXICO via Frankfurter',
  actualizado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
