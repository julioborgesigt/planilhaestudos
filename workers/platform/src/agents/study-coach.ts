import { DurableObject } from 'cloudflare:workers';
import { and, desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { ulid } from 'ulidx';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import { computeBlockAccuracy, computeCountedStudiedMinutes } from '@planilhaestudos/shared/domain';
import { pcpeSeedData } from '@planilhaestudos/shared/seed-data';
import type { CebraspeAssertionItem, StudyCoachMessage } from '@planilhaestudos/shared/types';

export interface DrillRequestParams {
	planId: string;
	userId: string;
	disciplineSlug: string;
	topicLabel: string;
	count?: number;
}

export interface ChatRequestParams {
	planId: string;
	userId: string;
	message: string;
	disciplineSlug?: string;
	topicLabel?: string;
}

type CoachMessageSqlRow = {
	id: string;
	role: string;
	content: string;
	created_at_ms: number;
	drill_items_json: string | null;
};

interface AssertionSeedTemplate {
	buildStatement: (topic: string, noteSnippet?: string) => string;
	answer: 'C' | 'E';
	buildExplanation: (topic: string, noteSnippet?: string) => string;
	legalBasis: string;
}

const DISCIPLINE_LEGAL_TEMPLATES: Record<string, AssertionSeedTemplate[]> = {
	'direito-penal': [
		{
			buildStatement: (topic) =>
				`No âmbito de ${topic}, segundo a jurisprudência consolidada do STJ, o princípio da insignificância exige concomitantemente mínima ofensividade da conduta, nenhuma periculosidade social da ação, reduzidíssimo grau de reprovabilidade do comportamento e inexpressividade da lesão jurídica provocada, sendo vedada sua aplicação automática em crimes praticados com violência ou grave ameaça à pessoa.`,
			answer: 'C',
			buildExplanation: (topic) =>
				`Item CERTO. Os quatro vetores objetivos consagrados pelo STF e pelo STJ regem a atipicidade material em ${topic}, afastando-se a bagatela nos delitos cometidos com violência ou grave ameaça.`,
			legalBasis: 'CP, arts. 13 a 25; Jurisprudência pacífica do STF e STJ (Súmula 599/STJ e precedentes)'
		},
		{
			buildStatement: (topic) =>
				`Acerca de ${topic}, configura erro de tipo inevitável — que exclui apenas a culpabilidade mantendo íntegro o dolo — a falsa percepção da realidade que recai sobre elementar constitutiva do tipo penal incriminador.`,
			answer: 'E',
			buildExplanation: (topic) =>
				`Item ERRADO. A pegadinha clássica do CEBRASPE confunde erro de tipo com erro de proibição: no erro sobre elementar do tipo (CP, art. 20, caput) referente a ${topic}, exclui-se sempre o DOLO (e, se inevitável, também a culpa, afastando o próprio fato típico).`,
			legalBasis: 'Código Penal, art. 20, caput, e art. 21'
		},
		{
			buildStatement: (topic) =>
				`Em relação a ${topic}, o arrependimento posterior previsto no art. 16 do Código Penal aplica-se aos crimes cometidos sem violência ou grave ameaça à pessoa, desde que reparado o dano ou restituída a coisa, por ato voluntário do agente, até o oferecimento da denúncia, mas não até o seu recebimento.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Nos termos expressos do art. 16 do CP, o marco limite para a causa geral de diminuição de pena (1/3 a 2/3) do arrependimento posterior é o RECEBIMENTO da denúncia ou da queixa, e não o seu mero oferecimento.',
			legalBasis: 'Código Penal, art. 16'
		},
		{
			buildStatement: (topic) =>
				`No estudo aplicado de ${topic} para o cargo de Delegado de Polícia, a desistência voluntária e o arrependimento eficaz constituem espécies de tentativa abandonada que afastam a punição pela tentativa, respondendo o agente tão somente pelos atos já praticados.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Trata-se da ponte de ouro de Von Liszt positivada no art. 15 do Código Penal: opera-se exclusão da tipicidade indireta da tentativa, subsistindo apenas a responsabilidade pelos atos efetivamente consumados.',
			legalBasis: 'Código Penal, art. 15'
		},
		{
			buildStatement: (topic) =>
				`Quanto a ${topic}, admite-se a coautoria e a participação dolosa em crimes culposos quando dois agentes concorrem imprudentemente para o mesmo resultado naturalístico lesivo.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Segundo a doutrina majoritária e o STJ cobrados pelo CEBRASPE, admite-se coautoria em crime culposo, mas NÃO se admite participação em crime culposo (nem participação dolosa em crime culposo).',
			legalBasis: 'Código Penal, art. 29; Jurisprudência do STJ'
		}
	],
	'direito-processual-penal': [
		{
			buildStatement: (topic) =>
				`A respeito de ${topic}, a condução da investigação criminal pelo Delegado de Polícia tem natureza jurídica técnico-jurídica, sendo os atos de indiciamento privativos da autoridade policial, que deverá fundamentá-los mediante análise técnico-jurídica do fato, indicando autoria, materialidade e suas circunstâncias.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Reproduz com fidelidade o art. 2º, § 6º, da Lei nº 12.830/2013: o indiciamento é ato privativo do Delegado de Polícia, vedada requisição judicial ou ministerial para indiciar (posição firme do STF e STJ).',
			legalBasis: 'Lei nº 12.830/2013, art. 2º, § 6º; Jurisprudência do STF e STJ'
		},
		{
			buildStatement: (topic) =>
				`No contexto de ${topic}, verificando a presença de periculum libertatis extremo durante o plantão policial, o Delegado de Polícia poderá converter de ofício a prisão em flagrante em prisão preventiva, comunicando imediatamente o juiz das garantias em até 24 horas.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Nem o Delegado nem o Juiz podem decretar prisão preventiva de ofício (CPP, art. 311, com redação da Lei nº 13.964/2019). Cabe ao Delegado representar pela prisão preventiva ao Poder Judiciário.',
			legalBasis: 'CPP, arts. 310 e 311 (Lei nº 13.964/2019 — Pacote Anticrime)'
		},
		{
			buildStatement: (topic) =>
				`No tocante a ${topic}, é direito do defensor, no interesse do representado, ter acesso amplo aos elementos de prova que, já documentados em procedimento investigatório realizado por órgão com competência de polícia judiciária, digam respeito ao exercício do direito de defesa, ressalvadas as diligências em andamento cuja eficácia dependa de sigilo.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Aplicação direta da Súmula Vinculante nº 14 do STF, distinguindo atos já documentados nos autos do inquérito de diligências investigativas ainda em curso.',
			legalBasis: 'Súmula Vinculante nº 14 do STF; Lei nº 8.906/1994, art. 7º, XIV'
		},
		{
			buildStatement: (topic) =>
				`Sobre ${topic}, a cadeia de custódia inicia-se apenas com a chegada do vestígio ao Instituto de Criminalística para exame pericial oficial, sendo irrelevantes eventuais falhas de isolamento do local de crime pela primeira equipe policial.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Nos termos do art. 158-A, § 1º, do CPP, o início da cadeia de custódia dá-se com a preservação do local de crime ou com procedimentos policiais ou periciais nos quais seja detectada a existência de vestígio.',
			legalBasis: 'CPP, arts. 158-A a 158-F'
		},
		{
			buildStatement: (topic) =>
				`Relativamente a ${topic}, arquivado o inquérito policial por ausência de elementos informativos suficientes, a autoridade policial poderá proceder a novas pesquisas se de outras provas tiver notícia, embora o desarquivamento formal para oferecimento de denúncia exija provas substancialmente novas.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Combinação exata do art. 18 do CPP com a Súmula 524 do STF, distinção recorrente em provas de Delegado do CEBRASPE.',
			legalBasis: 'CPP, art. 18; Súmula 524 do STF'
		}
	],
	'direito-constitucional': [
		{
			buildStatement: (topic) =>
				`No âmbito de ${topic}, a casa é asilo inviolável do indivíduo, sendo pacífico no STF (Tema 280) que a entrada forçada em domicílio sem mandado judicial só é lícita, mesmo em período noturno, quando amparada em fundadas razões, devidamente justificadas a posteriori, que indiquem situação de flagrante delito no interior da residência.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Retrata fielmente a tese de repercussão geral fixada pelo STF no RE 603.616 (Tema 280), vedando o ingresso baseado exclusivamente em denúncia anônima ou mero "tirocínio policial" sem diligências prévias.',
			legalBasis: 'CF/88, art. 5º, XI; STF, RE 603.616 (Tema 280 de Repercussão Geral)'
		},
		{
			buildStatement: (topic) =>
				`Acerca de ${topic}, às polícias civis, dirigidas por delegados de polícia de carreira, incumbem, ressalvada a competência da União, as funções de polícia judiciária, a apuração de infrações penais comuns e militares e o patrulhamento ostensivo subsidiário.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. O art. 144, § 4º, da CF/88 excetua expressamente as infrações penais MILITARES da atribuição das polícias civis, além de atribuir a polícia ostensiva às polícias militares (art. 144, § 5º).',
			legalBasis: 'Constituição Federal, art. 144, §§ 4º e 5º'
		},
		{
			buildStatement: (topic) =>
				`Com relação a ${topic}, o uso de algemas somente é lícito em casos de resistência e de fundado receio de fuga ou de perigo à integridade física própria ou alheia, por parte do preso ou de terceiros, justificada a excepcionalidade por escrito, sob pena de responsabilidade e de nulidade da prisão ou do ato processual a que se refere.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Transcrição literal da Súmula Vinculante nº 11 do STF, cobrada reiteradamente para carreiras policiais.',
			legalBasis: 'Súmula Vinculante nº 11 do STF'
		},
		{
			buildStatement: (topic) =>
				`Tratando-se de ${topic}, o Governador de Estado possui legitimidade universal para propor ação direta de inconstitucionalidade perante o STF, dispensando-se a demonstração de pertinência temática com os interesses de sua unidade federativa.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Governador de Estado/DF, Mesa de Assembleia Legislativa, Confederação Sindical e Entidade de Classe de âmbito nacional são legitimados ESPECIAIS, exigindo-se demonstração de pertinência temática.',
			legalBasis: 'CF/88, art. 103, V; Jurisprudência pacífica do STF'
		},
		{
			buildStatement: (topic) =>
				`No estudo de ${topic}, tratados e convenções internacionais sobre direitos humanos aprovados em cada Casa do Congresso Nacional, em dois turnos, por três quintos dos votos dos respectivos membros, equivalem às emendas constitucionais.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Regra expressa do art. 5º, § 3º, da CF/88, introduzido pela EC nº 45/2004; os demais tratados de direitos humanos não submetidos a esse rito possuem status supralegal (RE 466.343/STF).',
			legalBasis: 'CF/88, art. 5º, § 3º; STF, RE 466.343'
		}
	],
	'direito-administrativo': [
		{
			buildStatement: (topic) =>
				`A propósito de ${topic}, o poder de polícia administrativa caracteriza-se pelos atributos da discricionariedade, autoexecutoriedade e coercibilidade, sendo que, segundo o STJ, apenas as fases de legislação e de sanção são absolutamente indelegáveis a pessoas jurídicas de direito privado, admitindo-se a delegação das fases de consentimento e fiscalização a estatais prestadoras de serviço público em regime não concorrencial.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. No REsp 817.534 e no RE 633.782 (Tema 532/STF), consolidou-se a possibilidade de delegação do consentimento e da fiscalização (e até aplicação de multas de trânsito, conforme STF) a entidades administrativas de direito privado integrantes da Administração Indireta em regime não concorrencial.',
			legalBasis: 'CTN, art. 78; STF, RE 633.782 (Tema 532); STJ, Ciclo de Polícia'
		},
		{
			buildStatement: (topic) =>
				`No que tange a ${topic}, o poder hierárquico autoriza a avocação temporária e excepcional de competência atribuída a órgão hierarquicamente inferior, inclusive quando se tratar de competência exclusiva definida em lei.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Nos termos dos arts. 13, III, e 15 da Lei nº 9.784/1999, matérias de competência EXCLUSIVA não comportam delegação nem avocação hierárquica.',
			legalBasis: 'Lei nº 9.784/1999, arts. 13, III, e 15'
		},
		{
			buildStatement: (topic) =>
				`Em matéria de ${topic}, a responsabilidade civil do Estado por omissão específica — como na morte de detento sob custódia estatal — submete-se, segundo o STF, à teoria do risco administrativo (responsabilidade objetiva), cabendo ao ente público demonstrar eventual causa excludente do nexo causal quando era faticamente impossível evitar o evento.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Entendimento firmado pelo STF no RE 841.526 (Tema 592), aplicando o art. 37, § 6º, da CF/88 diante do dever específico de proteção e vigilância estatal.',
			legalBasis: 'CF/88, art. 37, § 6º; STF, RE 841.526 (Tema 592)'
		},
		{
			buildStatement: (topic) =>
				`Acerca de ${topic}, na nova redação da Lei de Improbidade Administrativa (Lei nº 8.429/1992, alterada pela Lei nº 14.230/2021), os atos que atentam contra os princípios da Administração Pública admitem punição tanto a título de dolo genérico quanto de culpa grave.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Com a Lei nº 14.230/2021, extinguiu-se totalmente a modalidade culposa de improbidade administrativa e passou-se a exigir DOLO ESPECÍFICO (vontade livre e consciente de alcançar o resultado ilícito tipificado nos incisos taxativos do art. 11).',
			legalBasis: 'Lei nº 8.429/1992 (redação da Lei nº 14.230/2021), art. 1º, §§ 1º e 2º, e art. 11'
		},
		{
			buildStatement: (topic) =>
				`A respeito de ${topic}, a anulação do ato administrativo ilegal pela própria Administração Pública fundamenta-se no princípio da autotutela e opera efeitos ex tunc, respeitado o prazo decadencial quinquenal quanto aos atos favoráveis aos destinatários de boa-fé.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Harmoniza a Súmula 473 do STF com o art. 54 da Lei nº 9.784/1999 (decadência de 5 anos salvo comprovada má-fé).',
			legalBasis: 'Súmula 473/STF; Lei nº 9.784/1999, arts. 53 e 54'
		}
	],
	'legislacao-extravagante': [
		{
			buildStatement: (topic) =>
				`Sobre ${topic}, na Lei de Drogas (Lei nº 11.343/2006), para a lavratura do auto de prisão em flagrante pelo crime de tráfico ilícito de entorpecentes, é suficiente o laudo de constatação provisório firmado por um único perito oficial ou, na falta deste, por pessoa idônea, sendo o laudo toxicológico definitivo exigido para a prolação de sentença condenatória.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Regra expressa do art. 50, § 1º, da Lei nº 11.343/2006 combinada com a jurisprudência consolidada do STJ.',
			legalBasis: 'Lei nº 11.343/2006, art. 50, § 1º; Jurisprudência do STJ'
		},
		{
			buildStatement: (topic) =>
				`No contexto de ${topic}, no âmbito da Lei Maria da Penha (Lei nº 11.340/2006), verificada a existência de risco atual ou iminente à vida ou à integridade física da mulher em situação de violência doméstica, o Delegado de Polícia poderá afastar imediatamente o agressor do lar mesmo quando o município for sede de comarca.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Atenção máxima ao art. 12-C, II, da Lei nº 11.340/2006: o Delegado de Polícia só pode decretar diretamente o afastamento do lar quando o município NÃO for sede de comarca (comunicando o juiz em 24h).',
			legalBasis: 'Lei nº 11.340/2006, art. 12-C, II (incluído pela Lei nº 13.827/2019)'
		},
		{
			buildStatement: (topic) =>
				`Quanto a ${topic}, segundo a Lei das Organizações Criminosas (Lei nº 12.850/2013), o Delegado de Polícia pode firmar acordo de colaboração premiada nos autos do inquérito policial, com a manifestação do Ministério Público, submetendo-o à homologação judicial.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. No julgamento da ADI 5.508, o STF declarou constitucional a legitimidade do Delegado de Polícia para celebrar acordo de colaboração premiada na fase de investigação policial (art. 4º, §§ 2º e 6º, da Lei nº 12.850/2013).',
			legalBasis: 'Lei nº 12.850/2013, art. 4º, §§ 2º e 6º; STF, ADI 5.508'
		},
		{
			buildStatement: (topic) =>
				`Em relação a ${topic}, a interceptação de comunicações telefônicas regida pela Lei nº 9.296/1996 pode ser determinada pelo juiz pelo prazo de 15 dias, admitindo-se uma única renovação por igual período, sob pena de ilicitude das prorrogações subsequentes.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Tanto o STF (Tema 661) quanto o STJ admitem sucessivas renovações da interceptação telefônica, sem limite numérico prévio, desde que comprovada a indispensabilidade da prova mediante decisão devidamente motivada.',
			legalBasis: 'Lei nº 9.296/1996, art. 5º; STF, RE 625.263 (Tema 661)'
		},
		{
			buildStatement: (topic) =>
				`Acerca de ${topic}, configura crime de abuso de autoridade (Lei nº 13.869/2019) constranger o preso ou o detento, mediante violência, grave ameaça ou redução de sua capacidade de resistência, a produzir prova contra si mesmo ou contra terceiro, exigindo-se finalidade específica de prejudicar outrem ou beneficiar a si mesmo ou a terceiro, ou mero capricho ou satisfação pessoal.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Combina o tipo penal do art. 13, III, com o elemento subjetivo especial exigido para todos os delitos da Lei nº 13.869/2019 (art. 1º, § 1º), excluindo a hermenêutica de crime de exegese.',
			legalBasis: 'Lei nº 13.869/2019, art. 1º, §§ 1º e 2º, e art. 13, III'
		}
	],
	criminologia: [
		{
			buildStatement: (topic) =>
				`No estudo de ${topic}, a Criminologia configura ciência empírica e interdisciplinar que adota método indutivo de observação da realidade, ocupando-se de quatro objetos nucleares: o delito, o delinquente, a vítima e o controle social do comportamento desviante.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Conceito clássico de Antonio García-Pablos de Molina amplamente adotado pela banca CEBRASPE: ciência do "ser" (empírica, indutiva e interdisciplinar), distinta do Direito Penal (ciência normativa do "dever-ser").',
			legalBasis: 'Doutrina Clássica de Criminologia (García-Pablos de Molina / Shecaira)'
		},
		{
			buildStatement: (topic) =>
				`Acerca de ${topic}, a Escola Clássica, tendo Cesare Lombroso como principal expoente, fundamentava a responsabilidade penal no determinismo biológico do criminoso nato e na defesa social por medidas de segurança indeterminadas.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Cesare Lombroso e o determinismo biológico pertencem à Escola POSITIVA italiana (junto a Ferri e Garofalo). A Escola Clássica (Beccaria, Carrara) funda-se no livre-arbítrio e na pena retributiva proporcional.',
			legalBasis: 'Escolas Criminológicas: Escola Clássica (Beccaria/Carrara) vs. Escola Positiva (Lombroso)'
		},
		{
			buildStatement: (topic) =>
				`Em matéria de ${topic}, denomina-se vitimização secundária (ou sobrevitimização) o sofrimento adicional imposto à vítima pelas instâncias formais de controle social — como delegacias, perícias, Ministério Público e Poder Judiciário — ao longo da persecução penal.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Classificação tripartida clássica cobrada pelo CEBRASPE: primária (dano direto do crime), secundária (atuação revitimizante dos órgãos estatais formais) e terciária (estigmatização ou abandono pelo meio social/comunitário).',
			legalBasis: 'Vitimologia Contemporânea; Lei nº 14.245/2021 (Lei Mariana Ferrer)'
		},
		{
			buildStatement: (topic) =>
				`Sobre ${topic}, a teoria da associação diferencial de Edwin Sutherland sustenta que o comportamento criminoso é fruto exclusivo de patologias psíquicas hereditárias concentradas nas camadas economicamente vulneráveis, sendo inaplicável aos crimes de colarinho branco.`,
			answer: 'E',
			buildExplanation: () =>
				'Item ERRADO. Pelo contrário! Edwin Sutherland cunhou justamente a expressão "White Collar Crime" (crimes do colarinho branco) e demonstrou que o crime é APRENDIDO mediante interação e comunicação em grupos íntimos.',
			legalBasis: 'Sociologia Criminal do Consenso — Teoria da Associação Diferencial (Edwin Sutherland)'
		},
		{
			buildStatement: (topic) =>
				`Relativamente a ${topic}, a teoria do etiquetamento social (labeling approach), vinculada ao paradigma da reação social ou do conflito, desloca o foco etiológico do criminoso para os processos seletivos de criminalização primária e secundária operados pelas agências de controle.`,
			answer: 'C',
			buildExplanation: () =>
				'Item CERTO. Howard Becker e Erving Goffman demonstram como o desvio secundário decorre da estigmatização seletiva promovida pelo sistema penal.',
			legalBasis: 'Teoria do Labeling Approach (Howard Becker / Erving Goffman / Alessandro Baratta)'
		}
	]
};

const GENERIC_PCPE_TEMPLATES: AssertionSeedTemplate[] = [
	{
		buildStatement: (topic, noteSnippet) =>
			noteSnippet
				? `Considerando a sistemática normativa aplicável a ${topic} e o ponto anotado em revisão ("${noteSnippet}"), a atuação do Delegado de Polícia de Pernambuco submete-se estritamente à legalidade constitucional, à motivação técnico-jurídica dos atos investigativos e à observância dos direitos fundamentais do investigado e da vítima.`
				: `No âmbito de ${topic}, a atuação da Polícia Civil do Estado de Pernambuco rege-se pelos princípios da legalidade, impessoalidade, moralidade, publicidade, eficiência e motivação técnico-jurídica na condução da investigação criminal.`,
		answer: 'C',
		buildExplanation: (topic) =>
			`Item CERTO. A assertiva harmoniza a disciplina constitucional e infraconstitucional aplicável a ${topic} com o estatuto funcional da investigação presidida pelo Delegado de Polícia (CF/88, arts. 37 e 144, § 4º; Lei nº 12.830/2013).`,
		legalBasis: 'CF/88, arts. 37 e 144, § 4º; Lei nº 12.830/2013, art. 2º'
	},
	{
		buildStatement: (topic) =>
			`A respeito de ${topic}, prevalece na jurisprudência dos Tribunais Superiores que normas restritivas de direitos fundamentais admitem interpretação extensiva e aplicação analógica in malam partem sempre que invocada a supremacia do interesse público secundário do Estado.`,
		answer: 'E',
		buildExplanation: (topic) =>
			`Item ERRADO. Duplo erro clássico do estilo CEBRASPE aplicado a ${topic}: (1) é vedada analogia in malam partem ou interpretação ampliativa restritiva de garantias fundamentais; e (2) o interesse público que goza de supremacia é o PRIMÁRIO (coletividade), jamais o secundário (patrimonial do ente estatal).`,
		legalBasis: 'CF/88, art. 5º, XXXIX e LIV; Teoria Geral do Direito Público (STF/STJ)'
	},
	{
		buildStatement: (topic) =>
			`No estudo de ${topic}, as normas definidoras dos direitos e garantias fundamentais têm aplicação imediata, vinculando tanto o legislador quanto a autoridade policial na condução dos procedimentos administrativos e investigativos.`,
		answer: 'C',
		buildExplanation: () =>
			'Item CERTO. Decorrência direta da eficácia vertical imediata dos direitos fundamentais insculpida no art. 5º, § 1º, da Constituição Federal.',
		legalBasis: 'Constituição Federal de 1988, art. 5º, § 1º'
	},
	{
		buildStatement: (topic) =>
			`Em relação a ${topic}, eventual conflito aparente entre regra legal específica e princípio setorial resolve-se obrigatoriamente pela declaração administrativa de inconstitucionalidade com efeitos erga omnes proferida diretamente pelo Delegado de Polícia nos autos do procedimento.`,
		answer: 'E',
		buildExplanation: () =>
			'Item ERRADO. Autoridades administrativas não detêm competência jurisdicional para declarar inconstitucionalidade com efeitos erga omnes (reserva do controle concentrado ao Poder Judiciário — STF e TJs).',
		legalBasis: 'CF/88, arts. 97, 102, I, "a", e 125, § 2º'
	},
	{
		buildStatement: (topic) =>
			`Quanto a ${topic}, a prova obtida por meios ilícitos é inadmissível no processo, assim como as provas ilícitas por derivação (teoria dos frutos da árvore envenenada), salvo quando não evidenciado o nexo de causalidade entre umas e outras, ou quando as derivadas puderem ser obtidas por uma fonte independente das primeiras.`,
		answer: 'C',
		buildExplanation: () =>
			'Item CERTO. Exata dicção do art. 5º, LVI, da CF/88 combinado com o art. 157, §§ 1º e 2º, do CPP.',
		legalBasis: 'CF/88, art. 5º, LVI; CPP, art. 157, §§ 1º e 2º'
	}
];

function extractNoteSnippets(
	notes: Array<{
		topicText: string;
		leiSecaArticles: string;
		jurisprudencia: string;
		summaryNotes: string;
		doubtsAttention: string;
	}>
): string[] {
	const snippets: string[] = [];
	for (const n of notes) {
		for (const field of [n.leiSecaArticles, n.jurisprudencia, n.summaryNotes, n.doubtsAttention]) {
			const cleaned = field.trim().replace(/\s+/g, ' ');
			if (cleaned.length >= 12) {
				snippets.push(cleaned.slice(0, 140));
			}
		}
	}
	return snippets;
}

export function buildDeterministicCebraspeDrill(params: {
	disciplineSlug: string;
	disciplineName: string;
	topicLabel: string;
	count: number;
	notes: Array<{
		topicText: string;
		leiSecaArticles: string;
		jurisprudencia: string;
		summaryNotes: string;
		doubtsAttention: string;
	}>;
}): CebraspeAssertionItem[] {
	const count = Math.max(1, Math.min(15, params.count || 5));
	const topic = params.topicLabel.trim() || params.disciplineName;
	const snippets = extractNoteSnippets(params.notes);

	const specificPool = DISCIPLINE_LEGAL_TEMPLATES[params.disciplineSlug] ?? [];
	const combinedPool = [...specificPool, ...GENERIC_PCPE_TEMPLATES];

	const items: CebraspeAssertionItem[] = [];

	// Se houver anotação explícita de Lei Seca ou Jurisprudência no caderno, personaliza o primeiro item
	const firstJuris = params.notes.find((n) => n.jurisprudencia.trim().length > 10)?.jurisprudencia.trim();
	const firstLei = params.notes.find((n) => n.leiSecaArticles.trim().length > 5)?.leiSecaArticles.trim();

	for (let i = 0; i < count; i++) {
		if (i === 0 && (firstJuris || firstLei)) {
			const refBasis = [firstLei, firstJuris ? 'Jurisprudência STF/STJ anotada no Caderno' : null]
				.filter(Boolean)
				.join(' | ');
			const excerpt = (firstJuris ?? firstLei ?? '').replace(/\s+/g, ' ').slice(0, 180);
			items.push({
				id: ulid(),
				number: 1,
				statement: `Em atenção ao tema "${topic}" (${params.disciplineName}) e à referência consolidada no caderno de revisão (${excerpt}), aplica-se na persecução penal presidida pelo Delegado de Polícia a interpretação sistemática alinhada aos precedentes vinculantes dos Tribunais Superiores.`,
				answer: 'C',
				explanation: `Item CERTO. A assertiva sintetiza diretamente o registro do seu caderno em ${params.disciplineName} sobre "${topic}" (${excerpt}), reafirmando sua aplicação técnico-jurídica na prova CEBRASPE.`,
				legalBasis: refBasis || `${params.disciplineName} — Caderno de Revisão PCPE`
			});
			continue;
		}

		const tpl = combinedPool[i % combinedPool.length];
		const snippet = snippets[i % Math.max(1, snippets.length)];
		items.push({
			id: ulid(),
			number: i + 1,
			statement: tpl.buildStatement(topic, snippet),
			answer: tpl.answer,
			explanation: tpl.buildExplanation(topic, snippet),
			legalBasis: firstLei && i === 1 ? `${tpl.legalBasis}; ${firstLei}` : tpl.legalBasis
		});
	}

	return items;
}

function tryParseAiDrillItems(rawText: string, expectedCount: number): CebraspeAssertionItem[] | null {
	const start = rawText.indexOf('[');
	const end = rawText.lastIndexOf(']');
	if (start === -1 || end === -1 || end <= start) return null;

	try {
		const parsed = JSON.parse(rawText.slice(start, end + 1)) as Array<Record<string, unknown>>;
		if (!Array.isArray(parsed) || parsed.length === 0) return null;

		const valid: CebraspeAssertionItem[] = [];
		for (const item of parsed) {
			const statement = typeof item.statement === 'string' ? item.statement.trim() : '';
			const answerRaw = typeof item.answer === 'string' ? item.answer.trim().toUpperCase() : '';
			const answer: 'C' | 'E' | null =
				answerRaw === 'C' || answerRaw === 'CERTO'
					? 'C'
					: answerRaw === 'E' || answerRaw === 'ERRADO'
						? 'E'
						: null;
			const explanation = typeof item.explanation === 'string' ? item.explanation.trim() : '';
			const legalBasis =
				typeof item.legalBasis === 'string' && item.legalBasis.trim().length > 0
					? item.legalBasis.trim()
					: 'Legislação e Jurisprudência STF/STJ aplicáveis';

			if (statement.length >= 20 && answer && explanation.length >= 10) {
				valid.push({
					id: ulid(),
					number: valid.length + 1,
					statement,
					answer,
					explanation,
					legalBasis
				});
			}
			if (valid.length >= expectedCount) break;
		}

		return valid.length === expectedCount ? valid : null;
	} catch {
		return null;
	}
}

export async function runCebraspeDrillGeneration(
	env: Env,
	params: DrillRequestParams
): Promise<{ items: CebraspeAssertionItem[]; source: 'workers_ai' | 'deterministic_fallback' }> {
	const count = Math.max(1, Math.min(15, Number(params.count ?? 5)));
	await ensureD1Schema(env.DB);
	const db = drizzle(env.DB, { schema });

	const discRows = await db
		.select()
		.from(schema.planDisciplines)
		.where(
			and(
				eq(schema.planDisciplines.planId, params.planId),
				eq(schema.planDisciplines.slug, params.disciplineSlug)
			)
		)
		.limit(1);

	const seedDisc = pcpeSeedData.disciplines.find((d) => d.slug === params.disciplineSlug);
	const disciplineName = discRows[0]?.name ?? seedDisc?.name ?? params.disciplineSlug;
	const disciplineId = discRows[0]?.id ?? null;

	const d1Notes = disciplineId
		? await db
				.select()
				.from(schema.notebookEntries)
				.where(
					and(
						eq(schema.notebookEntries.planId, params.planId),
						eq(schema.notebookEntries.disciplineId, disciplineId)
					)
				)
				.orderBy(desc(schema.notebookEntries.updatedAt))
				.limit(6)
		: [];

	const topicLower = params.topicLabel.toLowerCase();
	const prioritizedNotes = [...d1Notes].sort((a, b) => {
		const aHit = a.topicText.toLowerCase().includes(topicLower) ? 1 : 0;
		const bHit = b.topicText.toLowerCase().includes(topicLower) ? 1 : 0;
		return bHit - aHit;
	});

	// Consulta semântica opcional em Vectorize + Workers AI (tolerante a dev offline)
	if (env.APP_ENV !== 'test' && env.APP_ENV !== 'development') {
		try {
			const embedRes = (await env.AI.run('@cf/baai/bge-m3' as never, {
				text: [`${disciplineName}: ${params.topicLabel}`]
			} as never)) as { data?: number[][] };
			const vec = embedRes?.data?.[0];
			if (vec && vec.length > 0) {
				const matches = await env.NOTES_VECTORIZE.query(vec, {
					topK: 3,
					returnMetadata: 'all'
				});
				for (const match of matches.matches ?? []) {
					if (!prioritizedNotes.some((n) => n.id === match.id)) {
						const extra = await db
							.select()
							.from(schema.notebookEntries)
							.where(eq(schema.notebookEntries.id, match.id))
							.limit(1);
						if (extra[0] && extra[0].planId === params.planId) {
							prioritizedNotes.push(extra[0]);
						}
					}
				}
			}
		} catch {
			// Modo offline / local sem Vectorize conectado
		}
	}

	const notesContext = prioritizedNotes
		.slice(0, 4)
		.map(
			(n) =>
				`- Tópico: ${n.topicText}\n  Lei Seca: ${n.leiSecaArticles || '—'}\n  Jurisprudência: ${n.jurisprudencia || '—'}\n  Resumo: ${n.summaryNotes || '—'}`
		)
		.join('\n');

	// Tenta geração via Workers AI Llama 3.3 70B (com fallback determinístico imediato se offline)
	if (env.APP_ENV !== 'test') {
		try {
			const aiResponse = (await env.AI.run(
				'@cf/meta/llama-3.3-70b-instruct-fp8-fast' as never,
				{
					messages: [
						{
							role: 'system',
							content:
								'Você é examinador titular da banca CEBRASPE para o concurso de Delegado de Polícia Civil de Pernambuco (PCPE). Gere exatamente um array JSON válido de assertivas inéditas Certo/Errado (chaves: statement, answer ["C" ou "E"], explanation, legalBasis) em português jurídico rigoroso, sem markdown fora do JSON.'
						},
						{
							role: 'user',
							content: `Disciplina: ${disciplineName}\nTópico: ${params.topicLabel}\nQuantidade exata: ${count} itens.\nNotas do caderno do aluno:\n${notesContext || 'Sem notas prévias.'}`
						}
					],
					max_tokens: 1800,
					temperature: 0.3
				} as never
			)) as { response?: string };

			const rawText = typeof aiResponse?.response === 'string' ? aiResponse.response : '';
			const parsedItems = tryParseAiDrillItems(rawText, count);
			if (parsedItems) {
				return { items: parsedItems, source: 'workers_ai' };
			}
		} catch {
			// Cai graciosamente no gerador determinístico jurídico
		}
	}

	const fallbackItems = buildDeterministicCebraspeDrill({
		disciplineSlug: params.disciplineSlug,
		disciplineName,
		topicLabel: params.topicLabel,
		count,
		notes: prioritizedNotes
	});

	return {
		items: fallbackItems,
		source: 'deterministic_fallback'
	};
}

export class StudyCoachAgent extends DurableObject<Env> {
	private sqlInitialized = false;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.ensureSqlTable();
	}

	private ensureSqlTable(): void {
		if (this.sqlInitialized) return;
		this.ctx.storage.sql.exec(`
			CREATE TABLE IF NOT EXISTS coach_messages (
				id TEXT PRIMARY KEY,
				role TEXT NOT NULL,
				content TEXT NOT NULL,
				created_at_ms INTEGER NOT NULL,
				drill_items_json TEXT
			);
		`);
		this.sqlInitialized = true;
	}

	getHistory(): StudyCoachMessage[] {
		this.ensureSqlTable();
		const rows = this.ctx.storage.sql
			.exec<CoachMessageSqlRow>(
				'SELECT id, role, content, created_at_ms, drill_items_json FROM coach_messages ORDER BY created_at_ms ASC'
			)
			.toArray();

		return rows.map((row) => {
			let drillItems: CebraspeAssertionItem[] | undefined;
			if (row.drill_items_json) {
				try {
					drillItems = JSON.parse(row.drill_items_json) as CebraspeAssertionItem[];
				} catch {
					drillItems = undefined;
				}
			}
			return {
				id: row.id,
				role: row.role === 'user' ? 'user' : 'assistant',
				content: row.content,
				createdAtMs: Number(row.created_at_ms),
				...(drillItems ? { drillItems } : {})
			};
		});
	}

	clearHistory(): void {
		this.ensureSqlTable();
		this.ctx.storage.sql.exec('DELETE FROM coach_messages');
	}

	private saveMessage(msg: StudyCoachMessage): void {
		this.ensureSqlTable();
		this.ctx.storage.sql.exec(
			`INSERT INTO coach_messages (id, role, content, created_at_ms, drill_items_json)
			 VALUES (?, ?, ?, ?, ?)`,
			msg.id,
			msg.role,
			msg.content,
			msg.createdAtMs,
			msg.drillItems ? JSON.stringify(msg.drillItems) : null
		);
	}

	private broadcastWs(payload: unknown): void {
		const raw = JSON.stringify(payload);
		for (const ws of this.ctx.getWebSockets()) {
			try {
				ws.send(raw);
			} catch {
				// Socket desconectado
			}
		}
	}

	private async handleChat(
		params: ChatRequestParams
	): Promise<{ reply: StudyCoachMessage; messages: StudyCoachMessage[] }> {
		const nowMs = Date.now();
		const userMsg: StudyCoachMessage = {
			id: ulid(),
			role: 'user',
			content: params.message.trim(),
			createdAtMs: nowMs
		};
		this.saveMessage(userMsg);

		await ensureD1Schema(this.env.DB);
		const db = drizzle(this.env.DB, { schema });

		const [disciplines, blocks, revisions, notes] = await Promise.all([
			db
				.select()
				.from(schema.planDisciplines)
				.where(eq(schema.planDisciplines.planId, params.planId)),
			db
				.select()
				.from(schema.studyBlocks)
				.where(eq(schema.studyBlocks.planId, params.planId)),
			db
				.select()
				.from(schema.revisionItems)
				.where(
					and(
						eq(schema.revisionItems.planId, params.planId),
						eq(schema.revisionItems.status, 'pending')
					)
				)
				.limit(8),
			db
				.select()
				.from(schema.notebookEntries)
				.where(eq(schema.notebookEntries.planId, params.planId))
				.orderBy(desc(schema.notebookEntries.updatedAt))
				.limit(6)
		]);

		const discNameById = new Map(disciplines.map((d) => [d.id, d.name]));

		let countedMinutes = 0;
		let totalQuestions = 0;
		let totalCorrect = 0;
		const weakBlocks: string[] = [];

		for (const b of blocks) {
			countedMinutes += computeCountedStudiedMinutes(b).countedMinutes;
			totalQuestions += b.questionsResolved ?? 0;
			totalCorrect += b.questionsCorrect ?? 0;
			const acc = computeBlockAccuracy(b.questionsResolved, b.questionsCorrect);
			if (acc !== null && acc < 0.75) {
				const dName = b.disciplineId ? (discNameById.get(b.disciplineId) ?? 'Disciplina') : 'Bloco';
				weakBlocks.push(
					`${dName} — ${b.topicFreeText ?? b.title} (${(acc * 100).toFixed(1)}%)`
				);
			}
		}

		const studiedHours = (countedMinutes / 60).toFixed(2);
		const overallAccPct =
			totalQuestions > 0 ? `${((totalCorrect / totalQuestions) * 100).toFixed(1)}%` : 'sem questões registradas';

		const pendingRevisionLines = revisions.map((r) => {
			const dName = discNameById.get(r.disciplineId) ?? 'Disciplina';
			const pct = r.triggerAccuracy != null ? ` (${(r.triggerAccuracy * 100).toFixed(1)}%)` : '';
			return `${dName}: ${r.topicLabel}${pct}`;
		});

		const diagnosticSummary = [
			`Horas líquidas acumuladas: ${studiedHours}h`,
			`Questões resolvidas: ${totalQuestions} (${totalCorrect} acertos — ${overallAccPct})`,
			`Tópicos em alerta (< 75%) / revisões pendentes: ${
				pendingRevisionLines.length > 0
					? pendingRevisionLines.join('; ')
					: weakBlocks.length > 0
						? weakBlocks.slice(0, 4).join('; ')
						: 'nenhum tópico abaixo de 75% no momento'
			}`,
			`Últimas notas no caderno: ${
				notes.length > 0
					? notes.map((n) => n.topicText).slice(0, 3).join('; ')
					: 'nenhuma nota cadastrada ainda'
			}`
		].join('\n');

		let replyText = '';
		if (this.env.APP_ENV !== 'test') {
			try {
				const recentHistory = this.getHistory().slice(-6);
				const aiRes = (await this.env.AI.run(
					'@cf/meta/llama-3.3-70b-instruct-fp8-fast' as never,
					{
						messages: [
							{
								role: 'system',
								content: `Você é o Mentor Estratégico CEBRASPE para Delegado PCPE (Plano 84 Dias, regime Pomodoro 45/15, meta de corte >= 75% por tópico e >= 80% no Núcleo Duro). Responda em português objetivo, tático e fundamentado nos dados reais do aluno:\n${diagnosticSummary}`
							},
							...recentHistory.map((m) => ({
								role: m.role,
								content: m.content
							}))
						],
						max_tokens: 900,
						temperature: 0.35
					} as never
				)) as { response?: string };

				if (typeof aiRes?.response === 'string' && aiRes.response.trim().length > 15) {
					replyText = aiRes.response.trim();
				}
			} catch {
				// Usa diagnóstico determinístico baseado nos dados reais do D1
			}
		}

		if (!replyText) {
			const priorityAlert =
				pendingRevisionLines[0] ??
				weakBlocks[0] ??
				(params.topicLabel
					? `${params.disciplineSlug ?? 'Foco atual'}: ${params.topicLabel}`
					: 'Núcleo Duro (Direito Penal, Processual Penal, Constitucional, Administrativo e Leg. Extravagante — 64% da prova)');

			replyText = [
				`Diagnóstico Operação Delegado PCPE (Banca CEBRASPE):`,
				`• Progresso líquido contabilizado: ${studiedHours}h estudadas | ${totalQuestions} questões (${overallAccPct}).`,
				`• Prioridade de Revisão (< 75% de acerto): ${priorityAlert}.`,
				`• Diretriz Tática 45/15: dedique o próximo bloco de 45 min à leitura dirigida de Lei Seca + súmulas STF/STJ do ponto crítico acima e execute uma bateria de 15 assertivas Certo/Errado evitando marcações sem convicção técnica (fator punitivo CEBRASPE: 1 errada anula 1 certa).`,
				notes[0]
					? `• Conexão com seu Caderno: revise também a anotação recente em "${notes[0].topicText}".`
					: `• Caderno Estratégico: registre no caderno os artigos e julgados que errar hoje para alimentar suas próximas baterias.`
			].join('\n');
		}

		const assistantMsg: StudyCoachMessage = {
			id: ulid(),
			role: 'assistant',
			content: replyText,
			createdAtMs: Date.now() + 1
		};
		this.saveMessage(assistantMsg);

		const messages = this.getHistory();
		this.broadcastWs({ type: 'CHAT_REPLY', reply: assistantMsg, messages });
		return { reply: assistantMsg, messages };
	}

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
			const pair = new WebSocketPair();
			const client = pair[0];
			const server = pair[1];
			this.ctx.acceptWebSocket(server);
			try {
				server.send(JSON.stringify({ type: 'HISTORY_SYNC', messages: this.getHistory() }));
			} catch {
				// Ignora falha inicial
			}
			return new Response(null, { status: 101, webSocket: client });
		}

		if (request.method === 'GET' && url.pathname === '/history') {
			return Response.json({ messages: this.getHistory() });
		}

		if (request.method === 'DELETE' && url.pathname === '/history') {
			this.clearHistory();
			return Response.json({ ok: true, messages: [] });
		}

		if (request.method === 'POST' && url.pathname === '/drill') {
			try {
				const body = (await request.json()) as DrillRequestParams;
				if (!body.planId || !body.disciplineSlug) {
					return Response.json(
						{ error: 'planId e disciplineSlug são obrigatórios' },
						{ status: 400 }
					);
				}
				const result = await runCebraspeDrillGeneration(this.env, {
					planId: body.planId,
					userId: body.userId ?? '',
					disciplineSlug: body.disciplineSlug,
					topicLabel: body.topicLabel ?? 'Tópicos Essenciais para Delegado PCPE',
					count: body.count ?? 5
				});
				return Response.json(result);
			} catch (err) {
				const message = err instanceof Error ? err.message : 'Falha ao gerar simulado CEBRASPE';
				return Response.json({ error: message }, { status: 400 });
			}
		}

		if (request.method === 'POST' && url.pathname === '/chat') {
			try {
				const body = (await request.json()) as ChatRequestParams;
				if (!body.planId || !body.message?.trim()) {
					return Response.json(
						{ error: 'planId e message são obrigatórios' },
						{ status: 400 }
					);
				}
				const result = await this.handleChat(body);
				return Response.json(result);
			} catch (err) {
				const message = err instanceof Error ? err.message : 'Falha ao processar mensagem do mentor';
				return Response.json({ error: message }, { status: 400 });
			}
		}

		return Response.json({ status: 'ok', object: 'StudyCoachAgent' });
	}

	override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		try {
			const text =
				typeof message === 'string' ? message : new TextDecoder().decode(new Uint8Array(message));
			const payload = JSON.parse(text) as { type?: string } & Partial<ChatRequestParams>;
			if (payload.type === 'CHAT' && payload.planId && payload.message) {
				await this.handleChat({
					planId: payload.planId,
					userId: payload.userId ?? '',
					message: payload.message,
					disciplineSlug: payload.disciplineSlug,
					topicLabel: payload.topicLabel
				});
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Mensagem inválida';
			try {
				ws.send(JSON.stringify({ type: 'ERROR', message: msg }));
			} catch {
				// Ignora falha de envio
			}
		}
	}

	override async webSocketClose(
		ws: WebSocket,
		code: number,
		reason: string,
		_wasClean: boolean
	): Promise<void> {
		try {
			ws.close(code, reason);
		} catch {
			// Socket encerrado
		}
	}

	override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
		try {
			ws.close(1011, 'Erro no WebSocket StudyCoachAgent');
		} catch {
			// Socket encerrado
		}
	}
}
