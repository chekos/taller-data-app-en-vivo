import { env } from "cloudflare:workers";
import { manejarApi } from "./api.ts";
import { ingestar } from "./ingesta.ts";

export default {
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname.startsWith("/api/")) return manejarApi(request, env);
		return env.ASSETS.fetch(request);
	},
	async scheduled(controller, _env, ctx) {
		// Cada día hábil: los últimos 10 días, para reparar solo cualquier día perdido.
		ctx.waitUntil(ingestar(env, 10).then(r => console.log("ingesta", JSON.stringify(r))));
	},
} satisfies ExportedHandler;
