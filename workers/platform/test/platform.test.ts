import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

describe('pcpe-platform Worker health & RPC', () => {
	it('responde /health no runtime workerd real', async () => {
		const res = await exports.default.fetch('https://pcpe-platform.internal/health');
		expect(res.status).toBe(200);
		const body = (await res.json()) as { ok: boolean; worker: string };
		expect(body.ok).toBe(true);
		expect(body.worker).toBe('pcpe-platform');
	});
});
