<script setup lang="ts">
import { computed } from 'vue';
import { DIE_LADDER, ensureView, getView, type Character, type TraitSet } from './model.ts';
import { characterCurioFunctions } from './functions.ts';
import { SELF_HOSTED_FONTS, isSelfHostedFont } from './self-hosted-fonts.ts';

type StyleRole = 'sheet-name' | 'set-header' | 'trait-name' | 'description';

const props = withDefaults(
	defineProps<{
		character: Character;
		traitSet?: TraitSet | null;
		role: StyleRole;
		subjectLabel?: string;
		showParts?: boolean;
		partsOpen?: boolean;
		showMore?: boolean;
		showDelete?: boolean;
		showDone?: boolean;
	}>(),
	{
		traitSet: null,
		subjectLabel: '',
		showParts: false,
		partsOpen: false,
		showMore: true,
		showDelete: false,
		showDone: true,
	},
);

const emit = defineEmits<{
	(e: 'change'): void;
	(e: 'close'): void;
	(e: 'openMore'): void;
	(e: 'openFonts'): void;
	(e: 'openColors'): void;
	(e: 'toggleParts'): void;
	(e: 'delete'): void;
	(e: 'insertMarkdown', token: 'bold' | 'italic' | 'link'): void;
}>();

const QUICK_FONTS: ReadonlyArray<string> = [
	...SELF_HOSTED_FONTS,
	'Cinzel',
	'Cormorant Garamond',
	'Crimson Pro',
	'Exo 2',
	'Fira Sans',
	'Fraunces',
	'Inter',
	'Lato',
	'Lora',
	'Merriweather',
	'Montserrat',
	'Oswald',
	'Playfair Display',
	'Raleway',
	'Roboto',
	'Roboto Slab',
	'Source Sans 3',
	'Space Grotesk',
	'Spectral',
];

const SET_LAYOUT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
	{ value: 'default', label: 'Default' },
	{ value: 'two-columns-compact', label: '2-Col Compact' },
	{ value: 'two-columns-detailed', label: '2-Col Detailed' },
	{ value: 'list', label: 'List' },
	{ value: 'die-rows', label: 'Die Rows' },
	{ value: 'pips', label: 'Pips' },
	{ value: 'curiosity', label: 'Curiosity' },
];

const fontSlot = computed<'heading' | 'primary' | 'secondary'>(() => {
	if (props.role === 'sheet-name' || props.role === 'set-header') return 'heading';
	if (props.role === 'description') return 'primary';
	return 'secondary';
});

const defaultFont = computed(() => {
	if (fontSlot.value === 'heading') return 'Josefin Sans';
	if (fontSlot.value === 'primary') return 'Open Sans';
	return 'Alegreya Sans SC';
});

const fontSlotLabel = computed(() => {
	if (fontSlot.value === 'heading') return 'Heading font';
	if (fontSlot.value === 'primary') return 'Body font';
	return 'Trait font';
});

const currentFont = computed(() => {
	const fonts = getView(props.character)?.theme?.fonts;
	const val = fonts?.[fontSlot.value];
	return typeof val === 'string' && val.trim() ? val.trim() : '';
});

const fontOptions = computed<string[]>(() => {
	const list = [...QUICK_FONTS];
	const custom = getView(props.character)?.customFonts;
	if (Array.isArray(custom)) {
		for (const entry of custom) {
			const name = entry?.name?.trim();
			if (name && !list.includes(name)) list.push(name);
		}
	}
	if (currentFont.value && !list.includes(currentFont.value)) {
		list.unshift(currentFont.value);
	}
	return list;
});

function onFontChange(event: Event) {
	const value = (event.target as HTMLSelectElement).value;
	if (value === '__more__') {
		(event.target as HTMLSelectElement).value = currentFont.value;
		emit('openFonts');
		return;
	}
	const v = ensureView(props.character);
	if (!v.theme || typeof v.theme !== 'object') v.theme = {};
	if (!v.theme.fonts || typeof v.theme.fonts !== 'object') v.theme.fonts = {};
	if (value) {
		v.theme.fonts[fontSlot.value] = value;
		if (!isSelfHostedFont(value)) {
			characterCurioFunctions.loadGoogleFont(value);
		}
	} else {
		delete v.theme.fonts[fontSlot.value];
	}
	emit('change');
}

