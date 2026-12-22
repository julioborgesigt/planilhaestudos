import { env } from 'cloudflare:workers';

const CLOUDFLARE_TEST_SECRET_PREFIX = '1x0000000000000000000000000000000';

export async function verifyTurnstileToken(
	token: string | null | undefined,
	remoteIp?: string | null
): Promise<boolean> {
	const secret = env.TURNSTILE_SECRET_KEY;
	if (!secret || secret.startsWith(CLOUDFLARE_TEST_SECRET_PREFIX)) {
		return true;
	}
	if (!token) return false;

	try {
		const formData = new FormData();
		formData.set('secret', secret);
		formData.set('response', token);
		if (remoteIp) formData.set('remoteip', remoteIp);

		const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
			method: 'POST',
			body: formData
		});
		if (!res.ok) return false;
		const data = (await res.json()) as { success: boolean };
		return Boolean(data.success);
	} catch {
		return false;
	}
}
