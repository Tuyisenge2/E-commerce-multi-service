import http from "http";
import https from "https";

/**
 * Keeps a Render free-plan service awake by calling its own public /health
 * endpoint on a timer (Render sleeps a service after 15 minutes without traffic).
 *
 * Opt-in per service, because all free services share ~750 hours a month:
 *   KEEP_ALIVE=true                     turn it on (enable it on ONE service only)
 *   KEEP_ALIVE_URL=https://…/health     optional; defaults to $RENDER_EXTERNAL_URL/health
 *   KEEP_ALIVE_INTERVAL_MINUTES=10      optional (default 10); must stay under 15
 */
export const startKeepAlive = (serviceName: string) => {
	if (process.env.KEEP_ALIVE !== "true") return;

	const baseUrl = process.env.RENDER_EXTERNAL_URL;
	const target =
		process.env.KEEP_ALIVE_URL ?? (baseUrl ? `${baseUrl.replace(/\/$/, "")}/health` : "");
	if (!target) {
		console.warn(
			`[${serviceName}] KEEP_ALIVE is on but no URL is known; set KEEP_ALIVE_URL.`,
		);
		return;
	}

	const minutes = Math.min(
		14,
		Math.max(1, Number(process.env.KEEP_ALIVE_INTERVAL_MINUTES) || 10),
	);
	const client = target.startsWith("https:") ? https : http;

	const ping = () => {
		const request = client.get(target, { timeout: 30_000 }, (response) => {
			response.resume(); // discard the body
			if ((response.statusCode ?? 500) >= 400) {
				console.warn(`[${serviceName}] keep-alive got HTTP ${response.statusCode}`);
			}
		});
		request.on("timeout", () => request.destroy(new Error("timed out")));
		request.on("error", (error) =>
			console.warn(`[${serviceName}] keep-alive failed: ${error.message}`),
		);
	};

	const timer = setInterval(ping, minutes * 60_000);
	timer.unref(); // never keeps the process alive on shutdown
	console.log(`[${serviceName}] keep-alive pinging ${target} every ${minutes} min`);
};
