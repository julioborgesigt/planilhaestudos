import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		cloudflare({
			persistState: { path: '../../.cloudflare/state' },
			remoteBindings: Boolean(process.env.CLOUDFLARE_API_TOKEN)
		})
	]
});
