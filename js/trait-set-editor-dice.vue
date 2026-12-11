<script setup lang="ts">
import { computed, ref } from 'vue';
import { injectTraitSetEditor } from './use-trait-set-editor.ts';
import {
	getRating,
	getView,
	hasOutRange,
	isOutDie,
	preserveInheritedTraitTypes,
	rangeTop,
	ratingDice,
	resolveRange,
	resolveRating,
	setRatingDie,
} from './model.ts';

const {
	needsDiceUI,
	styleBody,
	isRatingIncluded,
	toggleRatingOption,
	getDieDisplayValue,
	traitSet,
	setRating,
	ratingLadder,
	commitCharacter,
	setSubtraits,
	openSetSubtrait,
	removeSetSubtrait,
	createSubtrait,
	isPool,
	setSpendable,
	setEditableOnSheet,
	setHitches,
	traitSetID,
	includeOut,
	endWord,
	ratingDisplay,
} = injectTraitSetEditor();

const RATING_TYPES = ['Die', 'Dice', 'Counter', 'Pip'] as const;

const ratingType = computed(() => getRating(traitSet.value)?.type ?? null);

const effectiveRatingType = computed<'Die' | 'Dice' | 'Counter' | 'Pip' | null>(() => {
	const own = ratingType.value;
	if (own) return own;
	const ts = traitSet.value;
	const traits = Array.isArray(ts?.traits) ? ts.traits : [];
	const childTypes = traits.map((t) => resolveRating(t, ts ? [ts] : [])?.type).filter(Boolean);
	if (childTypes.length > 0 && childTypes.every((t) => t === childTypes[0])) {
		return childTypes[0] as 'Die' | 'Dice' | 'Counter' | 'Pip';
	}
	return null;
});

const isDiceFamily = computed(() => effectiveRatingType.value !== 'Counter' && effectiveRatingType.value !== 'Pip');

const showRatingSection = computed(() => needsDiceUI.value && styleBody.value !== 'list' && styleBody.value !== 'pips');

const confirmRatingChange = ref<'Counter' | 'Die' | 'Dice' | 'Pip' | null>(null);

const setDieRange = computed(() => resolveRange(traitSet.value));

const shouldShowSetOut = computed(
	() => getView(traitSet.value)?.style?.body === 'die-track' || hasOutRange(traitSet.value, [traitSet.value]),
);

const isSetOut = computed(() => isOutDie(traitSet.value, [traitSet.value]));

const setOutLabel = computed(() => {
	const labels = getView(traitSet.value)?.labels;
	if (labels && typeof labels.out === 'string' && labels.out.length) return labels.out;
	return 'OUT';
});

function requestRatingType(type: 'Counter' | 'Die' | 'Dice' | 'Pip') {
	const ts = traitSet.value;
	if (!ts) return;
	const cur = getRating(ts);
	if ((cur?.type ?? effectiveRatingType.value) === type) return;
	const hasChildValues =
		Array.isArray(ts.traits) &&
		ts.traits.some(
			(ct) => resolveRating(ct, [ts]) !== undefined || (Array.isArray(ct?.traits) && ct.traits.length > 0),
		);
	if (hasChildValues) {
		confirmRatingChange.value = type;
	} else {
		setRatingType(type);
	}
}

