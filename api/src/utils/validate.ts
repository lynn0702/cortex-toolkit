import type { ValidationResult, ValidationSummary } from '../types.ts';

export const MAX_PAYLOAD_BYTES = 256 * 1024;

function isRecord(v: unknown): v is Record<string, unknown> {
	return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
	if (typeof raw !== 'string') return fallback;
	const trimmed = raw.trim();
	const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
	if (/^#[0-9a-fA-F]{6}$/.test(withHash)) return withHash.toLowerCase();
	if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
		const [, a, b, c] = withHash;
		return `#${a}${a}${b}${b}${c}${c}`.toLowerCase();
	}
	return fallback;
}

export function validateCurioPayload(raw: unknown): ValidationResult {
	const errors: string[] = [];
	const warnings: string[] = [];

	if (!isRecord(raw)) {
		return {
			valid: false,
			kind: 'unknown',
			errors: ['Payload must be a JSON object.'],
			warnings,
			summary: null,
		};
	}

	let kind: 'template' | 'character' = 'character';
	let charObj: Record<string, unknown> | null = raw;

	if ('character' in raw) {
		kind = 'template';
		if (typeof raw.id !== 'string' || !raw.id.trim()) {
			errors.push('Template envelope requires a non-empty string "id".');
		}
		if (!isRecord(raw.character)) {
			errors.push('Template envelope requires an object "character" field.');
			charObj = null;
		} else {
			charObj = raw.character;
		}
	}

	if (!charObj) {
		return { valid: false, kind, errors, warnings, summary: null };
	}

	// Reject legacy pre-0.2 formats
	if (typeof charObj.schema === 'string' && !charObj.schema.startsWith('0.2')) {
		errors.push(`Unsupported schema version "${charObj.schema}". Expected 0.2.`);
	}

	const hasSets = isRecord(charObj.sets);
	const hasTraitSets = Array.isArray(charObj.traitSets);
	if (!hasSets && !hasTraitSets) {
		errors.push('Curiosity must contain either a layered "sets" map or a "traitSets" array.');
	}

	if (typeof charObj.name !== 'undefined' && typeof charObj.name !== 'string') {
		errors.push('"name" must be a string.');
	}

	if (typeof charObj.plotPoints !== 'undefined' && (typeof charObj.plotPoints !== 'number' || charObj.plotPoints < 0)) {
		errors.push('"plotPoints" must be a non-negative number.');
	}

	const inspectSetView = (label: string, setObj: Record<string, unknown>) => {
		const sv = isRecord(setObj.view) ? setObj.view : null;
		if (!sv) return;
		const style = isRecord(sv.style) ? sv.style : null;
		const place = isRecord(sv.place) ? sv.place : null;
		const labels = isRecord(sv.labels) ? sv.labels : null;
		if (style?.body === 'die-track' && sv.outIndicator === true && typeof place?.width === 'string') {
			const pct = Number.parseFloat(place.width);
			if (Number.isFinite(pct) && pct > 0 && pct < 40) {
				warnings.push(`Set "${label}": die-track with outIndicator in a ${place.width} column may wrap.`);
			}
		}
		if (typeof labels?.out === 'string' && labels.out.trim().length > 6) {
			warnings.push(`Set "${label}": labels.out ("${labels.out}") is long; prefer terse "OUT".`);
		}
	};

	const setNames: string[] = [];
	if (hasSets) {
		for (const [key, val] of Object.entries(charObj.sets as Record<string, unknown>)) {
			if (!isRecord(val)) {
				errors.push(`Set "${key}" must be an object.`);
				continue;
			}
			const cleanKey = key.replace(/~\d+$/, '');
			if (key !== 'Name') {
				setNames.push(cleanKey);
			}
			inspectSetView(cleanKey, val);
		}
	} else if (hasTraitSets) {
		for (let i = 0; i < (charObj.traitSets as unknown[]).length; i++) {
			const ts = (charObj.traitSets as unknown[])[i];
			if (!isRecord(ts)) {
				errors.push(`traitSets[${i}] must be an object.`);
				continue;
			}
			const n = typeof ts.name === 'string' ? ts.name.trim() : '';
			const cleanName = n.replace(/~\d+$/, '');
			if (cleanName && cleanName !== 'Name') {
				setNames.push(cleanName);
			}
			inspectSetView(cleanName || `traitSets[${i}]`, ts);
		}
	}

	if (setNames.length === 0) {
		warnings.push('No trait sets found beyond Name block.');
	}

	const view = isRecord(charObj.view) ? charObj.view : {};
	const listing = isRecord(view.listing) ? view.listing : {};

	const title =
		(typeof charObj.name === 'string' && charObj.name.trim()) ||
		(typeof view.template === 'string' && view.template.trim()) ||
		(kind === 'template' && typeof raw.id === 'string' ? raw.id.trim() : 'Character Curio Sheet');

	const summary: ValidationSummary = {
		title: title.slice(0, 80),
		subtitle: typeof listing.subtitle === 'string' ? listing.subtitle.trim().slice(0, 120) : '',
		genre: typeof listing.genre === 'string' ? listing.genre.trim().slice(0, 80) : '',
		setCount: setNames.length,
		setNames: setNames.slice(0, 12),
		primaryColor: sanitizeHexColor(view.primaryColor, '#be123c'),
		secondaryColor: sanitizeHexColor(view.secondaryColor, '#d0efda'),
		accentColor: sanitizeHexColor(view.accentColor, '#0ea5e9'),
	};

	return {
		valid: errors.length === 0,
		kind,
		errors,
		warnings,
		summary,
	};
}