const transformSlot = computed<'headingTransform' | 'traitTransform' | null>(() => {
	if (props.role === 'sheet-name') return 'headingTransform';
	if (props.role === 'trait-name') return 'traitTransform';
	return null;
});

const isUppercase = computed(() => {
	const slot = transformSlot.value;
	if (!slot) return false;
	return getView(props.character)?.theme?.[slot] === 'uppercase';
});

function setCase(next: 'none' | 'uppercase') {
	const slot = transformSlot.value;
	if (!slot) return;
	const v = ensureView(props.character);
	if (!v.theme || typeof v.theme !== 'object') v.theme = {};
	if (next === 'uppercase') {
		v.theme[slot] = 'uppercase';
	} else {
		delete v.theme[slot];
	}
	emit('change');
}

// Set-header specific controls: Layout, Rating Range, OUT, Border
const setLayout = computed(() => getView(props.traitSet)?.style?.body || 'default');

function onSetLayoutChange(event: Event) {
	if (!props.traitSet) return;
	const val = (event.target as HTMLSelectElement).value;
	const v = ensureView(props.traitSet);
	if (!v.style || typeof v.style !== 'object') v.style = {};
	v.style.body = val;
	emit('change');
}

const setRatingRange = computed<number[]>(() =>
	props.traitSet ? characterCurioFunctions.getTraitSetRatings(props.traitSet) : [...DIE_LADDER],
);

const setHasOut = computed(() => Boolean(getView(props.traitSet)?.outIndicator));

function toggleSetRangeDie(size: number) {
	if (!props.traitSet) return;
	let next = [...setRatingRange.value];
	if (next.includes(size)) {
		if (next.length > 1) next = next.filter((d) => d !== size);
	} else {
		next.push(size);
		next.sort((a, b) => a - b);
	}
	ensureView(props.traitSet).ratingLadder = next;
	emit('change');
}

function toggleSetOut() {
	if (!props.traitSet) return;
	const v = ensureView(props.traitSet);
	v.outIndicator = !setHasOut.value;
	emit('change');
}

const setBorderShape = computed<'block' | 'line' | 'none'>(() => {
	const raw = getView(props.traitSet)?.border;
	const shape =
		typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? (raw as { shape?: string }).shape : undefined;
	return shape === 'line' || shape === 'none' ? shape : 'block';
});

function cycleSetBorder() {
	if (!props.traitSet) return;
	const order: ReadonlyArray<'block' | 'line' | 'none'> = ['block', 'line', 'none'];
	const next = order[(order.indexOf(setBorderShape.value) + 1) % order.length];
	ensureView(props.traitSet).border = next;
	emit('change');
}

function getDieDisplayValue(size: number, filled: boolean): string {
	return characterCurioFunctions.renderDieconSVG(size, filled, '', getView(props.character)?.diceConfig);
}

const toolbarLabel = computed(() => {
	if (props.role === 'set-header') return (props.subjectLabel || 'Set') + ' layout and range';
	if (props.role === 'sheet-name') return (props.subjectLabel || 'Sheet') + ' style';
	return (props.subjectLabel || props.role) + ' text style';
});
</script>