function setRatingType(type: 'Counter' | 'Die' | 'Dice' | 'Pip') {
	confirmRatingChange.value = null;
	const ts = traitSet.value;
	if (!ts) return;
	const cur = getRating(ts);
	if (cur?.type === type) return;
	const scale = ratingLadder.value;
	const size = Array.isArray(scale) && scale.length ? scale[0] : 8;
	if (Array.isArray(ts.traits)) {
		ts.traits.forEach((ct) => {
			if (ct && typeof ct === 'object') {
				if (ct.rating && typeof ct.rating === 'object') {
					ct.rating = {
						value: type === 'Counter' ? [0] : type === 'Pip' ? [false] : [size],
					};
				}
				if (type !== 'Dice' && 'pool' in ct) delete ct.pool;
				if ('isOut' in ct) delete ct.isOut;
			}
		});
	}
	const ownPrevRange = cur && Array.isArray(cur.range) && cur.range.length ? [...cur.range] : undefined;
	if ((cur?.type === 'Die' || cur?.type === 'Dice') && (type === 'Die' || type === 'Dice')) {
		const dice = cur ? ratingDice(cur) : [];
		const list = dice.length ? dice : [size];
		if (type === 'Die') {
			setRatingDie(ts, list[0], ownPrevRange);
			delete ts.pool;
		} else {
			ts.rating = {
				type: 'Dice',
				value: list,
				...(ownPrevRange ? { range: ownPrevRange } : {}),
				...(cur && (cur as unknown as Record<string, unknown>).out === true ? { out: true } : {}),
			};
			ts.pool = true;
		}
	} else if (type === 'Die') {
		setRatingDie(ts, size);
		delete ts.pool;
	} else if (type === 'Dice') {
		ts.rating = { type: 'Dice', value: [size] };
		ts.pool = true;
	} else if (type === 'Counter') {
		ts.rating = { type: 'Counter', value: [0], range: [0, 20] };
		delete ts.pool;
	} else {
		ts.rating = { type: 'Pip', value: [false] };
		delete ts.pool;
	}
	commitCharacter();
}

function clearSetRating() {
	const ts = traitSet.value;
	if (!ts) return;
	preserveInheritedTraitTypes(ts);
	delete ts.rating;
	delete ts.pool;
	commitCharacter();
}

function toggleSetRating(size: number | null) {
	if (size === null) {
		clearSetRating();
		return;
	}
	setRating.value = !isSetOut.value && setRating.value === size ? null : size;
}

function toggleSetOutValue() {
	const ts = traitSet.value;
	if (!ts) return;
	if (isSetOut.value) {
		preserveInheritedTraitTypes(ts);
		delete ts.rating;
	} else {
		setRatingDie(ts, rangeTop(ts, [ts]) + 2);
		if (ts.rating && typeof ts.rating === 'object') {
			(ts.rating as unknown as Record<string, unknown>).out = true;
		}
	}
	commitCharacter();
}

const setDiceList = computed(() => {
	const r = getRating(traitSet.value);
	return r && r.type === 'Dice' ? ratingDice(r) : [];
});

function writeSetDice(next: number[]) {
	const ts = traitSet.value;
	if (!ts) return;
	const prev = ts.rating && typeof ts.rating === 'object' && !Array.isArray(ts.rating) ? ts.rating : {};
	ts.rating = {
		...prev,
		type: 'Dice',
		value: next,
	};
	commitCharacter();
}

function getSetDieCount(size: number) {
	return setDiceList.value.filter((d) => d === size).length;
}

function addDieToSet(size: number) {
	writeSetDice([...setDiceList.value, size].sort((a, b) => b - a));
}

function removeDieFromSet(size: number) {
	const current = [...setDiceList.value];
	const idx = current.indexOf(size);
	if (idx !== -1) {
		current.splice(idx, 1);
		writeSetDice(current);
	}
}

function removeSetDieAtIndex(index: number) {
	const current = [...setDiceList.value];
	if (index >= 0 && index < current.length) {
		current.splice(index, 1);
		writeSetDice(current);
	}
}

function stepDownSetDieAtIndex(index: number) {
	const current = [...setDiceList.value];
	if (index >= 0 && index < current.length) {
		const sizes = [12, 10, 8, 6, 4];
		const sIdx = sizes.indexOf(current[index]);
		if (sIdx !== -1 && sIdx < sizes.length - 1) {
			current[index] = sizes[sIdx + 1];
		} else {
			current.splice(index, 1);
		}
		current.sort((a, b) => b - a);
		writeSetDice(current);
	}
}

function firstInheritedChildRating(expectedType: 'Counter' | 'Pip') {
	const ts = traitSet.value;
	const traits = Array.isArray(ts?.traits) ? ts.traits : [];
	for (const ct of traits) {
		const r = resolveRating(ct, ts ? [ts] : []);
		if (r?.type === expectedType) return r;
	}
	return null;
}

