<script lang="ts">
	import { pcpeSeedData } from '@planilhaestudos/shared/seed-data';
</script>

<main class="mx-auto max-w-4xl p-8">
	<h1 class="text-2xl font-bold text-navy-800 dark:text-white">{pcpeSeedData.plan.name}</h1>
	<p class="mt-2 text-sm text-slate-600 dark:text-slate-400">
		{pcpeSeedData.plan.totalDays} dias · {pcpeSeedData.plan.totals.netHours}h líquidas
	</p>
</main>
