// Stands in for the "obsidian" module when tools/tune runs the plugin's AI code in Node.
// requestUrl goes to the tuner, which counts tokens and money and keeps a cache.
type Req = { url: string; method?: string; headers?: Record<string, string>; body?: string; throw?: boolean };
export function requestUrl(o: Req): Promise<{ status: number; json: unknown; text: string }> {
	const send = (globalThis as unknown as { __tuneRequest: (o: Req) => Promise<{ status: number; json: unknown; text: string }> }).__tuneRequest;
	return send(o);
}
export type App = unknown;