function counterBounds(): [number, number] {
	const r = getRating(traitSet.value) ?? firstInheritedChildRating('Counter');
	if (r && r.type === 'Counter') {
		const nums = (r.range || []).filter((n): n is number => typeof n === 'number');
		if (nums.length >= 2) {
			const lo = nums[0],
				hi = nums[1];
			return lo <= hi ? [lo, hi] : [hi, lo];
		}
	}
	return [0, 20];
}

const setCounterNumber = computed({
	get() {
		const r = getRating(traitSet.value) ?? firstInheritedChildRating('Counter');
		if (r && r.type === 'Counter' && typeof r.value[0] === 'number') return r.value[0];
		return 0;
	},
	set(val: number | string) {
		const ts = traitSet.value;
		if (!ts) return;
		const [lo, hi] = counterBounds();
		let n = Math.floor(Number(val));
		if (!Number.isFinite(n)) n = lo;
		n = Math.max(lo, Math.min(hi, n));
		ts.rating = { type: 'Counter', value: [n], range: [lo, hi] };
		commitCharacter();
	},
});

function commitCounterBound(which: 0 | 1, event: Event) {
	const ts = traitSet.value;
	if (!ts) return;
	const el = event && (event.target as HTMLInputElement | null);
	let [lo, hi] = counterBounds();
	const n = Math.floor(Number(el ? el.value : NaN));
	if (Number.isFinite(n)) {
		if (which === 0) {
			lo = n;
			if (lo > hi) hi = lo;
		} else {
			hi = n;
			if (hi < lo) lo = hi;
		}
		const curSource = getRating(ts) ?? firstInheritedChildRating('Counter');
		const cur = typeof curSource?.value[0] === 'number' ? (curSource.value[0] as number) : lo;
		ts.rating = { type: 'Counter', value: [Math.max(lo, Math.min(hi, cur))], range: [lo, hi] };
		commitCharacter();
	}
	if (el && document.activeElement === el) el.blur();
}

const setPipBubbleCount = computed(() => {
	const r = getRating(traitSet.value) ?? firstInheritedChildRating('Pip');
	if (!r || r.type !== 'Pip') return 0;
	if (Array.isArray(r.range) && r.range[0]) return r.range[0];
	return r.value.length;
});

function pipBubbleAt(index: number): boolean {
	const r = getRating(traitSet.value) ?? firstInheritedChildRating('Pip');
	return Boolean(r && r.type === 'Pip' && r.value[index] === true);
}

function togglePipBubble(index: number) {
	const ts = traitSet.value;
	if (!ts) return;
	const n = Math.max(setPipBubbleCount.value, index + 1);
	const cur = getRating(ts) ?? firstInheritedChildRating('Pip');
	const list: boolean[] = [];
	for (let i = 0; i < n; i++) {
		list.push(Boolean(cur && cur.type === 'Pip' && cur.value[i] === true));
	}
	list[index] = !list[index];
	ts.rating = { type: 'Pip', value: list };
	commitCharacter();
}

function updatePipBubbleCount(count: number) {
	const ts = traitSet.value;
	if (!ts) return;
	const clamped = Math.max(1, Math.min(100, Math.floor(Number(count)) || 1));
	const cur = getRating(ts) ?? firstInheritedChildRating('Pip');
	const list: boolean[] = [];
	for (let i = 0; i < clamped; i++) {
		list.push(Boolean(cur && cur.type === 'Pip' && cur.value[i] === true));
	}
	ts.rating = { type: 'Pip', value: list };
	if (Array.isArray(ts.traits)) {
		ts.traits.forEach((ct) => {
			if (!ct || typeof ct !== 'object' || !ct.rating || typeof ct.rating !== 'object') return;
			const resolvedChild = resolveRating(ct, [ts]);
			if (resolvedChild?.type === 'Pip' && ct.rating.type === 'Pip') {
				const childList: boolean[] = [];
				for (let i = 0; i < clamped; i++) {
					childList.push(Boolean(Array.isArray(ct.rating.value) && ct.rating.value[i] === true));
				}
				ct.rating = { type: 'Pip', value: childList };
			}
		});
	}
	commitCharacter();
}

