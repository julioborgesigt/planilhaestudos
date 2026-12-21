export interface LocalClock {
	todayIso: string; // "2026-12-21"
	minutesSinceMidnight: number; // 0..1439
}

const WEEKDAYS_PT_BR = [
	'Domingo',
	'Segunda',
	'Terça',
	'Quarta',
	'Quinta',
	'Sexta',
	'Sábado'
] as const;

export function getLocalClock(now: Date = new Date(), timeZone = 'America/Recife'): LocalClock {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(now);

	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
	const todayIso = `${get('year')}-${get('month')}-${get('day')}`;
	const minutesSinceMidnight = Number(get('hour')) * 60 + Number(get('minute'));

	return { todayIso, minutesSinceMidnight };
}

export function parseHhMmToMinutes(hhmm: string): number {
	const [hStr, mStr] = hhmm.trim().split(':');
	const h = Number(hStr ?? 0);
	const m = Number(mStr ?? 0);
	return h * 60 + m;
}

/**
 * Soma ou subtrai dias civis em uma string ISO YYYY-MM-DD de forma imune a fuso horário.
 */
export function addDaysIso(isoDate: string, deltaDays: number): string {
	const [y, m, d] = isoDate.split('-').map(Number);
	const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
	const yy = utc.getUTCFullYear();
	const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
	const dd = String(utc.getUTCDate()).padStart(2, '0');
	return `${yy}-${mm}-${dd}`;
}

export function getUtcDayOfWeek(isoDate: string): number {
	const [y, m, d] = isoDate.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Dom .. 6=Sáb
}

export function getWeekdayPtBr(isoDate: string): string {
	return WEEKDAYS_PT_BR[getUtcDayOfWeek(isoDate)];
}

export function formatIsoToBrDate(isoDate: string): string {
	const [y, m, d] = isoDate.split('-');
	return `${d}/${m}/${y}`;
}

export function formatHoursDecimalPtBr(hours: number, fractionDigits = 2): string {
	return hours.toLocaleString('pt-BR', {
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits
	});
}

export function formatPercentPtBr(ratio: number | null, fractionDigits = 1): string {
	if (ratio == null || Number.isNaN(ratio)) return '—';
	return `${(ratio * 100).toLocaleString('pt-BR', {
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits
	})}%`;
}
