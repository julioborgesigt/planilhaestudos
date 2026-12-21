declare global {
	namespace App {
		interface Locals {
			user: {
				id: string;
				name: string;
				email: string;
				timezone: string;
				activePlanId: string | null;
			} | null;
			sessionId: string | null;
			d1Bookmark?: string | null;
		}
	}
}

export {};