function commitPipBubbleCount(event: Event) {
	const el = event && (event.target as HTMLInputElement | null);
	if (!el) return;
	updatePipBubbleCount(Number(el.value));
	if (document.activeElement === el) el.blur();
}
</script>

<template>
	<!-- RATING + CONNECTED DISPLAY & RANGE -->
	<div class="editor-field" v-if="showRatingSection">
		<div class="editor-label">Rating</div>

		<!-- Warning Prompt if child values would be cleared -->
		<div class="editor-warning-prompt editor-warning-banner mb-sm" v-if="confirmRatingChange">
			<span>Changing rating type will clear existing ratings. Proceed?</span>
			<div class="mt-xs">
				<button
					type="button"
					class="btn-step btn-warning-confirm px-2"
					@click.stop="setRatingType(confirmRatingChange)"
				>
					Proceed
				</button>
				<button type="button" class="btn-step px-2 ms-2" @click.stop="confirmRatingChange = null">Cancel</button>
			</div>
		</div>

		<!-- TYPE (Die | Dice | Counter | Pip) -->
		<div class="editor-button-group mb-sm" role="group" aria-label="Rating type">
			<button
				type="button"
				v-for="rt in RATING_TYPES"
				:key="'set-rating-type-' + rt"
				class="editor-group-btn"
				:class="{ active: (ratingType ?? effectiveRatingType ?? 'Die') === rt }"
				:aria-pressed="(ratingType ?? effectiveRatingType ?? 'Die') === rt"
				@click.stop="requestRatingType(rt)"
			>
				{{ rt }}
			</button>
		</div>

		<!-- CONNECTED DICE DISPLAY & RANGE (Die / Dice only; hidden for Pip & Counter) -->
		<div class="rating-connected-group" v-if="isDiceFamily">
			<div class="rating-connected-sub" v-if="effectiveRatingType !== 'Dice'">
				<div class="editor-sub-label">Rating Display</div>
				<div class="editor-button-group" role="group" aria-label="Rating Display">
					<button
						type="button"
						class="editor-group-btn"
						:class="{ active: ratingDisplay === 'rating' }"
						:aria-pressed="ratingDisplay === 'rating'"
						@click.stop="ratingDisplay = 'rating'"
					>
						Single Die
					</button>
					<button
						type="button"
						class="editor-group-btn"
						:class="{ active: ratingDisplay === 'track' }"
						:aria-pressed="ratingDisplay === 'track'"
						@click.stop="ratingDisplay = 'track'"
					>
						Full Track
					</button>
				</div>
			</div>

			<div class="rating-connected-sub">
				<div class="editor-sub-label">Range</div>
				<div class="rating-scale-container">
					<div class="rating-scale-chips" role="group" aria-label="Range">
						<button
							type="button"
							v-for="size in [4, 6, 8, 10, 12]"
							:key="size"
							class="rating-scale-chip"
							:class="{ active: isRatingIncluded(size) }"
							:aria-pressed="isRatingIncluded(size)"
							:aria-label="(isRatingIncluded(size) ? 'Exclude d' : 'Include d') + size"
							@click.stop="toggleRatingOption(size)"
							:title="(isRatingIncluded(size) ? 'Exclude d' : 'Include d') + size"
						>
							<span v-html="getDieDisplayValue(size, isRatingIncluded(size))"></span>
						</button>
						<button
							type="button"
							class="rating-scale-chip rating-scale-chip-out"
							:class="{ active: includeOut }"
							:aria-pressed="includeOut"
							@click.stop="includeOut = !includeOut"
							:title="(includeOut ? 'Disable' : 'Enable') + ' Out marker'"
						>
							<span class="chip-label chip-out-label">OUT</span>
						</button>
					</div>
				</div>
				<div class="editor-row-between mt-sm" v-if="includeOut">
					<label :for="'trait-set-' + traitSetID + '-end-word'" class="m-0 editor-sub-label">End Word</label>
					<input
						type="text"
						:id="'trait-set-' + traitSetID + '-end-word'"
						name="endWord"
						v-model="endWord"
						placeholder="OUT"
						class="editor-input-short"
					/>
				</div>
			</div>

			<!-- SINGLE DIE DEFAULT SELECTOR -->
			<div class="rating-connected-sub" v-if="effectiveRatingType === 'Die' || effectiveRatingType === null">
				<div class="editor-sub-label">Default</div>
				<div class="rating-scale-container">
					<div class="rating-scale-chips set-rating-die-chips" :class="{ 'has-out-chip': shouldShowSetOut }">
						<button
							type="button"
							class="rating-scale-chip set-rating-die-none"
							:class="{ active: ratingType === null || (ratingType === 'Die' && setRating === null && !isSetOut) }"
							:aria-pressed="ratingType === null || (ratingType === 'Die' && setRating === null && !isSetOut)"
							@click.stop="toggleSetRating(null)"
							title="No rating"
						>
							<span class="chip-label">None</span>
						</button>
						<button
							type="button"
							v-for="size in setDieRange"
							:key="size"
							class="rating-scale-chip"
							:class="{ active: ratingType === 'Die' && setRating === size && !isSetOut }"
							:aria-pressed="ratingType === 'Die' && setRating === size && !isSetOut"
							:aria-label="(setRating === size && !isSetOut ? 'Clear default d' : 'Set default d') + size"
							@click.stop="toggleSetRating(size)"
							:title="
								(setRating === size && !isSetOut ? 'Clear the rating (was d' : 'Set the rating to d') +
								size +
								(setRating === size && !isSetOut ? ')' : '')
							"
						>
							<span v-html="getDieDisplayValue(size, ratingType === 'Die' && setRating === size && !isSetOut)"></span>
						</button>
						<button
							type="button"
							v-if="shouldShowSetOut"
							class="rating-scale-chip rating-scale-chip-out"
							:class="{ active: isSetOut }"
							:aria-pressed="isSetOut"
							@click.stop="toggleSetOutValue"
							title="Out"
						>
							<span class="chip-label chip-out-label">{{ setOutLabel }}</span>
						</button>
					</div>
				</div>
			</div>

			<!-- DICE LIST EDITOR -->
			<div class="editor-multidie-container" v-else-if="effectiveRatingType === 'Dice'">
				<div class="editor-die-steppers">
					<div
						v-for="size in setDieRange"
						:key="'set-stepper-' + size"
						class="die-stepper-item"
						:class="{ active: getSetDieCount(size) > 0 }"
					>
						<span v-html="getDieDisplayValue(size, getSetDieCount(size) > 0)"></span>
						<div class="stepper-controls">
							<button
								type="button"
								class="btn-step"
								@click.stop="removeDieFromSet(size)"
								:disabled="getSetDieCount(size) === 0"
								:aria-label="'Remove d' + size"
								:title="'Remove d' + size"
							>
								-
							</button>
							<span class="stepper-count">{{ getSetDieCount(size) }}</span>
							<button
								type="button"
								class="btn-step"
								@click.stop="addDieToSet(size)"
								:aria-label="'Add d' + size"
								:title="'Add d' + size"
							>
								+
							</button>
						</div>
					</div>
				</div>

				<div class="multidie-active-list" v-if="setDiceList.length > 0">
					<span class="sub-label">Pool ({{ setDiceList.length }})</span>
					<div class="multidie-chips">
						<div v-for="(dieSize, dIdx) in setDiceList" :key="dIdx" class="multidie-chip">
							<span v-html="getDieDisplayValue(dieSize, true)"></span>
							<button
								type="button"
								class="btn-step-down"
								@click.stop="stepDownSetDieAtIndex(dIdx)"
								title="Step down die size"
								:aria-label="'Step down d' + dieSize"
							>
								-2
							</button>
							<button
								type="button"
								class="btn-remove-die"
								@click.stop="removeSetDieAtIndex(dIdx)"
								title="Remove die"
								:aria-label="'Remove d' + dieSize"
							>
								×
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>

		<!-- COUNTER NUMBER + RANGE -->
		<div v-else-if="effectiveRatingType === 'Counter'">
			<div class="editor-row-inline flex-wrap">
				<div class="flex-1 min-w-5rem">
					<label :for="'trait-set-' + traitSetID + '-counter-number'" class="editor-sub-label">Count</label>
					<div class="num-stepper">
						<button
							type="button"
							class="btn-step"
							:disabled="setCounterNumber <= counterBounds()[0]"
							aria-label="Decrease counter"
							@click="setCounterNumber = Math.max(counterBounds()[0], setCounterNumber - 1)"
						>
							<i class="fas fa-minus" aria-hidden="true"></i>
						</button>
						<input
							type="number"
							:id="'trait-set-' + traitSetID + '-counter-number'"
							name="setCounterNumber"
							v-model.number="setCounterNumber"
							inputmode="numeric"
						/>
						<button
							type="button"
							class="btn-step"
							:disabled="setCounterNumber >= counterBounds()[1]"
							aria-label="Increase counter"
							@click="setCounterNumber = Math.min(counterBounds()[1], setCounterNumber + 1)"
						>
							<i class="fas fa-plus" aria-hidden="true"></i>
						</button>
					</div>
				</div>
				<div class="flex-1 min-w-4rem">
					<label :for="'trait-set-' + traitSetID + '-counter-min'" class="editor-sub-label">Min</label>
					<input
						type="number"
						:id="'trait-set-' + traitSetID + '-counter-min'"
						name="setCounterMin"
						:value="counterBounds()[0]"
						@change="commitCounterBound(0, $event)"
						inputmode="numeric"
						class="w-full"
					/>
				</div>
				<div class="flex-1 min-w-4rem">
					<label :for="'trait-set-' + traitSetID + '-counter-max'" class="editor-sub-label">Max</label>
					<input
						type="number"
						:id="'trait-set-' + traitSetID + '-counter-max'"
						name="setCounterMax"
						:value="counterBounds()[1]"
						@change="commitCounterBound(1, $event)"
						inputmode="numeric"
						class="w-full"
					/>
				</div>
			</div>
		</div>

		<!-- PIP BUBBLES + INLINE COUNTER -->
		<div v-else-if="effectiveRatingType === 'Pip'">
			<div class="pip-editor-row">
				<div class="pip-editor-bubbles" role="group" aria-label="Pips">
					<div
						v-for="bubbleIndex in setPipBubbleCount"
						:key="'set-pip-' + bubbleIndex"
						class="pip-bubble-wrap"
						tabindex="0"
						role="checkbox"
						:aria-checked="pipBubbleAt(bubbleIndex - 1) ? 'true' : 'false'"
						:aria-label="'Pip ' + bubbleIndex"
						@keydown.enter.prevent="togglePipBubble(bubbleIndex - 1)"
						@keydown.space.prevent="togglePipBubble(bubbleIndex - 1)"
						@click.stop="togglePipBubble(bubbleIndex - 1)"
						:title="pipBubbleAt(bubbleIndex - 1) ? 'Unfill bubble' : 'Fill bubble'"
					>
						<div class="pip-bubble" :class="{ filled: pipBubbleAt(bubbleIndex - 1) }"></div>
					</div>
					<span class="pip-editor-count" v-if="setPipBubbleCount === 0">No bubbles</span>
				</div>
				<div class="num-stepper pip-count-stepper">
					<button
						type="button"
						class="btn-step"
						@click.stop="updatePipBubbleCount(setPipBubbleCount - 1)"
						:disabled="setPipBubbleCount <= 1"
						title="Fewer bubbles"
						aria-label="Fewer bubbles"
					>
						-
					</button>
					<input
						type="number"
						:id="'trait-set-' + traitSetID + '-pip-count'"
						name="setPipBubbleCount"
						min="1"
						max="100"
						:value="setPipBubbleCount"
						@change="commitPipBubbleCount($event)"
						inputmode="numeric"
						aria-label="Bubble count"
						class="editor-input-short"
					/>
					<button
						type="button"
						class="btn-step"
						@click.stop="updatePipBubbleCount(setPipBubbleCount + 1)"
						title="More bubbles"
						aria-label="More bubbles"
					>
						+
					</button>
				</div>
			</div>
		</div>
	</div>

	<!-- SUBTRAITS -->
	<div class="editor-field" v-if="needsDiceUI">
		<div class="editor-row-between">
			<div class="editor-label m-0">Subtraits</div>
			<button type="button" class="editor-button" @click.stop="createSubtrait">
				<span><i class="fas fa-plus" aria-hidden="true"></i> Create subtrait</span>
			</button>
		</div>
		<div class="editor-subtrait-list mt-sm" v-if="setSubtraits.length > 0">
			<div
				v-for="(item, itemIdx) in setSubtraits"
				:key="'set-sub-' + item.idx + '-' + itemIdx"
				class="editor-subtrait-row"
			>
				<button
					type="button"
					class="editor-subtrait-drill"
					@click.stop="openSetSubtrait(item)"
					:title="'Edit ' + item.label"
				>
					<span class="editor-subtrait-name">{{ item.label }}</span>
					<span class="editor-subtrait-meta">
						<span class="editor-subtrait-badge">{{ item.summary }}</span>
						<i class="fas fa-chevron-right editor-subtrait-chevron" aria-hidden="true"></i>
					</span>
				</button>
				<button
					type="button"
					class="editor-subtrait-delete"
					@click.stop="removeSetSubtrait(item)"
					:title="'Delete ' + item.label"
					:aria-label="'Delete ' + item.label"
				>
					<i class="fas fa-trash" aria-hidden="true"></i>
				</button>
			</div>
		</div>
	</div>

	<!-- OPTIONS -->
	<div class="editor-field" v-if="needsDiceUI">
		<div class="editor-label">Options</div>
		<div class="editor-row-inline flex-wrap">
			<div class="editor-checkbox-row">
				<input
					type="checkbox"
					:id="'trait-set-' + traitSetID + '-pool'"
					:true-value="true"
					:false-value="false"
					v-model="isPool"
				/>
				<label
					:for="'trait-set-' + traitSetID + '-pool'"
					title="Clicking a trait adds its whole array of available dice to the roller"
					>Pool</label
				>
			</div>

			<div class="editor-checkbox-row">
				<input
					type="checkbox"
					:id="'trait-set-' + traitSetID + '-spendable'"
					:true-value="true"
					:false-value="false"
					v-model="setSpendable"
				/>
				<label :for="'trait-set-' + traitSetID + '-spendable'">Spendable</label>
			</div>

			<div class="editor-checkbox-row">
				<input
					type="checkbox"
					:id="'trait-set-' + traitSetID + '-editable-sheet'"
					:true-value="true"
					:false-value="false"
					v-model="setEditableOnSheet"
				/>
				<label :for="'trait-set-' + traitSetID + '-editable-sheet'">Editable on sheet</label>
			</div>
		</div>

		<div class="editor-row-between mt-md" v-if="isDiceFamily && styleBody !== 'list' && styleBody !== 'pips'">
			<label :for="'trait-set-' + traitSetID + '-hitches'" class="m-0">Hitches on</label>
			<div class="num-stepper">
				<button
					type="button"
					class="btn-step"
					@click.stop="setHitches = Math.max(0, (setHitches ?? 1) - 1)"
					:disabled="(setHitches ?? 1) <= 0"
					title="Lower hitch threshold"
					aria-label="Lower hitch threshold"
				>
					-
				</button>
				<input
					type="number"
					:id="'trait-set-' + traitSetID + '-hitches'"
					name="setHitches"
					min="0"
					max="2"
					v-model.number="setHitches"
					placeholder="1"
					inputmode="numeric"
					aria-label="Hitches on"
				/>
				<button
					type="button"
					class="btn-step"
					@click.stop="setHitches = Math.min(2, (setHitches ?? 1) + 1)"
					:disabled="(setHitches ?? 1) >= 2"
					title="Raise hitch threshold"
					aria-label="Raise hitch threshold"
				>
					+
				</button>
			</div>
		</div>
	</div>
</template>
