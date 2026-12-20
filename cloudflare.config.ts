import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "tipo-de-cambio",
		compatibilityDate: "2026-10-01",
		entrypoint,
		assets: { notFoundHandling: "404-page", runWorkerFirst: ["/api/*"] },
		// En Cloudflare 1 es domingo: "1-5" corre de domingo a jueves. Usa nombres de días.
		triggers: [triggers.scheduled({ schedule: "30 19 * * mon-fri" })],
		observability: { enabled: true },
		env: {
			DB: bindings.d1({ id: "ed538ce0-2c0e-4be8-99c6-d30e8c2aa550", name: "tipo-de-cambio" }),
			ASSETS: bindings.assets(),
			FRANKFURTER_URL: bindings.text("https://api.frankfurter.dev/v2/providers/BANXICO/rates"),
			USER_AGENT: bindings.text("taller-data-app-en-vivo (+https://github.com/chekos/taller-data-app-en-vivo)"),
		},
	},
});