<template>
	<div class="inline-style-bar" role="toolbar" :aria-label="toolbarLabel" @mousedown.stop @click.stop>
		<!-- SET HEADER: LAYOUT + RATING RANGE + BORDER -->
		<div v-if="role === 'set-header' && traitSet" class="inline-style-bar-group">
			<select
				class="inline-style-font-select inline-style-layout-select"
				aria-label="Set layout"
				title="Set layout"
				:value="setLayout"
				@change="onSetLayoutChange"
			>
				<option v-for="opt in SET_LAYOUT_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
			</select>

			<div
				v-if="setLayout !== 'list' && setLayout !== 'pips' && setLayout !== 'curiosity'"
				class="inline-set-range-group"
				role="group"
				aria-label="Set rating range"
			>
				<button
					v-for="size in DIE_LADDER"
					:key="'set-range-' + size"
					type="button"
					class="inline-set-range-die"
					:class="{ active: setRatingRange.includes(size) }"
					:aria-pressed="setRatingRange.includes(size)"
					:aria-label="`Toggle d${size} in set range`"
					:title="`d${size}`"
					@click="toggleSetRangeDie(size)"
				>
					<span v-html="getDieDisplayValue(size, setRatingRange.includes(size))"></span>
				</button>
				<button
					type="button"
					class="inline-style-chip inline-set-range-out"
					:class="{ active: setHasOut }"
					:aria-pressed="setHasOut"
					title="Include OUT step"
					@click="toggleSetOut"
				>
					OUT
				</button>
			</div>

			<button
				type="button"
				class="inline-style-chip"
				title="Cycle set border"
				:aria-label="`Set border: ${setBorderShape}`"
				@click="cycleSetBorder"
			>
				Border: {{ setBorderShape }}
			</button>
		</div>

		<!-- SHEET NAME / TRAIT NAME / DESCRIPTION: TYPOGRAPHY & ELEMENT TOOLS -->
		<div v-else class="inline-style-bar-group">
			<select
				class="inline-style-font-select"
				:aria-label="fontSlotLabel"
				:title="fontSlotLabel"
				:value="currentFont"
				@change="onFontChange"
			>
				<option value="">{{ defaultFont }} (Default)</option>
				<option v-for="fam in fontOptions" :key="fam" :value="fam">{{ fam }}</option>
				<option value="__more__">All fonts &amp; URLs…</option>
			</select>

			<div v-if="transformSlot" class="inline-style-case-group" role="group" aria-label="Text casing">
				<button
					type="button"
					class="inline-style-chip"
					:class="{ active: !isUppercase }"
					:aria-pressed="!isUppercase"
					title="Normal case"
					@click="setCase('none')"
				>
					Aa
				</button>
				<button
					type="button"
					class="inline-style-chip"
					:class="{ active: isUppercase }"
					:aria-pressed="isUppercase"
					title="All caps"
					@click="setCase('uppercase')"
				>
					AA
				</button>
			</div>

			<button
				v-if="role === 'sheet-name'"
				type="button"
				class="inline-style-chip inline-style-color-btn"
				title="Sheet colors & palette"
				aria-label="Sheet colors and palette"
				@click="emit('openColors')"
			>
				<i class="fas fa-palette" aria-hidden="true"></i>
				<span>Colors</span>
			</button>

			<template v-if="role === 'description'">
				<button
					type="button"
					class="inline-style-chip"
					title="Bold"
					aria-label="Insert bold"
					@click="emit('insertMarkdown', 'bold')"
				>
					<strong>B</strong>
				</button>
				<button
					type="button"
					class="inline-style-chip"
					title="Italic"
					aria-label="Insert italic"
					@click="emit('insertMarkdown', 'italic')"
				>
					<em>I</em>
				</button>
				<button
					type="button"
					class="inline-style-chip"
					title="Link curiosity"
					aria-label="Insert curiosity link"
					@click="emit('insertMarkdown', 'link')"
				>
					[[ ]]
				</button>
			</template>
		</div>

		<div class="inline-style-bar-actions">
			<button
				v-if="showParts"
				type="button"
				class="inline-style-chip"
				:class="{ active: partsOpen }"
				:aria-expanded="partsOpen"
				title="Add or toggle parts"
				@click="emit('toggleParts')"
			>
				<i class="fas fa-plus" aria-hidden="true"></i>
				<span>Part</span>
			</button>
			<button
				v-if="showMore"
				type="button"
				class="btn-inline-rating-icon"
				title="More settings"
				aria-label="More settings"
				@click="emit('openMore')"
			>
				<i class="fas fa-cog" aria-hidden="true"></i>
			</button>
			<button
				v-if="showDelete"
				type="button"
				class="btn-inline-rating-icon btn-inline-rating-delete"
				:title="'Delete ' + (subjectLabel || 'item')"
				:aria-label="'Delete ' + (subjectLabel || 'item')"
				@click="emit('delete')"
			>
				<i class="fas fa-trash" aria-hidden="true"></i>
			</button>
			<button
				v-if="showDone"
				type="button"
				class="btn-inline-rating-icon btn-inline-rating-done"
				title="Done"
				aria-label="Done"
				@click="emit('close')"
			>
				<i class="fas fa-check" aria-hidden="true"></i>
			</button>
		</div>
	</div>
</template>
