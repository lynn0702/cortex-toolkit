import * as traitHelpers from './character-curio-trait-helpers.ts';
import { materializeCharacter, toLayeredEntity, orderCharacterKeys, orderTemplateKeys } from './layered-materialize.ts';
import { cloneDeep } from './clone-deep.ts';
import {
	DIE_LADDER,
	VIEW_KEY,
	getView,
	ensureView,
	hasTemplateListing,
	isNameSet as isNameSetModel,
	getRating,
	resolveRating,
	resolvePlotPoints,
	resolvePpDelta,
	ratingDice,
	setRatingDice,
	resolveSetPillar,
	getPillarLabel,
	resolveVisibility,
	nextVisibility,
	isHiddenIn,
	getCuriosityGame,
	getCuriosityPortrait,
} from './model.ts';
import { buildParts } from './sheet-grid.ts';
import { customFontDomId, parseExternalFontUrl, sanitizeFontFamilyName } from './font-url.ts';
import { isSelfHostedFont } from './self-hosted-fonts.ts';
import { DREAMER_ARCHITECT_SHOWCASE, SHOWCASE_TEMPLATES } from './showcase-templates.ts';
import type {
	Character,
	TraitSet,
	Trait,
	DiceConfig,
	SheetTemplate,
	CharacterPrefs,
	TemplateListing,
} from './model.ts';

declare const characterCurioLibraryTemplates: SheetTemplate[] | undefined;

const DIECON_FONT_FAMILY = "'Open Sans', sans-serif";
const DIECON_CACHE_LIMIT = 256;
const DIECON_SVG_CACHE = new Map<string, string>();
const DIE_GEOM_SVG_CACHE = new Map<string, string>();
const SAFE_SVG_PAINT_RE =
	/^(?:#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|currentColor|none|transparent|black|white|var\(--[A-Za-z0-9-]+\))$/i;

interface DieSpec {
	shapeTag: 'rect' | 'polygon';
	shapeGeom: string;
	x: string;
	y: string;
	fontSize: string;
	letterSpacing?: string;
}

const DIECON_SPECS: Record<number, DieSpec> = {
	4: {
		shapeTag: 'polygon',
		shapeGeom: 'points="2,3.4 22,3.4 12,20.8"',
		x: '11.95',
		y: '12.45',
		fontSize: '8.8',
	},
	6: {
		shapeTag: 'rect',
		shapeGeom: 'x="3.5" y="3.5" width="17" height="17" rx="1.2"',
		x: '12',
		y: '15.78',
		fontSize: '10.5',
	},
	8: {
		shapeTag: 'polygon',
		shapeGeom: 'points="12,2.5 21.5,12 12,21.5 2.5,12"',
		x: '12',
		y: '15.67',
		fontSize: '10.2',
	},
	10: {
		shapeTag: 'polygon',
		shapeGeom: 'points="12,2.5 21.5,7.5 21.5,16.5 12,21.5 2.5,16.5 2.5,7.5"',
		x: '11.83',
		y: '15.38',
		fontSize: '9.4',
		letterSpacing: '-0.03em',
	},
	12: {
		shapeTag: 'polygon',
		shapeGeom: 'points="12,2.7 21.7,9.8 18,21.3 6,21.3 2.3,9.8"',
		x: '11.86',
		y: '15.75',
		fontSize: '9.2',
		letterSpacing: '-0.03em',
	},
};

function sanitizeSvgPaint(val: unknown, fallback: string): string {
	if (typeof val !== 'string') return fallback;
	const trimmed = val.trim();
	return SAFE_SVG_PAINT_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizeDieconClass(val: unknown): string {
	if (typeof val !== 'string') return '';
	return val
		.replace(/[^A-Za-z0-9 _-]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function setBoundedDieconCache(cache: Map<string, string>, key: string, value: string): string {
	if (cache.size >= DIECON_CACHE_LIMIT) {
		const oldestKey = cache.keys().next().value;
		if (oldestKey !== undefined) cache.delete(oldestKey);
	}
	cache.set(key, value);
	return value;
}

function resolveDieSpec(s: number): DieSpec {
	const preset = DIECON_SPECS[s];
	if (preset) return preset;
	if (s < 10) {
		return {
			shapeTag: 'rect',
			shapeGeom: 'x="3.5" y="3.5" width="17" height="17" rx="1.2"',
			x: '12',
			y: '15.78',
			fontSize: '10.5',
		};
	}
	if (s < 100) {
		return {
			shapeTag: 'rect',
			shapeGeom: 'x="3.5" y="3.5" width="17" height="17" rx="1.2"',
			x: '11.95',
			y: '15.4',
			fontSize: '9.5',
			letterSpacing: '-0.03em',
		};
	}
	return {
		shapeTag: 'rect',
		shapeGeom: 'x="3.5" y="3.5" width="17" height="17" rx="1.2"',
		x: '12',
		y: '14.7',
		fontSize: '7.2',
		letterSpacing: '-0.04em',
	};
}

const DIECON_UPM = 2048;
const DIECON_DIGIT_ADV = 1200;
const DIECON_DIGIT_PATHS: Record<string, string> = {
	'0': 'M1128 729Q1128 553 1100 414Q1072 276 1010 179Q949 82 848 31Q747 -20 600 -20Q417 -20 300 70Q183 159 128 326Q72 494 72 729Q72 966 122 1134Q173 1303 289 1393Q405 1483 600 1483Q783 1483 900 1394Q1016 1304 1072 1136Q1128 967 1128 729ZM465 729Q465 586 476 489Q486 392 516 344Q545 295 600 295Q655 295 684 344Q713 392 724 488Q735 585 735 729Q735 874 724 971Q713 1068 684 1118Q655 1167 600 1167Q545 1167 516 1118Q486 1068 476 971Q465 874 465 729Z',
	'1': 'M942 0H541V723Q541 743 541 796Q541 850 542 915Q544 980 547 1032Q521 1001 498 979Q476 957 455 938L289 801L84 1053L586 1462H942Z',
	'2': 'M1122 0H61V260L418 621Q529 737 590 807Q652 877 677 926Q702 975 702 1028Q702 1093 660 1122Q618 1151 561 1151Q492 1151 422 1112Q351 1072 262 995L45 1249Q111 1308 185 1362Q259 1415 360 1449Q461 1483 606 1483Q755 1483 864 1431Q974 1379 1034 1288Q1094 1198 1094 1083Q1094 956 1048 856Q1001 757 908 658Q815 558 676 432L569 336V326H1122Z',
	'3': 'M1073 1145Q1073 1041 1028 966Q984 890 910 842Q837 794 750 770V764Q925 742 1020 658Q1116 573 1116 418Q1116 298 1052 198Q988 99 853 40Q718 -20 506 -20Q364 -20 264 1Q164 22 70 59V387Q165 338 266 314Q366 291 449 291Q593 291 646 332Q698 373 698 442Q698 492 673 527Q648 562 580 581Q513 600 387 600H297V897H389Q501 897 566 917Q632 937 661 972Q690 1006 690 1051Q690 1109 645 1137Q600 1165 526 1165Q460 1165 402 1147Q344 1129 301 1107Q258 1085 236 1071L72 1335Q163 1397 280 1440Q398 1483 588 1483Q814 1483 944 1393Q1073 1303 1073 1145Z',
	'4': 'M1169 283H1008V0H618V283H35V573L643 1462H1008V578H1169ZM618 578V748Q618 771 619 806Q620 841 622 876Q623 912 624 936Q626 961 627 963H616Q597 918 581 888Q565 859 539 819L377 578Z',
	'5': 'M664 958Q786 958 886 903Q986 848 1046 743Q1106 638 1106 487Q1106 324 1040 210Q975 97 844 38Q712 -20 512 -20Q385 -20 280 0Q176 19 94 59V383Q171 348 280 320Q388 291 479 291Q552 291 603 312Q654 333 680 374Q707 415 707 475Q707 558 647 606Q587 653 465 653Q410 653 357 642Q304 631 264 618L119 690L174 1462H1008V1133H510L492 940Q524 946 558 952Q591 958 664 958Z',
	'6': 'M70 618Q70 744 88 868Q106 993 153 1104Q200 1214 286 1300Q372 1385 507 1434Q642 1483 836 1483Q879 1483 941 1478Q1003 1473 1044 1466V1157Q1003 1165 952 1170Q901 1176 827 1176Q679 1176 594 1132Q508 1087 470 1004Q432 921 426 805H438Q464 853 502 892Q539 930 594 952Q649 975 727 975Q855 975 947 920Q1039 864 1088 758Q1137 652 1137 500Q1137 336 1074 220Q1012 103 896 42Q781 -20 621 -20Q503 -20 402 18Q302 56 228 134Q153 213 112 334Q70 454 70 618ZM612 293Q675 293 714 341Q754 389 754 492Q754 575 722 622Q689 670 616 670Q567 670 533 646Q499 623 481 587Q463 551 463 512Q463 473 472 434Q480 395 498 364Q517 332 545 312Q573 293 612 293Z',
	'7': 'M209 0 711 1135H78V1462H1133V1229L618 0Z',
	'8': 'M604 1483Q749 1483 858 1444Q968 1405 1030 1326Q1092 1246 1092 1126Q1092 1038 1060 972Q1027 905 970 856Q914 806 840 770Q909 731 977 679Q1045 627 1090 556Q1135 486 1135 389Q1135 272 1078 180Q1021 87 903 34Q785 -20 600 -20Q415 -20 297 31Q179 82 124 174Q68 265 68 385Q68 487 102 557Q137 627 197 676Q257 725 334 764Q273 805 222 857Q171 909 141 976Q111 1043 111 1128Q111 1246 174 1325Q237 1404 348 1444Q460 1483 604 1483ZM430 401Q430 340 474 302Q518 264 596 264Q687 264 730 298Q772 333 772 393Q772 438 746 474Q719 511 684 538Q649 565 623 580L596 596Q551 573 514 544Q476 516 453 480Q430 445 430 401ZM602 1198Q553 1198 517 1170Q481 1141 481 1092Q481 1060 496 1032Q512 1005 538 982Q565 959 598 940Q627 957 655 977Q683 997 702 1025Q721 1053 721 1092Q721 1141 686 1170Q650 1198 602 1198Z',
	'9': 'M1130 821Q1130 664 1102 533Q1075 402 1018 300Q960 197 870 126Q780 54 655 17Q530 -20 367 -20Q322 -20 262 -18Q203 -16 162 -10V303Q205 296 248 292Q291 287 348 287Q513 287 604 334Q694 381 731 464Q768 548 774 657H762Q736 608 699 570Q662 531 606 509Q550 487 467 487Q344 487 254 543Q163 599 113 706Q63 812 63 965Q63 1128 126 1244Q188 1359 304 1421Q421 1483 582 1483Q696 1483 796 1444Q895 1405 970 1324Q1045 1244 1088 1119Q1130 994 1130 821ZM592 1167Q523 1167 484 1120Q446 1073 446 969Q446 887 482 839Q518 791 588 791Q632 791 666 814Q699 838 718 874Q737 911 737 950Q737 989 728 1028Q720 1066 702 1098Q685 1129 658 1148Q630 1167 592 1167Z',
};

function buildDieShapeSvg(spec: DieSpec, stroke: string, strokeWidth: number, fill: string): string {
	return `<${spec.shapeTag} ${spec.shapeGeom} stroke="${stroke}" stroke-width="${strokeWidth}" fill="${fill}" stroke-linejoin="round"/>`;
}

function buildDieTextSvg(spec: DieSpec, s: number, textFill: string): string {
	const digits = String(s);
	if (/^\d+$/.test(digits)) {
		const scale = Number(spec.fontSize) / DIECON_UPM;
		const lsUnits = spec.letterSpacing ? parseFloat(spec.letterSpacing) * DIECON_UPM : 0;
		const totalUnits = digits.length * DIECON_DIGIT_ADV + Math.max(0, digits.length - 1) * lsUnits;
		const startX = Number(spec.x) - (totalUnits * scale) / 2;
		const scaleStr = scale.toFixed(6);
		let paths = '';
		for (let i = 0; i < digits.length; i++) {
			const d = DIECON_DIGIT_PATHS[digits[i]];
			const gx = (startX + i * (DIECON_DIGIT_ADV + lsUnits) * scale).toFixed(3);
			paths += `<path d="${d}" transform="translate(${gx},${spec.y}) scale(${scaleStr},-${scaleStr})"/>`;
		}
		return `<g class="diecon-numeral" aria-hidden="true" fill="${textFill}" stroke="none">${paths}</g>`;
	}
	const ls = spec.letterSpacing ? ` letter-spacing="${spec.letterSpacing}"` : '';
	return `<text aria-hidden="true" x="${spec.x}" y="${spec.y}" text-anchor="middle" font-size="${spec.fontSize}" font-weight="800"${ls} font-family="${DIECON_FONT_FAMILY}" fill="${textFill}" stroke="none">${s}</text>`;
}

function resolveDieconPaint(dieValue: number, isFilled: boolean, extraClass: string, diceConfig?: DiceConfig | null) {
	const rawS = Number(dieValue);
	const s = Number.isFinite(rawS) && rawS > 0 ? rawS : 8;
	const filledClass = isFilled ? 'diecon-filled' : 'diecon-unfilled';
	const safeExtra = sanitizeDieconClass(extraClass);
	const cfg =
		diceConfig !== undefined
			? diceConfig
			: typeof window !== 'undefined'
				? (window as Window & { __characterCurioActiveDiceConfig?: DiceConfig | null }).__characterCurioActiveDiceConfig
				: null;
	const isCustom = Boolean(cfg && cfg.style === 'custom');
	const cls = `diecon diecon-d${s} ${filledClass}${isCustom ? ' diecon-custom' : ''}${safeExtra ? ' ' + safeExtra : ''}`;

	let fill = isFilled ? 'currentColor' : 'none';
	let stroke = 'currentColor';
	let textFill = isFilled ? '#ffffff' : 'currentColor';
	let strokeWidth = 1.5;
	let defs = '';
	let fillCachePart = fill;

	if (isCustom && cfg) {
		const rawWidth = Number(cfg.borderWidth);
		strokeWidth = Math.min(3.5, Math.max(0.5, Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 1.5));
		if (isFilled) {
			stroke = sanitizeSvgPaint(cfg.borderColor, '#000000');
			textFill = sanitizeSvgPaint(cfg.numeralColor, '#ffffff');
			const bg1 = sanitizeSvgPaint(cfg.backgroundColor1 || cfg.background, '');
			const bg2 = sanitizeSvgPaint(cfg.backgroundColor2, '');
			if (cfg.backgroundType === 'gradient' && bg1 && bg2) {
				const rawAngle = Number(cfg.gradientAngle);
				const angle =
					cfg.gradientAngle !== undefined && cfg.gradientAngle !== null && Number.isFinite(rawAngle) ? rawAngle : 135;
				const gradKey = `${s}-${bg1}-${bg2}-${angle}`;
				let hash = 0;
				for (let i = 0; i < gradKey.length; i++) {
					hash = (hash << 5) - hash + gradKey.charCodeAt(i);
					hash |= 0;
				}
				const gradSlug = Math.abs(hash).toString(36);
				const gradId = `die-grad-${s}-${gradSlug}`;
				const rad = (angle - 90) * (Math.PI / 180);
				const x1 = Math.round(50 + Math.cos(rad + Math.PI) * 50);
				const y1 = Math.round(50 + Math.sin(rad + Math.PI) * 50);
				const x2 = Math.round(50 + Math.cos(rad) * 50);
				const y2 = Math.round(50 + Math.sin(rad) * 50);
				defs = `<defs><linearGradient id="${gradId}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>`;
				fill = `url(#${gradId})`;
				fillCachePart = `grad:${gradKey}`;
			} else {
				fill = sanitizeSvgPaint(cfg.backgroundColor1 || cfg.background, '#000000');
				fillCachePart = fill;
			}
		} else {
			// Unset / unfilled dice: must remain unfilled (transparent) and only show border outline + numeral
			fill = 'none';
			fillCachePart = 'none';
			const rawBorder =
				cfg.unfilledBorder && cfg.unfilledBorder !== 'none' ? cfg.unfilledBorder : cfg.borderColor || 'currentColor';
			stroke = sanitizeSvgPaint(rawBorder, 'currentColor');
			if (stroke.toLowerCase() === '#ffffff' || stroke.toLowerCase() === '#fff') {
				stroke = '#334155';
			}
			textFill = sanitizeSvgPaint(cfg.unfilledNumeral, stroke);
		}
	}

	const cacheKey = isCustom
		? `c|${s}|${isFilled ? 1 : 0}|${safeExtra}|${strokeWidth}|${stroke}|${textFill}|${fillCachePart}`
		: `d|${s}|${isFilled ? 1 : 0}|${safeExtra}`;

	return { s, cls, fill, stroke, textFill, strokeWidth, defs, cacheKey };
}

export const characterCurioFunctions = {
	cloneDeep: cloneDeep,
	VIEW_KEY: VIEW_KEY,
	getView: getView,
	ensureView: ensureView,
	resolveSetPillar: resolveSetPillar,
	getPillarLabel: getPillarLabel,
	resolveVisibility: resolveVisibility,
	nextVisibility: nextVisibility,
	isHiddenIn: isHiddenIn,

	// Layered-model helpers (TS pilot). Imported here so the TypeScript
	// toolchain compiles it into the bundle; consumers land during the UI pass.
	traitHelpers: traitHelpers,

	// Layered <-> render seam (UI pass).
	materializeCharacter: materializeCharacter,
	toLayeredEntity: toLayeredEntity,
	orderCharacterKeys: orderCharacterKeys,
	orderTemplateKeys: orderTemplateKeys,
	resolvePlotPoints: resolvePlotPoints,

	arraysMatch: function (a: unknown, b: unknown) {
		if (!Array.isArray(a) || !Array.isArray(b)) return false;
		if (a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			if (a[i] !== b[i]) return false;
		}
		return true;
	},

	generateUUID: function () {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c: string) {
			const r = (Math.random() * 16) | 0;
			const v = c === 'x' ? r : (r & 0x3) | 0x8;
			return v.toString(16);
		});
	},

	loadGoogleFont: function (fontName: string) {
		if (!fontName || typeof document === 'undefined') return;
		if (isSelfHostedFont(fontName)) return;
		const safeId = 'gfont-' + fontName.toLowerCase().replace(/[^a-z0-9]/g, '-');
		if (document.getElementById(safeId)) return;
		const link = document.createElement('link');
		link.id = safeId;
		link.rel = 'stylesheet';
		link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fontName)}:ital,wght@0,400;0,600;0,700;1,400&display=swap`;
		document.head.appendChild(link);
	},

	applyCustomFont: function (fontName: string, fontUrl: string): boolean {
		const name = sanitizeFontFamilyName(fontName);
		const parsed = parseExternalFontUrl(fontUrl);
		if (!name || !parsed || typeof document === 'undefined') return false;
		const safeId = customFontDomId(name);
		if (safeId === 'cfont-') return false;

		const existing = document.getElementById(safeId);
		const targetTag = parsed.kind === 'file' ? 'STYLE' : 'LINK';
		if (existing && existing.tagName !== targetTag) {
			existing.remove();
		}

		if (parsed.kind === 'file') {
			const safeCssUrl = parsed.url.replace(/[\\'()]/g, '\\$&');
			let style = document.getElementById(safeId) as HTMLStyleElement | null;
			if (!style) {
				style = document.createElement('style');
				style.id = safeId;
				document.head.appendChild(style);
			}
			style.textContent = `@font-face { font-family: '${name}'; src: url('${safeCssUrl}') format('${parsed.format}'); font-weight: 100 900; font-style: normal; font-display: swap; }`;
		} else {
			let link = document.getElementById(safeId) as HTMLLinkElement | null;
			if (!link) {
				link = document.createElement('link');
				link.id = safeId;
				link.rel = 'stylesheet';
				document.head.appendChild(link);
			}
			link.href = parsed.url;
		}
		return true;
	},

	removeCustomFont: function (fontName: string): void {
		if (!fontName || typeof document === 'undefined') return;
		const safeId = customFontDomId(fontName);
		if (safeId === 'cfont-') return;
		document.getElementById(safeId)?.remove();
	},

	renderDieconSVG: function (
		dieValue: number,
		isFilled = false,
		extraClass = '',
		diceConfig: DiceConfig | null = null,
	) {
		const paint = resolveDieconPaint(dieValue, isFilled, extraClass, diceConfig);
		const cached = DIECON_SVG_CACHE.get(paint.cacheKey);
		if (cached !== undefined) return cached;

		const spec = resolveDieSpec(paint.s);
		const shape = buildDieShapeSvg(spec, paint.stroke, paint.strokeWidth, paint.fill);
		const text = buildDieTextSvg(spec, paint.s, paint.textFill);
		const svg = `<svg role="img" aria-label="d${paint.s}" class="${paint.cls}" viewBox="0 0 24 24" width="1em" height="1em">${paint.defs}${shape}${text}</svg>`;
		return setBoundedDieconCache(DIECON_SVG_CACHE, paint.cacheKey, svg);
	},

	// Geometry-only die SVG for miniature icons: reuses the exact diecon polygon
	// shapes with aria-hidden="true" and no inner text node so screen readers
	// read only the surrounding HTML labels.
	renderDieGeometrySVG: function (dieValue: number, isFilled = false, extraClass = '') {
		const paint = resolveDieconPaint(dieValue, isFilled, extraClass, undefined);
		const cached = DIE_GEOM_SVG_CACHE.get(paint.cacheKey);
		if (cached !== undefined) return cached;

		const spec = resolveDieSpec(paint.s);
		const shape = buildDieShapeSvg(spec, paint.stroke, paint.strokeWidth, paint.fill);
		const svg = `<svg aria-hidden="true" class="${paint.cls}" viewBox="0 0 24 24" width="1em" height="1em">${paint.defs}${shape}</svg>`;
		return setBoundedDieconCache(DIE_GEOM_SVG_CACHE, paint.cacheKey, svg);
	},

	getTraitSetRatings: function (traitSet: TraitSet) {
		const custom = getView(traitSet);
		if (Array.isArray(custom?.ratingLadder) && custom.ratingLadder.length > 0) {
			return custom.ratingLadder.toSorted((a, b) => a - b);
		}
		return [4, 6, 8, 10, 12];
	},

	getSubtraitRatings: function (traitSet: TraitSet) {
		const custom = getView(traitSet);
		if (Array.isArray(custom?.subtraitRatingLadder) && custom.subtraitRatingLadder.length > 0) {
			return custom.subtraitRatingLadder.toSorted((a, b) => a - b);
		}
		return [4, 6, 8, 10, 12];
	},

	// Paired-slots convention: secondary slots floor at d6 on a standard
	// scale. Slot-indexed so sheet and editor share one rule instead of
	// the sheet keying off position and the editor name-sniffing BONUS.
	getSubtraitSlotRatings: function (traitSet: TraitSet, slot: number) {
		const ratings = this.getSubtraitRatings(traitSet);
		const v = getView(traitSet);
		const hasChildPart = Boolean(
			v?.parts && Object.keys(v.parts).some((k) => k.startsWith('child:') || k.startsWith('child_')),
		);
		const isPaired = v?.style?.body === 'paired-slots' || hasChildPart;
		if (isPaired && slot >= 1 && ratings.length === 5 && ratings[0] === 4) {
			return ratings.filter((size: number) => size >= 6);
		}
		return ratings;
	},

	// Structural check for whether a set's trait names are treated as fixed
	// system labels (printed on blank sheets). Data-driven via view.fixedNames
	// or multi-column / die-track / track-part / portrait-ring layouts.
	isFixedTraitNamesSet: function (traitSetArg: unknown): boolean {
		if (!traitSetArg || typeof traitSetArg !== 'object') return false;
		const v = getView(traitSetArg);
		if (v?.fixedNames) return true;
		const body = v?.style?.body;
		if (body === 'die-track' || body === 'portrait-ring') return true;
		if ((v?.traitColumns ?? 0) > 1) return true;
		if (this.hasTrackPart(traitSetArg)) return true;
		return false;
	},

	isPlayMutableSet: function (traitSetArg: unknown): boolean {
		if (!traitSetArg) return false;
		const view = getView(traitSetArg);
		return view?.playMutable === true;
	},

	setPlotPoints: function (char: { plotPoints?: number | null } | null | undefined, val: number | null) {
		if (!char) return;
		if (val === null || val === undefined) {
			char.plotPoints = null;
			return;
		}
		const n = Math.max(0, Math.floor(val));
		char.plotPoints = n;
	},

	hasTrackPart: function (traitSetArg: unknown): boolean {
		if (!traitSetArg) return false;
		const view = getView(traitSetArg);
		const parts = view?.parts;
		if (parts && typeof parts === 'object' && !Array.isArray(parts)) {
			if (parts.track) return true;
		}
		return false;
	},

	getTrackLabel: function (traitSetArg: unknown): string {
		if (!traitSetArg) return 'Track';
		const view = getView(traitSetArg);
		const labels = view?.labels;
		if (labels && typeof labels.track === 'string') return labels.track;
		return 'Track';
	},

	getTrackScale: function (traitSetArg: unknown): number[] {
		if (!traitSetArg || typeof traitSetArg !== 'object') return [4, 6, 8, 10, 12];
		const view = getView(traitSetArg);
		if (Array.isArray(view?.subtraitRatingLadder) && view.subtraitRatingLadder.length > 0) {
			return (view.subtraitRatingLadder as number[]).toSorted((a, b) => a - b);
		}
		const explicitLabel = typeof view?.labels?.track === 'string' ? view.labels.track.trim().toLowerCase() : '';
		const rawTraits = (traitSetArg as Record<string, unknown>).traits;
		const traits = Array.isArray(rawTraits)
			? rawTraits
			: rawTraits && typeof rawTraits === 'object'
				? Object.values(rawTraits as Record<string, unknown>)
				: [];
		let firstAnyRange: number[] | null = null;
		for (const tr of traits) {
			if (!tr || typeof tr !== 'object') continue;
			const rawSubs = (tr as Record<string, unknown>).traits;
			const subs = Array.isArray(rawSubs)
				? rawSubs
				: rawSubs && typeof rawSubs === 'object'
					? Object.entries(rawSubs as Record<string, unknown>).map(([k, v]) => {
							const vr = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
							return { ...vr, name: vr.name || k };
						})
					: [];
			for (const st of subs) {
				if (!st || typeof st !== 'object') continue;
				const r = resolveRating(st, [tr, traitSetArg]);
				if (!r || r.type === 'Pip' || resolvePpDelta(st) !== 0 || getView(st)?.part === 'block') continue;
				if (Array.isArray(r.range) && r.range.length) {
					if (!firstAnyRange) firstAnyRange = r.range.slice();
					const stRec = st as Record<string, unknown>;
					const stKey = String(stRec.noun || stRec.name || '')
						.trim()
						.toLowerCase();
					if (explicitLabel && stKey === explicitLabel) {
						return r.range.slice();
					}
				}
			}
		}
		return firstAnyRange || [4, 6, 8, 10, 12];
	},

	// Lowercase child nouns claimed by explicit `child:<Noun>` part cells on a set.
	childPartClaimedNouns: function (traitSetArg: unknown): Set<string> {
		const out = new Set<string>();
		const parts = getView(traitSetArg)?.parts;
		if (!parts || typeof parts !== 'object' || Array.isArray(parts)) return out;
		for (const key of Object.keys(parts)) {
			if (key.startsWith('child:')) {
				const partsSeg = key.split(':');
				const noun = partsSeg[1]?.trim().toLowerCase();
				if (noun) out.add(noun);
			} else if (key.startsWith('child_')) {
				const noun = key
					.slice('child_'.length)
					.replace(/_(rating|label)$/, '')
					.trim()
					.toLowerCase();
				if (noun) out.add(noun);
			}
		}
		return out;
	},

	// Resolve the track-companion child trait for a parent trait when a set
	// uses `parts.track` or specifies `view.labels.track`.
	getTrackCompanion: function (traitSetArg: unknown, trait: unknown): Trait | undefined {
		if (!trait || typeof trait !== 'object') return undefined;
		const traitTraits = (trait as { traits?: Trait[] }).traits;
		if (!Array.isArray(traitTraits)) return undefined;
		const explicitPart = traitTraits.find((c) => c && typeof c === 'object' && getView(c)?.part === 'track');
		if (explicitPart) return explicitPart;
		const view = getView(traitSetArg);
		const explicitLabel = typeof view?.labels?.track === 'string' ? view.labels.track.trim().toLowerCase() : '';
		if (explicitLabel) {
			const exact = traitTraits.find((c) => {
				if (!c || typeof c !== 'object') return false;
				const rec = c as Record<string, unknown>;
				const key = String(rec.noun || rec.name || '')
					.trim()
					.toLowerCase();
				return key === explicitLabel;
			});
			if (exact) return exact;
		}
		if (!this.hasTrackPart(traitSetArg)) return undefined;
		return traitTraits.find((c) => {
			if (!c || typeof c !== 'object') return false;
			if (getView(c)?.part === 'block' || resolvePpDelta(c) !== 0) return false;
			const r = resolveRating(c, [trait, traitSetArg]);
			return Boolean(r && r.type === 'Die' && Array.isArray(r.range));
		});
	},

	isTrackCompanion: function (traitSetArg: unknown, child: unknown, trait: unknown): boolean {
		return Boolean(child && trait && this.getTrackCompanion(traitSetArg, trait) === child);
	},

	// Direct child traits rendered as rule/SFX/limit bullets inside `block`:
	// unrated children, PP-delta modifiers, or children marked `view.part === 'block'`,
	// excluding track companions and nouns claimed by dedicated `child:<Noun>` cells.
	blockChildren: function (node: unknown, traitSetArg?: unknown): Trait[] {
		const subs = node && typeof node === 'object' ? (node as { traits?: Trait[] }).traits : undefined;
		if (!Array.isArray(subs)) return [];
		const comp = traitSetArg ? this.getTrackCompanion(traitSetArg, node) : undefined;
		const claimed = traitSetArg ? this.childPartClaimedNouns(traitSetArg) : new Set<string>();
		return subs.filter((c) => {
			if (!c || typeof c !== 'object') return false;
			if (c === comp) return false;
			if (getView(c)?.part === 'block') return true;
			const rec = c as Record<string, unknown>;
			const cname = String(rec.noun || rec.name || '')
				.trim()
				.toLowerCase();
			if (cname && claimed.has(cname)) return false;
			const r = resolveRating(c, traitSetArg ? [node, traitSetArg] : [node]);
			return !r || resolvePpDelta(c) !== 0;
		});
	},

	// Direct child traits rendered as rated subtraits (Die/Dice/Counter, excluding
	// Pip children, PP-delta modifiers, track companions, block children, and
	// nouns claimed by dedicated `child:<Noun>` cells).
	ratedSubtraits: function (node: unknown, traitSetArg?: unknown): Trait[] {
		const subs = node && typeof node === 'object' ? (node as { traits?: Trait[] }).traits : undefined;
		if (!Array.isArray(subs)) return [];
		const comp = traitSetArg ? this.getTrackCompanion(traitSetArg, node) : undefined;
		const claimed = traitSetArg ? this.childPartClaimedNouns(traitSetArg) : new Set<string>();
		return subs.filter((c) => {
			if (!c || typeof c !== 'object') return false;
			if (c === comp) return false;
			if (getView(c)?.part === 'block') return false;
			if (resolvePpDelta(c) !== 0) return false;
			const rec = c as Record<string, unknown>;
			const cname = String(rec.noun || rec.name || '')
				.trim()
				.toLowerCase();
			if (cname && claimed.has(cname)) return false;
			const r = resolveRating(c, traitSetArg ? [node, traitSetArg] : [node]);
			return Boolean(r && r.type !== 'Pip');
		});
	},

	// Feature defaults seeded when a trait-set style is chosen.

	// Central registry of default labels for trait-set style regions.
	// Custom labels live in custom.characterCurio.labels under the same keys;
	// anything absent here (or unset there) renders as ''.
	defaultTraitSetLabels: {
		'subtrait-columns': { left: 'TRAIT', right: 'SUBTRAITS' },
		'three-column-table': { col1: 'ITEM', col2: 'TRIGGER', col3: 'DETAIL' },
		'dice-count': { rating: 'RATING', dice: '/ DICE' },
		'paired-slots': { slot0: 'LEFT', slot1: 'RIGHT' },
	} as Record<string, Record<string, string>>,

	labelDefaultForStyle: function (style: string | undefined, key: string) {
		const map = style ? this.defaultTraitSetLabels[style] : undefined;
		if (map && map[key] !== undefined) return map[key];
		if ((this.commonLabelDefaults as Record<string, string>)[key] !== undefined) {
			return (this.commonLabelDefaults as Record<string, string>)[key];
		}
		return '';
	},

	// Chrome words shared by every set body; settable via view.labels.*.
	commonLabelDefaults: {
		out: 'OUT',
	} as Record<string, string>,

	// The name block is the first trait set — see model.isNameSet.
	isNameSet: function (set: unknown) {
		return isNameSetModel(set);
	},

	// Read a name-set trait without creating anything (render path).
	getNameTrait: function (character: unknown, key: string): Trait | undefined {
		const sets =
			character && typeof character === 'object' && Array.isArray((character as { traitSets?: TraitSet[] }).traitSets)
				? (character as { traitSets: TraitSet[] }).traitSets
				: [];
		const set = sets.find((s) => isNameSetModel(s));
		if (!set || !Array.isArray(set.traits)) return undefined;
		return set.traits.find((t) => t && typeof t === 'object' && t.name === key);
	},

	// Resolve a name-set trait for editing, creating the set and trait
	// when absent. Values stay on the
	// character fields; only label/hidden live here. Created traits hide
	// only where the style renders no zone for them (game/PP/notes in
	// sheet layout); shown is absence, never a stored word.
	ensureNameTrait: function (character: { traitSets?: TraitSet[] } | null | undefined, key: string): Trait | null {
		if (!character || !Array.isArray(character.traitSets)) return null;
		let set = character.traitSets.find((s) => isNameSetModel(s));
		if (!set) {
			set = { id: 'name', name: 'Name', traits: [] };
			character.traitSets.unshift(set);
		}
		if (!Array.isArray(set.traits)) set.traits = [];
		let trait = set.traits.find((t) => t && typeof t === 'object' && t.name === key);
		if (!trait) {
			trait = { name: key };
			set.traits.push(trait);
		}
		return trait;
	},

	getTraitDice: function (trait: Trait, fallbacks?: Array<unknown>) {
		if (!trait) return [];
		const rating = resolveRating(trait, fallbacks);
		if (rating) return ratingDice(rating);
		return [];
	},

	setTraitDice: function (trait: Trait, diceArray: number[]) {
		if (!trait) return;
		setRatingDice(trait, diceArray);
	},

	renderDate(timestamp: string | number | Date) {
		let date = new Date(timestamp);
		return date.toLocaleString();
	},

	renderText: function (text: unknown) {
		if (!text || typeof text !== 'string') return '';
		return this.renderInlineMarkdown(text).replace(/\n/g, '<br>');
	},
	escapeHtml: function (text: unknown) {
		if (text === null || text === undefined) return '';
		return String(text)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	},

	// Only these URL schemes are safe to render (links and images).
	// Scheme-less URLs (relative paths, fragments) cannot execute script
	// and are always allowed here.
	isSafeUrl: function (url: unknown, allowDataImage: boolean) {
		if (!url || typeof url !== 'string') return false;
		// Browsers strip ASCII tab/newline from URLs before parsing, so an
		// attacker could smuggle a scheme past a naive check. Strip first.
		const clean = url.replace(/[\t\n\r]/g, '').trim();
		if (!clean.length) return false;
		const scheme = clean.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
		if (!scheme) return true;
		const s = scheme[1].toLowerCase();
		if (s === 'http' || s === 'https' || s === 'mailto') return true;
		if (allowDataImage && s === 'data' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml|bmp|avif);base64,/i.test(clean))
			return true;
		if (allowDataImage && s === 'blob') return true;
		return false;
	},

	// Returns a URL safe for CSS url(...) / background bindings, else ''.
	// On top of the scheme check this rejects whitespace, quotes, parens
	// and angle brackets, which could otherwise break out of the url()
	// token (quoted or not) into arbitrary CSS.
	safeImageUrl: function (url: unknown) {
		if (!url || typeof url !== 'string') return '';
		const clean = url.trim();
		if (!clean.length || /[\s'"()\\<>`]/.test(clean)) return '';
		return this.isSafeUrl(clean, true) ? clean : '';
	},

	// Returns a URL safe for external <a :href> links (http/https/mailto), else ''.
	safeLinkUrl: function (url: unknown) {
		if (!url || typeof url !== 'string') return '';
		const clean = url.replace(/[\t\n\r]/g, '').trim();
		return clean.length && this.isSafeUrl(clean, false) ? clean : '';
	},

	// Downscales an uploaded image to a data URL (caps localStorage/IDB bloat).
	processImageFile: function (file: File, maxDimension: number, quality: number): Promise<string> {
		maxDimension = maxDimension || 1024;
		quality = quality === undefined || quality === null ? 0.85 : quality;
		return new Promise((resolve, reject) => {
			if (!file) return reject(new Error('No file provided.'));
			if (file.type && file.type.indexOf('image/') !== 0) {
				return reject(new Error('That file is not an image.'));
			}
			if (file.size > 8 * 1024 * 1024) {
				return reject(new Error('Image is larger than 8 MB.'));
			}
			const reader = new FileReader();
			reader.onerror = () => reject(new Error('Could not read that file.'));
			reader.onload = () => {
				const img = new Image();
				img.onerror = () => reject(new Error('Could not decode that image.'));
				img.onload = () => {
					try {
						let w = img.naturalWidth || img.width;
						let h = img.naturalHeight || img.height;
						const scale = Math.min(1, maxDimension / Math.max(w, h, 1));
						w = Math.max(1, Math.round(w * scale));
						h = Math.max(1, Math.round(h * scale));
						const canvas = document.createElement('canvas');
						canvas.width = w;
						canvas.height = h;
						canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
						resolve(canvas.toDataURL('image/jpeg', quality));
					} catch (e) {
						reject(e);
					}
				};
				img.src = reader.result as string;
			};
			reader.readAsDataURL(file);
		});
	},

	INVALID_FILE_MESSAGE:
		'Unsupported or invalid Character Curio JSON file. Please choose a valid current-format (0.2) curiosity or template JSON file.',

	// Positive structural validation for imported current-format (0.2) JSON files.
	isValidCurrentCharacter: function (data: unknown): boolean {
		if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
		const root = data as Record<string, unknown>;
		const inner =
			typeof root.id !== 'string' && root.data && typeof root.data === 'object' && !Array.isArray(root.data)
				? (root.data as Record<string, unknown>)
				: root;
		const allowedBodies = new Set([
			'curiosity',
			'default',
			'dice-count',
			'die-rows',
			'die-track',
			'image',
			'list',
			'name',
			'pill-grid',
			'pips',
			'pool-rows',
			'portrait-ring',
			'subtrait-columns',
			'two-columns-compact',
			'two-columns-detailed',
		]);
		const target =
			inner.character && typeof inner.character === 'object' && !Array.isArray(inner.character)
				? (inner.character as Record<string, unknown>)
				: inner;
		if (target.version === '0.1' || inner.version === '0.1') return false;
		if (typeof target.$schema === 'string' && target.$schema.includes('/0.1/')) return false;
		if (typeof inner.$schema === 'string' && inner.$schema.includes('/0.1/')) return false;
		for (const retiredKey of ['pronouns', 'player', 'game', 'nickname', 'notes', 'portrait']) {
			if (target[retiredKey] !== undefined) return false;
		}
		const sets = target.traitSets;
		if (sets !== undefined && sets !== null && !Array.isArray(sets)) return false;
		if (Array.isArray(sets)) {
			for (const ts of sets) {
				if (!ts || typeof ts !== 'object') return false;
				const body = getView(ts)?.style?.body;
				if (typeof body === 'string' && !allowedBodies.has(body)) return false;
			}
		}
		const layeredSets = target.sets;
		const hasLayeredSets = Boolean(layeredSets && typeof layeredSets === 'object' && !Array.isArray(layeredSets));
		if (layeredSets !== undefined && layeredSets !== null && !hasLayeredSets) return false;
		if (hasLayeredSets) {
			for (const ts of Object.values(layeredSets as Record<string, unknown>)) {
				if (ts === null) continue;
				if (!ts || typeof ts !== 'object' || Array.isArray(ts)) return false;
				const body = getView(ts)?.style?.body;
				if (typeof body === 'string' && !allowedBodies.has(body)) return false;
			}
		}
		return Boolean(
			(typeof inner.id === 'string' && inner.id.length > 0) ||
			typeof target.name === 'string' ||
			Array.isArray(sets) ||
			hasLayeredSets,
		);
	},

	// Minimal shape check + normalization for imported characters.
	// Also unwraps upstream envelopes such as { version: 2, data: {...} }:
	// the inner payload is imported as a NEW character (fresh UUID when the
	// inner payload has none, so it can never overwrite an existing entry
	// by accident). Unknown inner shapes are still safely defaulted below.
	sanitizeImportedCharacter: function (data: unknown): (Partial<Character> & Record<string, unknown>) | null {
		if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
		let inner = data as Record<string, unknown>;
		let unwrapped = false;
		if (
			(typeof inner.id !== 'string' || !inner.id.length) &&
			inner.data &&
			typeof inner.data === 'object' &&
			!Array.isArray(inner.data)
		) {
			inner = inner.data as Record<string, unknown>;
			unwrapped = true;
		}
		if (typeof inner.id !== 'string' || !inner.id.length) {
			const hasCharacterShape =
				typeof inner.name === 'string' ||
				Array.isArray(inner.traitSets) ||
				Boolean(inner.sets && typeof inner.sets === 'object' && !Array.isArray(inner.sets));
			if (!unwrapped && !hasCharacterShape) return null;
			inner = Object.assign({}, inner);
			inner.id = this.generateUUID();
		}
		const clean = cloneDeep(inner);
		// D5: import must not materialize defaults — missing lists/objects
		// inherit from the template at merge; the renderer treats absence
		// as empty. Only identity (set ids) is ensured below.
		// D8: no duplicate non-blank trait/subtrait names (ambiguous join).
		// Blank slots are positional and exempt.
		const dupes = (traits: unknown): boolean => {
			if (!Array.isArray(traits)) return false;
			const seen = new Set<string>();
			for (const tr of traits) {
				if (!tr || typeof tr !== 'object') continue;
				const rec = tr as { name?: unknown; traits?: unknown };
				if (typeof rec.name === 'string' && rec.name.length) {
					if (seen.has(rec.name)) return true;
					seen.add(rec.name);
				}
				if (dupes(rec.traits)) return true;
			}
			return false;
		};
		for (const ts of Array.isArray(clean.traitSets) ? clean.traitSets : []) {
			if (ts && typeof ts === 'object' && dupes((ts as { traits?: unknown }).traits)) return null;
		}
		this.ensureTraitSetIds(clean);
		return clean;
	},

	// ---------- Sheet template layer (layout/data split) ----------
	// A sheet template is a character-shaped blank (same shape as a
	// character: { id, title, ..., character: {...} }, exactly like the
	// template library entries). The character keeps the same shape but
	// sparse: any layout value it doesn't set resolves from its template
	// (sheet.template.id). Resolution materializes at load (merge) and
	// prunes at persist/export (strip), so the renderer reads full inline
	// layout untouched while stored/exported JSON stays hand-editable.
	// Template ids are static strings so imports dedupe instead of
	// duplicating. Join key between the two shapes: stable trait-set ids.

	TEMPLATE_FORMAT_VERSION: 1,

	TEMPLATE_SCHEMA_URL: 'https://characters.lynnjones.rocks/schema/0.2/sheet-template.schema.json',

	deepEqual: function (a: unknown, b: unknown) {
		if (a === b) return true;
		if (typeof a !== typeof b || a === null || b === null || a === undefined || b === undefined) return false;
		if (Array.isArray(a) !== Array.isArray(b)) return false;
		if (Array.isArray(a)) {
			const arrA = a,
				arrB = b as unknown[];
			if (arrA.length !== arrB.length) return false;
			for (let i = 0; i < arrA.length; i++) {
				if (!this.deepEqual(arrA[i], arrB[i])) return false;
			}
			return true;
		}
		if (typeof a === 'object') {
			const recA = a as Record<string, unknown>,
				recB = b as Record<string, unknown>;
			const ka = Object.keys(recA),
				kb = Object.keys(recB);
			if (ka.length !== kb.length) return false;
			for (const k of ka) {
				if (!Object.prototype.hasOwnProperty.call(recB, k) || !this.deepEqual(recA[k], recB[k])) return false;
			}
			return true;
		}
		return false;
	},

	slugifySetId: function (name: string, taken: Set<string>) {
		let base =
			String(name || '')
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-+|-+$/g, '')
				.slice(0, 40) || 'set';
		let id = base,
			i = 2;
		while (taken.has(id)) id = base + '-' + i++;
		taken.add(id);
		return id;
	},

	// App-local instance ids for traits/subtraits (D10): stable Vue :keys
	// and rename-proof preference keys. Stored at rest (IndexedDB), NEVER
	// exported (stripped with the layout deltas). Assigned at creation and
	// import; load fills gaps only — existing ids are never rewritten.
	// Structural mutators over loose character-like objects (defaults, drafts,
	// templates): generic over T so callers preserve their exact shape.
	assignLids: function <T>(character: T): T {
		if (!character || typeof character !== 'object') return character;
		const rec = character as Record<string, unknown>;
		const lid = () =>
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID()
				: 'lid-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
		const walk = (traits: Trait[] | undefined) => {
			if (!Array.isArray(traits)) return;
			traits.forEach((tr) => {
				if (!tr || typeof tr !== 'object') return;
				if (typeof tr._lid !== 'string' || !tr._lid.length) tr._lid = lid();
				walk(tr.traits);
			});
		};
		if (Array.isArray(rec.traitSets)) {
			rec.traitSets.forEach((ts: unknown) => {
				if (ts && typeof ts === 'object') walk((ts as { traits?: Trait[] }).traits);
			});
		}
		if (rec.curiosities && typeof rec.curiosities === 'object' && !Array.isArray(rec.curiosities)) {
			Object.values(rec.curiosities as Record<string, unknown>).forEach((sub) => {
				if (sub && typeof sub === 'object') this.assignLids(sub);
			});
		}
		return character;
	},

	// Strip app-local and forbidden-below-set keys for export: _lid
	// everywhere below set level, plus any stray trait-level `id` (D1).
	// Set-level ids are the stable join key and are always kept: the array
	// merge joins sets by id, and the layered materializer heals renames by
	// id (name is the address, id the identity — rename the name freely,
	// never the id).
	stripInternalIds: function (node: {
		traitSets?: TraitSet[];
		traits?: Trait[];
		curiosities?: Record<string, unknown> | null;
	}) {
		const walkTraits = (traits: Trait[] | undefined) => {
			if (!Array.isArray(traits)) return;
			traits.forEach((tr) => {
				if (!tr || typeof tr !== 'object') return;
				delete tr._lid;
				delete tr.id;
				walkTraits(tr.traits);
			});
		};
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node.traitSets)) {
			node.traitSets.forEach((ts) => {
				if (ts) walkTraits(ts.traits);
			});
		}
		if (Array.isArray(node.traits)) walkTraits(node.traits);
		if (node.curiosities && typeof node.curiosities === 'object' && !Array.isArray(node.curiosities)) {
			Object.values(node.curiosities).forEach((sub) => {
				if (sub && typeof sub === 'object') {
					this.stripInternalIds(
						sub as { traitSets?: TraitSet[]; traits?: Trait[]; curiosities?: Record<string, unknown> | null },
					);
				}
			});
		}
	},

	// Stable per-set ids are the join key between a character and its sheet
	// template. Slugs stay readable in raw JSON; uniqueness is per character.
	ensureTraitSetIds: function <T>(character: T): T {
		if (!character || typeof character !== 'object') return character;
		const rec = character as Record<string, unknown>;
		if (Array.isArray(rec.traitSets)) {
			// 'name' is reserved for the name block (identity fallback when a
			// stored set's view bag prunes away); never assign it elsewhere.
			const taken = new Set<string>(['name']);
			rec.traitSets.forEach((ts: unknown) => {
				if (ts && typeof ts === 'object') {
					const id = (ts as { id?: unknown }).id;
					if (typeof id === 'string' && id.length) taken.add(id);
				}
			});
			rec.traitSets.forEach((ts: unknown) => {
				if (ts && typeof ts === 'object') {
					const tsRec = ts as { id?: unknown; name?: unknown };
					if (typeof tsRec.id !== 'string' || !tsRec.id.length) {
						tsRec.id = this.isNameSet(tsRec) ? 'name' : this.slugifySetId(String(tsRec.name || ''), taken);
					}
				}
			});
		}
		if (rec.curiosities && typeof rec.curiosities === 'object' && !Array.isArray(rec.curiosities)) {
			Object.values(rec.curiosities as Record<string, unknown>).forEach((sub) => {
				if (sub && typeof sub === 'object') this.ensureTraitSetIds(sub);
			});
		}
		return character;
	},

	findLibraryTemplate: function (id: string): SheetTemplate | null {
		if (!id) return null;
		if (typeof characterCurioLibraryTemplates !== 'undefined' && Array.isArray(characterCurioLibraryTemplates)) {
			const found = characterCurioLibraryTemplates.find((t) => t.id === id);
			if (found) return found;
		}
		if (id === DREAMER_ARCHITECT_SHOWCASE.id) return DREAMER_ARCHITECT_SHOWCASE as unknown as SheetTemplate;
		return (SHOWCASE_TEMPLATES.find((t) => t.id === id) as unknown as SheetTemplate | undefined) || null;
	},

	// Resolve the template entry for a character: live store array first
	// (passed in by editors via $root), then the built-in library.
	resolveTemplateFor: function (character: Character, storeTemplates: SheetTemplate[] | null): SheetTemplate | null {
		const t = character && character.sheet && character.sheet.template;
		const id = t && typeof t === 'object' ? t.id : null;
		if (!id) return null;
		const ver = (t && typeof t === 'object' && t.version) || null;
		if (Array.isArray(storeTemplates)) {
			const pool = storeTemplates.filter((x) => x && x.id === id);
			if (pool.length) {
				if (ver) {
					const exact = pool.find((x) => (x.version || 1) === ver);
					if (exact) return exact;
				}
				pool.sort((a, b) => Number(b.version || 1) - Number(a.version || 1));
				return pool[0];
			}
		}
		return this.findLibraryTemplate(id);
	},

	templateSetById: function (templateEntry: SheetTemplate | null, setId: string): TraitSet | null {
		const ch = this.findTemplateCharacter(templateEntry);
		if (!ch || !Array.isArray(ch.traitSets)) return null;
		return ch.traitSets.find((ts) => ts && ts.id === setId) || null;
	},

	// D19 removal core: drop the trait from the live sheet and remember its
	// name on the parent set's removedTraits (no confirmation — explicit and
	// reversible via restore). Returns true when a template-inherited trait
	// was removed (plain deletes return false and splice only).
	removeTraitFromSheet: function (
		character: Character,
		templateEntry: SheetTemplate | null,
		s: number,
		t: number,
	): boolean {
		const ts = character && character.traitSets ? character.traitSets[s] : null;
		const tr = ts && Array.isArray(ts.traits) ? ts.traits[t] : null;
		if (!tr) return false;
		let inherited = false;
		if (tr.name && templateEntry && ts && ts.id) {
			const base = this.templateSetById(templateEntry, ts.id);
			inherited = Boolean(base && Array.isArray(base.traits) && base.traits.some((b) => b && b.name === tr.name));
			if (inherited) {
				if (!Array.isArray(ts.removedTraits)) ts.removedTraits = [];
				if (!ts.removedTraits.includes(tr.name)) ts.removedTraits.push(tr.name);
			}
		}
		ts!.traits.splice(t, 1);
		return inherited;
	},

	// Subtrait removal: same, against the parent trait's removedTraits.
	removeSubtraitFromSheet: function (
		character: Character,
		templateEntry: SheetTemplate | null,
		s: number,
		t: number,
		u: number,
	): boolean {
		const ts = character && character.traitSets ? character.traitSets[s] : null;
		const tr = ts && Array.isArray(ts.traits) ? ts.traits[t] : null;
		const st = tr && Array.isArray(tr.traits) ? tr.traits[u] : null;
		if (!st) return false;
		let inherited = false;
		if (st.name && templateEntry && ts && ts.id && tr && tr.name) {
			const base = this.templateSetById(templateEntry, ts.id);
			const btr = base && Array.isArray(base.traits) ? base.traits.find((b) => b && b.name === tr.name) : null;
			inherited = Boolean(btr && Array.isArray(btr.traits) && btr.traits.some((b) => b && b.name === st.name));
			if (inherited) {
				if (!Array.isArray(tr.removedTraits)) tr.removedTraits = [];
				if (!tr.removedTraits.includes(st.name)) tr.removedTraits.push(st.name);
			}
		}
		tr!.traits!.splice(u, 1);
		return inherited;
	},

	// Template traits (by name) not currently on the live sheet, including
	// removed ones — the restore menu (D19). Editor maintains the invariant:
	// restoring clears the name from removedTraits (D6).
	restorableTraits: function (character: Character, templateEntry: SheetTemplate | null, s: number): string[] {
		const ts = character && character.traitSets ? character.traitSets[s] : null;
		if (!ts) return [];
		const base = ts.id && templateEntry ? this.templateSetById(templateEntry, ts.id) : null;
		if (!base || !Array.isArray(base.traits)) return [];
		const live = new Set(
			(Array.isArray(ts.traits) ? ts.traits : [])
				.filter((x) => x && typeof x.name === 'string' && x.name.length)
				.map((x) => x.name),
		);
		return base.traits
			.filter((b) => b && typeof b.name === 'string' && b.name.length && !live.has(b.name))
			.map((b) => b.name);
	},

	restoreTraitOnSheet: function (
		character: Character,
		templateEntry: SheetTemplate | null,
		s: number,
		name: string,
	): boolean {
		const ts = character && character.traitSets ? character.traitSets[s] : null;
		if (!ts || !name) return false;
		if (Array.isArray(ts.removedTraits)) {
			ts.removedTraits = ts.removedTraits.filter((n) => n !== name);
		}
		if (!Array.isArray(ts.traits)) ts.traits = [];
		if (ts.traits.some((x) => x && x.name === name)) return true;
		const base = ts.id && templateEntry ? this.templateSetById(templateEntry, ts.id) : null;
		const btrait = base && Array.isArray(base.traits) ? base.traits.find((b) => b && b.name === name) : null;
		if (btrait) {
			const clone = cloneDeep(btrait);
			delete clone._lid;
			delete clone.id;
			ts.traits.push(clone);
			this.assignLids(character);
			return true;
		}
		return false;
	},

	// Set-level removal analog (brief: removedSets similarly needed).
	// Template-derived sets are remembered by id; custom sets just splice.
	removeTraitSetFromSheet: function (character: Character, templateEntry: SheetTemplate | null, s: number): boolean {
		const ts = character && character.traitSets ? character.traitSets[s] : null;
		if (!ts || this.isNameSet(ts)) return false;
		let inherited = false;
		if (ts.id && templateEntry) {
			inherited = Boolean(this.templateSetById(templateEntry, ts.id));
			if (inherited) {
				if (!Array.isArray(character.removedSets)) character.removedSets = [];
				if (!character.removedSets.includes(ts.id)) character.removedSets.push(ts.id);
			}
		}
		character.traitSets.splice(s, 1);
		return inherited;
	},

	// A standalone template file/entry: same shape as the built-in
	// library ({ id (static), title, ..., character: {...} }).
	isSheetTemplateFile: function (data: unknown): boolean {
		const d = data as Record<string, unknown> | null;
		const ch =
			d && typeof d === 'object' && !Array.isArray(d) && d.character && typeof d.character === 'object'
				? (d.character as Record<string, unknown>)
				: null;
		return Boolean(
			d &&
			typeof d.id === 'string' &&
			(d.id as string).length &&
			ch &&
			(Array.isArray(ch.traitSets) || Boolean(ch.sets && typeof ch.sets === 'object' && !Array.isArray(ch.sets))),
		);
	},

	findTemplateCharacter: function (templateEntry: SheetTemplate | null): Character | null {
		const raw = templateEntry && templateEntry.character ? templateEntry.character : null;
		if (!raw || typeof raw !== 'object') return null;
		if (Array.isArray(raw.traitSets) && raw.traitSets.length > 0) return raw;
		const layeredSets = (raw as { sets?: unknown }).sets;
		if (layeredSets && typeof layeredSets === 'object' && !Array.isArray(layeredSets)) {
			const materialized = this.materializeCharacter(raw as unknown as Record<string, unknown>, null) as Character;
			this.ensureTraitSetIds(materialized);
			return materialized;
		}
		return raw;
	},

	// Preference export/import (brief D18): arrangement travels in the file
	// in name-keyed form (stable across _lid regeneration); live prefs stay
	// _lid-keyed. Blank slots export as '' and resolve positionally.
	prefsForExport: function (prefsEntry: CharacterPrefs | null, character: Character): CharacterPrefs | null {
		if (!prefsEntry || typeof prefsEntry !== 'object') return null;
		const out: CharacterPrefs = {};
		if (Array.isArray(prefsEntry.setOrder) && prefsEntry.setOrder.length) {
			out.setOrder = prefsEntry.setOrder.slice();
		}
		if (prefsEntry.traitOrders && typeof prefsEntry.traitOrders === 'object') {
			const bySet: Record<string, string[]> = {};
			(character && Array.isArray(character.traitSets) ? character.traitSets : []).forEach((ts) => {
				if (!ts || !ts.id || !Array.isArray(ts.traits)) return;
				const lids = prefsEntry.traitOrders![ts.id];
				if (!Array.isArray(lids) || !lids.length) return;
				const byLid = new Map<string, Trait>();
				ts.traits.forEach((tr) => {
					if (tr && tr._lid && !byLid.has(tr._lid)) byLid.set(tr._lid, tr);
				});
				const names: string[] = [];
				lids.forEach((lid) => {
					const tr = byLid.get(lid);
					if (tr) names.push(typeof tr.name === 'string' ? tr.name : '');
				});
				if (names.length) bySet[ts.id] = names;
			});
			if (Object.keys(bySet).length) out.traitOrders = bySet;
		}
		if (prefsEntry.declinedTemplateVersions && typeof prefsEntry.declinedTemplateVersions === 'object') {
			out.declinedTemplateVersions = cloneDeep(prefsEntry.declinedTemplateVersions);
		}
		return Object.keys(out).length ? out : null;
	},

	// Convert file (name-keyed) prefs back to live (_lid-keyed) form against
	// a merged character. Unresolvable entries are dropped (D12 limits).
	prefsFromImport: function (filePrefs: CharacterPrefs | null, character: Character): CharacterPrefs | null {
		if (!filePrefs || typeof filePrefs !== 'object') return null;
		const out: CharacterPrefs = {};
		if (Array.isArray(filePrefs.setOrder) && filePrefs.setOrder.length) {
			out.setOrder = filePrefs.setOrder.filter((x) => typeof x === 'string');
		}
		if (filePrefs.traitOrders && typeof filePrefs.traitOrders === 'object') {
			out.traitOrders = {};
			(character && Array.isArray(character.traitSets) ? character.traitSets : []).forEach((ts) => {
				if (!ts || !ts.id || !Array.isArray(ts.traits)) return;
				const names = filePrefs.traitOrders![ts.id];
				if (!Array.isArray(names) || !names.length) return;
				const pool = ts.traits.slice();
				const take = (pred: (t: Trait) => boolean): Trait | null => {
					for (let i = 0; i < pool.length; i++) {
						if (pred(pool[i])) return pool.splice(i, 1)[0];
					}
					return null;
				};
				const lids: string[] = [];
				names.forEach((nm) => {
					let tr: Trait | null = null;
					if (typeof nm === 'string' && nm.length) tr = take((t) => Boolean(t && t.name === nm && t._lid));
					else tr = take((t) => Boolean(t && !(typeof t.name === 'string' && t.name.length) && t._lid));
					if (tr && tr._lid) lids.push(tr._lid);
				});
				if (lids.length) out.traitOrders![ts.id] = lids;
			});
			if (!Object.keys(out.traitOrders).length) delete out.traitOrders;
		}
		if (filePrefs.declinedTemplateVersions && typeof filePrefs.declinedTemplateVersions === 'object') {
			out.declinedTemplateVersions = {};
			for (const k of Object.keys(filePrefs.declinedTemplateVersions)) {
				const v = filePrefs.declinedTemplateVersions[k];
				if (typeof v === 'number') {
					out.declinedTemplateVersions[k] = v;
				}
			}
			if (!Object.keys(out.declinedTemplateVersions).length) delete out.declinedTemplateVersions;
		}
		return Object.keys(out).length ? out : null;
	},

	isBlankName: function (name: unknown) {
		return !(typeof name === 'string' && name.length);
	},

	// Deep equality ignoring app-local _lid keys (internal ids live at rest
	// only and must never block delta pruning).
	deepEqualClean: function (a: unknown, b: unknown) {
		const strip = (v: unknown): unknown => {
			if (Array.isArray(v)) return v.map(strip);
			if (v && typeof v === 'object') {
				const rec = v as Record<string, unknown>;
				const o: Record<string, unknown> = {};
				for (const k of Object.keys(rec)) {
					if (k === '_lid') continue;
					o[k] = strip(rec[k]);
				}
				return o;
			}
			return v;
		};
		return this.deepEqual(strip(a), strip(b));
	},

	unionArrays: function (baseArr: unknown, overArr: unknown): unknown[] {
		if (!Array.isArray(overArr) || !overArr.length) return [];
		const out: unknown[] = [];
		const push = (v: unknown) => {
			if (!out.some((e) => this.deepEqualClean(e, v))) out.push(cloneDeep(v));
		};
		(Array.isArray(baseArr) ? baseArr : []).forEach(push);
		overArr.forEach(push);
		return out;
	},

	findTraitByName: function (list: unknown, name: unknown) {
		if (!Array.isArray(list) || this.isBlankName(name)) return -1;
		for (let j = 0; j < list.length; j++) {
			const o = list[j];
			if (o && typeof o === 'object' && o.name === name) return j;
		}
		return -1;
	},

	// Array merge for traits/subtraits (brief D4): join by name (template
	// order wins, overrides replace in place); blank slots join
	// positionally; character-only names append; template-only names are
	// inherited unless listed in removedNames. Rename unlinks by design
	// (old name reappears as inherited — D7).
	mergeTraitArrays: function (tBase: unknown, tOver: unknown, removedNames: unknown): unknown[] {
		const base = Array.isArray(tBase) ? tBase : [];
		const over = Array.isArray(tOver) ? tOver : [];
		if (!over.length && base.length) return []; // Present-but-empty clears.
		const rem = new Set<string>(
			(Array.isArray(removedNames) ? removedNames : []).filter(
				(n): n is string => typeof n === 'string' && n.length > 0,
			),
		);
		const consumed = new Set<number>();
		const result: unknown[] = [];
		const mergeOne = (b: unknown, o: unknown) => {
			const c = cloneDeep(b);
			this.applyOverrides(c, o, false);
			return c;
		};
		// Blank slots fill positionally from index-aligned overrides (the
		// pruner preserves live shape, so sparse arrays stay index-aligned).
		// An override whose name matches a base trait elsewhere is left for
		// the name-join. Hand-compacted arrays (deleted stubs) reinterpret
		// positionally — documented; the pruner never emits that shape.
		for (let i = 0; i < base.length; i++) {
			const b = base[i];
			if (!b || typeof b !== 'object') {
				result.push(cloneDeep(b));
				continue;
			}
			const bName = (b as Record<string, unknown>).name;
			if (!this.isBlankName(bName) && typeof bName === 'string' && rem.has(bName)) continue; // D6 removal wins.
			let m = -1;
			if (!this.isBlankName(bName)) {
				for (let j = 0; j < over.length; j++) {
					if (consumed.has(j)) continue;
					const o = over[j];
					if (o && typeof o === 'object' && (o as Record<string, unknown>).name === bName) {
						m = j;
						break;
					}
				}
			} else if (i < over.length && !consumed.has(i)) {
				const o = over[i];
				if (o && typeof o === 'object') {
					const oName = (o as Record<string, unknown>).name;
					if (this.isBlankName(oName)) m = i;
					else if (this.findTraitByName(base, oName) === -1) m = i; // positional slot fill
				}
			}
			if (m >= 0) {
				consumed.add(m);
				result.push(mergeOne(b, over[m]));
			} else result.push(cloneDeep(b));
		}
		for (let j = 0; j < over.length; j++) {
			if (consumed.has(j)) continue;
			const o = over[j];
			if (!o || typeof o !== 'object') {
				result.push(cloneDeep(o));
				continue;
			}
			const oName = (o as Record<string, unknown>).name;
			if (!this.isBlankName(oName)) {
				if (this.findTraitByName(base, oName) === -1) result.push(cloneDeep(o));
			} else if (j >= base.length) {
				result.push(cloneDeep(o)); // genuinely extra blank slot
			}
		}
		return result;
	},

	// Set arrays join by stable id (D2). Template-only ids are inherited
	// (so template additions propagate); character-only ids append; ids in
	// removedSetIds stay deleted (set-level removal analog of D6).
	mergeSetArrays: function (bSets: unknown, oSets: unknown, removedSetIds: unknown): unknown[] {
		const base = Array.isArray(bSets) ? bSets : [];
		const over = Array.isArray(oSets) ? oSets : [];
		if (!over.length && base.length) return []; // Present-but-empty clears.
		const rem = new Set<string>(
			(Array.isArray(removedSetIds) ? removedSetIds : []).filter(
				(x): x is string => typeof x === 'string' && x.length > 0,
			),
		);
		const byId = new Map<string, number>();
		over.forEach((o: unknown, j: number) => {
			if (o && typeof o === 'object') {
				const id = (o as Record<string, unknown>).id;
				if (typeof id === 'string' && id.length && !byId.has(id)) byId.set(id, j);
			}
		});
		const consumed = new Set<number>();
		const result: unknown[] = [];
		for (const b of base) {
			if (!b || typeof b !== 'object') {
				result.push(cloneDeep(b));
				continue;
			}
			const bId = (b as Record<string, unknown>).id;
			if (typeof bId === 'string' && bId.length && rem.has(bId)) continue;
			const j = typeof bId === 'string' && bId.length && byId.has(bId) ? (byId.get(bId) ?? -1) : -1;
			if (j >= 0) {
				consumed.add(j);
				const c = cloneDeep(b);
				this.applyOverrides(c, over[j], false);
				result.push(c);
			} else {
				result.push(cloneDeep(b));
			}
		}
		over.forEach((o, j) => {
			if (!consumed.has(j)) result.push(cloneDeep(o));
		});
		return result;
	},

	// Three-state recursive merge (brief D3): absent inherits, null clears,
	// values win. Mutates base (callers pass a clone). The top-level
	// `sheet` link never participates (D9); removedTraits/removedSets are
	// character-local and replace wholesale (D6). The sheet guard is
	// root-only so a nested key literally named `sheet` (view.style.sheet)
	// still merges.
	applyOverrides: function <T>(base: T, over: unknown, isRoot?: boolean): T {
		if (!over || typeof over !== 'object' || Array.isArray(over)) return base;
		if (!base || typeof base !== 'object' || Array.isArray(base)) return base;
		const bRec = base as Record<string, unknown>;
		const oRec = over as Record<string, unknown>;
		// Removals apply even when the array itself is absent from the
		// overlay (fully pruned): a missing array with a removal list means
		// "everything except these", not "everything".
		if (
			!Array.isArray(oRec.traitSets) &&
			Array.isArray(oRec.removedSets) &&
			oRec.removedSets.length &&
			Array.isArray(bRec.traitSets)
		) {
			const remSets = oRec.removedSets;
			bRec.traitSets = bRec.traitSets.filter((ts: unknown) => {
				const id = ts && typeof ts === 'object' ? (ts as Record<string, unknown>).id : undefined;
				return !(id && remSets.includes(id));
			});
		}
		if (
			!Array.isArray(oRec.traits) &&
			Array.isArray(oRec.removedTraits) &&
			oRec.removedTraits.length &&
			Array.isArray(bRec.traits)
		) {
			const remTraits = oRec.removedTraits;
			bRec.traits = bRec.traits.filter((tr: unknown) => {
				const name = tr && typeof tr === 'object' ? (tr as Record<string, unknown>).name : undefined;
				return !(name && remTraits.includes(name));
			});
		}
		for (const key of Object.keys(oRec)) {
			if (key === 'sheet' && isRoot !== false) continue;
			const val = oRec[key];
			if (val === null) {
				bRec[key] = null;
				continue;
			}
			if (key === 'removedTraits' || key === 'removedSets') {
				bRec[key] = cloneDeep(val);
				continue;
			}
			const bval = bRec[key];
			if (key === 'traitSets' && Array.isArray(val) && Array.isArray(bval)) {
				bRec[key] = this.mergeSetArrays(bval, val, oRec.removedSets || []);
			} else if (key === 'traits' && Array.isArray(val) && Array.isArray(bval)) {
				bRec[key] = this.mergeTraitArrays(bval, val, oRec.removedTraits || []);
			} else if (key === 'tags' && Array.isArray(val) && Array.isArray(bval)) {
				bRec[key] = val.length ? this.unionArrays(bval, val) : [];
			} else if (
				val &&
				typeof val === 'object' &&
				!Array.isArray(val) &&
				bval &&
				typeof bval === 'object' &&
				!Array.isArray(bval)
			) {
				this.applyOverrides(bval, val, false);
			} else {
				bRec[key] = cloneDeep(val);
			}
		}
		return base;
	},

	// Full merge: character sparse overlay onto template base (brief merge
	// pseudocode). No template → character as-is (D9/D17). Live form keeps
	// a pinned { id, version } reference in sheet.template.
	mergeTemplateIntoCharacter: function (charData: unknown, templateEntry: unknown): Character {
		const base = this.findTemplateCharacter(templateEntry as SheetTemplate | null);
		if (!base) return cloneDeep(charData) as Character;
		const out = this.applyOverrides(cloneDeep(base), charData || {}) as Character;
		const charView = charData && typeof charData === 'object' ? (charData as Record<string, unknown>).view : undefined;
		const charHasListing = Boolean(
			charView &&
			typeof charView === 'object' &&
			!Array.isArray(charView) &&
			(charView as Record<string, unknown>).listing !== undefined,
		);
		if (!out.isTemplate && !charHasListing && out.view && typeof out.view === 'object' && !Array.isArray(out.view)) {
			delete out.view.listing;
		}
		const tmplRec =
			templateEntry && typeof templateEntry === 'object' ? (templateEntry as Record<string, unknown>) : null;
		if (tmplRec && typeof tmplRec.id === 'string' && tmplRec.id) {
			out.sheet = {
				template: {
					id: tmplRec.id,
					version: typeof tmplRec.version === 'number' ? tmplRec.version : 1,
				},
			};
		}
		this.ensureTraitSetIds(out);
		return out;
	},

	// Snapshot a character into a standalone template entry (static id
	// assigned once at creation, never regenerated). Same shape as the
	// template library so all tooling applies unchanged.
	extractSheetTemplate: function (
		character: Character,
		meta?: { id?: string; title?: string; version?: number } | null,
	): SheetTemplate {
		this.ensureTraitSetIds(character);
		const id = meta && meta.id ? String(meta.id) : 'custom-' + this.generateUUID().slice(0, 8);
		const snapshot = cloneDeep(character);
		delete snapshot.sheet;
		snapshot.isTemplate = true;
		snapshot.name = '';
		if (snapshot.view) {
			delete snapshot.view.nickname; // Character data, not layout.
		}
		if (snapshot.view && typeof snapshot.view === 'object' && !Array.isArray(snapshot.view)) {
			const rawListing = snapshot.view.listing;
			if (rawListing && typeof rawListing === 'object' && !Array.isArray(rawListing)) {
				const cleanListing: Record<string, string> = {};
				for (const [k, v] of Object.entries(rawListing)) {
					if (typeof v !== 'string') continue;
					const trimmed = v.trim();
					if (trimmed.length) cleanListing[k] = trimmed;
				}
				snapshot.view.listing = cleanListing as TemplateListing;
			}
		}
		if (meta && typeof meta.title === 'string' && meta.title.trim().length) {
			const metaTitle = meta.title.trim();
			const existingTitle = typeof snapshot.view?.listing?.title === 'string' ? snapshot.view.listing.title.trim() : '';
			if (!existingTitle && metaTitle !== getCuriosityGame(snapshot)) {
				const snapView = ensureView(snapshot);
				snapView.listing = { ...(snapView.listing || {}), title: metaTitle };
			}
		}
		if (snapshot.view?.listing && !hasTemplateListing(snapshot.view.listing)) {
			delete snapshot.view.listing;
		}
		// Templates must never carry removals or internal ids: removals are
		// character-local (they would otherwise infect every character) and
		// _lid is app-local bookkeeping. Blank slots (reserved print rows)
		// are structural and are always kept.
		const cleanNode = (node: unknown) => {
			if (Array.isArray(node)) {
				node.forEach(cleanNode);
				return;
			}
			if (!node || typeof node !== 'object') return;
			const rec = node as Record<string, unknown>;
			delete rec.removedTraits;
			delete rec.removedSets;
			delete rec._lid;
			if (Array.isArray(rec.traitSets)) rec.traitSets.forEach(cleanNode);
			if (Array.isArray(rec.traits)) rec.traits.forEach(cleanNode);
		};
		cleanNode(snapshot);
		this.pruneEmptyScaffolding(snapshot);
		return orderTemplateKeys({
			id: id,
			character: orderCharacterKeys(snapshot as unknown as Record<string, unknown>) as unknown as Character,
			updatedAt: new Date().toISOString(),
			version: meta && typeof meta.version === 'number' ? meta.version : this.TEMPLATE_FORMAT_VERSION,
			$schema: this.TEMPLATE_SCHEMA_URL,
		}) as SheetTemplate;
	},

	// Pruner: inverse of the merge. Drops every value deep-equal to the
	// template base (ignoring _lid), leaving sparse overrides. Explicit
	// nulls that differ are overrides and are KEPT. Join keys (set id,
	// trait/subtrait name) are always kept. removedTraits/removedSets and
	// the sheet link are character-local and never pruned. Blank traits
	// survive only where they hold alignment (leading/interior) — trailing
	// fully-inherited blanks are dropped.
	pruneValue: function (
		bval: unknown,
		oval: unknown,
		removed: unknown,
	): { drop: true } | { drop?: false; keep: unknown } {
		void removed;
		if (this.deepEqualClean(bval, oval)) return { drop: true };
		if (oval === null || oval === undefined) {
			return bval === null || bval === undefined ? { drop: true } : { keep: null };
		}
		if (
			oval &&
			typeof oval === 'object' &&
			!Array.isArray(oval) &&
			bval &&
			typeof bval === 'object' &&
			!Array.isArray(bval)
		) {
			const bRec = bval as Record<string, unknown>;
			const oRec = oval as Record<string, unknown>;
			const out: Record<string, unknown> = {};
			for (const k of Object.keys(oRec)) {
				if (k === 'sheet' || k === 'removedTraits' || k === 'removedSets' || k === 'id' || k === 'name') {
					out[k] = cloneDeep(oRec[k]);
					continue;
				}
				const oField = oRec[k];
				const bField = bRec[k];
				if (k === 'traitSets' && Array.isArray(oField) && Array.isArray(bField)) {
					const s = this.pruneSetArrays(bField, oField);
					if (s.length) out[k] = s;
					else if (oField.length === 0 && bField.length > 0) out[k] = [];
					// else: fully inherited → dropped (absent = inherit whole)
					continue;
				}
				if (k === 'traits' && Array.isArray(oField) && Array.isArray(bField)) {
					const t = this.pruneTraitArrays(bField, oField, oRec.removedTraits);
					if (t.length) out[k] = t;
					else if (oField.length === 0 && bField.length > 0) out[k] = [];
					continue;
				}
				if (k === 'tags' && Array.isArray(oField) && Array.isArray(bField)) {
					const kept = oField.filter((el) => !bField.some((be) => this.deepEqualClean(be, el)));
					if (kept.length) out[k] = kept;
					else if (oField.length === 0 && bField.length > 0) out[k] = [];
					continue;
				}
				const r = this.pruneValue(bField, oField, null);
				if (!r.drop) out[k] = r.keep;
			}
			if (!Object.keys(out).length) return { drop: true };
			if (Object.keys(out).every((kk) => kk === 'id' || kk === 'name')) {
				// Join keys + name alone still drop — unless the name moved. A
				// rename is display truth, not inheritance, and must survive.
				const bName = bRec.name;
				if (out.name !== undefined && bName !== undefined && out.name !== bName) return { keep: out };
				return { drop: true };
			}
			return { keep: out };
		}
		return { keep: cloneDeep(oval) };
	},

	pruneTraitArrays: function (bTraits: unknown, oTraits: unknown, removed: unknown): unknown[] {
		const base = Array.isArray(bTraits) ? bTraits : [];
		const over = Array.isArray(oTraits) ? oTraits : [];
		void removed;
		const sparse: unknown[] = [];
		const baseByName = new Map<string, Record<string, unknown>>();
		base.forEach((b: unknown) => {
			if (b && typeof b === 'object') {
				const bRec = b as Record<string, unknown>;
				if (!this.isBlankName(bRec.name) && typeof bRec.name === 'string' && !baseByName.has(bRec.name)) {
					baseByName.set(bRec.name, bRec);
				}
			}
		});
		over.forEach((o: unknown, i: number) => {
			if (!o || typeof o !== 'object') {
				sparse.push(cloneDeep(o));
				return;
			}
			const oRec = o as Record<string, unknown>;
			if (!this.isBlankName(oRec.name) && typeof oRec.name === 'string') {
				const b = baseByName.get(oRec.name);
				if (!b) {
					sparse.push(cloneDeep(oRec));
					return;
				} // char-only
				// Shape-preserving: fully-inherited named traits stay as
				// {name} stubs so live indices survive the round-trip.
				const r = this.pruneValue(b, oRec, null);
				const pruned = (r.drop ? { name: oRec.name } : r.keep) as Record<string, unknown>;
				pruned.name = oRec.name;
				sparse.push(pruned);
			} else {
				// Blank traits are positional print slots: always kept so
				// index alignment (and reserved print rows) survives the
				// round-trip. Fully-inherited ones prune to a bare stub.
				const baseAt = i < base.length ? base[i] : null;
				const b =
					baseAt && typeof baseAt === 'object' && this.isBlankName((baseAt as Record<string, unknown>).name)
						? baseAt
						: null;
				if (!b) {
					sparse.push(cloneDeep(oRec));
					return;
				} // extra blank slot
				const r = this.pruneValue(b, oRec, null);
				sparse.push(r.drop ? { name: typeof oRec.name === 'string' ? oRec.name : '' } : r.keep);
			}
		});
		return sparse;
	},

	pruneSetArrays: function (bSets: unknown, oSets: unknown): unknown[] {
		const base = Array.isArray(bSets) ? bSets : [];
		const over = Array.isArray(oSets) ? oSets : [];
		const baseById = new Map<string, Record<string, unknown>>();
		base.forEach((b: unknown) => {
			if (b && typeof b === 'object') {
				const bRec = b as Record<string, unknown>;
				if (typeof bRec.id === 'string' && bRec.id.length && !baseById.has(bRec.id)) {
					baseById.set(bRec.id, bRec);
				}
			}
		});
		const sparse: unknown[] = [];
		// Recursively bare = join keys + name-only stubs all the way down.
		// Fully-inherited subtrees drop entirely (absent = inherit whole).
		const bare = (t: unknown): boolean => {
			if (!t || typeof t !== 'object') return true;
			if (Array.isArray(t)) return t.every(bare);
			const tRec = t as Record<string, unknown>;
			return Object.keys(tRec).every((k) => {
				if (k === 'id' || k === 'name') return true;
				if (k === 'traits' && Array.isArray(tRec[k])) return (tRec[k] as unknown[]).every(bare);
				return false;
			});
		};
		const stubOnly = (p: unknown) => bare(p);
		over.forEach((o: unknown) => {
			if (!o || typeof o !== 'object') {
				sparse.push(cloneDeep(o));
				return;
			}
			const oRec = o as Record<string, unknown>;
			const b = typeof oRec.id === 'string' && oRec.id.length ? baseById.get(oRec.id) : null;
			if (!b) {
				sparse.push(cloneDeep(oRec));
				return;
			} // custom set: whole
			const r = this.pruneValue(b, oRec, null);
			const pruned = (r.drop ? { id: oRec.id } : r.keep) as Record<string, unknown>;
			pruned.id = oRec.id;
			// Fully-inherited sets (join keys + bare name stubs only) drop
			// entirely — absent means inherit whole. Arrangement order lives
			// in the preference layer, not here. A renamed set is never bare:
			// the name is display truth and must survive even with no other
			// overrides, or the rename silently vanishes on save.
			if (!stubOnly(pruned) || oRec.name !== b.name) sparse.push(pruned);
		});
		return sparse;
	},

	// Strip a (cloned) character to its sparse overlay against a template
	// entry's character base.
	stripCharacterToDeltas: function (character: unknown, templateEntry: unknown): Record<string, unknown> {
		const base = this.findTemplateCharacter(templateEntry as SheetTemplate | null);
		if (!base) return cloneDeep(character) as Record<string, unknown>;
		const r = this.pruneValue(base, cloneDeep(character), null);
		return (r.drop ? {} : r.keep) as Record<string, unknown>;
	},

	// Canonical file emit: drop empty custom/tags/traits/description
	// everywhere in a tree. Absence means no children / no description
	// (or inherit in a delta); explicit nulls clear inherited values and
	// are kept alongside join keys and name stubs.
	pruneEmptyScaffolding: function <T>(node: T): T {
		if (!node || typeof node !== 'object') return node;
		if (Array.isArray(node)) {
			node.forEach((el: unknown) => this.pruneEmptyScaffolding(el));
			return node;
		}
		const rec = node as Record<string, unknown>;
		if (
			rec.custom &&
			typeof rec.custom === 'object' &&
			!Array.isArray(rec.custom) &&
			!Object.keys(rec.custom as Record<string, unknown>).length
		) {
			delete rec.custom;
		}
		if (Array.isArray(rec.tags) && !rec.tags.length) delete rec.tags;
		if (rec.description === '') delete rec.description;
		if (Array.isArray(rec.traits)) {
			this.pruneEmptyScaffolding(rec.traits);
			if (!rec.traits.length) delete rec.traits;
		}
		Object.keys(rec).forEach((k: string) => {
			if (k !== 'traits' && rec[k] && typeof rec[k] === 'object') this.pruneEmptyScaffolding(rec[k]);
		});
		return node;
	},

	// Export form: sparse character (overrides only) + embedded full
	// template object, so the file is self-contained and hand-editable.
	// Without a resolvable template the character exports exactly as today.
	stripCharacterForExport: function (
		character: unknown,
		templateEntry: unknown,
	): Partial<Character> & Record<string, unknown> {
		const clean = this.stripCharacterToDeltas(character, templateEntry);
		this.stripInternalIds(
			clean as { traitSets?: TraitSet[]; traits?: Trait[]; curiosities?: Record<string, unknown> | null },
		);
		this.pruneEmptyScaffolding(clean);
		const tmplRec =
			templateEntry && typeof templateEntry === 'object' ? (templateEntry as Record<string, unknown>) : null;
		if (tmplRec && tmplRec.id) {
			clean.sheet = { template: cloneDeep(templateEntry) };
		}
		return orderCharacterKeys(clean);
	},

	renderInlineMarkdown: function (text: unknown): string {
		if (!text || typeof text !== 'string') return '';
		// Escape user HTML first: everything below re-adds only our own safe tags.
		let str = this.escapeHtml(text);
		// Dice tokens
		str = str.replace(/\bd(4|6|8)\b/gi, (_m: string, s: string) => this.renderDieconSVG(Number(s), false, '', null));
		str = str.replace(/\bd10\b/gi, () => this.renderDieconSVG(10, false, '', null));
		str = str.replace(/\bd12\b/gi, () => this.renderDieconSVG(12, false, '', null));
		// Plot points
		str = str.replace(/(^|\W)PP(\W|$)/g, '$1<span class="pp">PP</span>$2');
		// Bold: **text** or __text__
		str = str.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
		str = str.replace(/__(.*?)__/g, '<strong>$1</strong>');
		// Italic: *text* or _text_
		str = str.replace(/\*([^*]+)\*/g, '<em>$1</em>');
		str = str.replace(/_([^_]+)_/g, '<em>$1</em>');
		// Inline code: `code`
		str = str.replace(/`([^`]+)`/g, '<code>$1</code>');
		// Curiosity wiki-links: [[Curiosity Name]] or [[Curiosity ID|Display Label]]
		str = str.replace(/\[\[([^[\]|]+?)(?:\|([^[\]]+?))?\]\]/g, (_m: string, rawTarget: string, rawLabel?: string) => {
			const cleanTarget = String(rawTarget || '').trim();
			const cleanLabel = String(rawLabel || rawTarget || '').trim();
			if (!cleanTarget) return _m;
			return `<a href="#curio" class="curio-wikilink" data-curio-ref="${cleanTarget}"><i class="fas fa-lightbulb" aria-hidden="true"></i> ${cleanLabel}</a>`;
		});
		// Links: [label](url) — safe schemes only, otherwise plain label text.
		// Balanced-paren scanner so URLs containing (...) survive intact.
		str = this.renderMarkdownLinks(str);
		return str;
	},

	renderMarkdownLinks: function (str: string): string {
		let out = '';
		let i = 0;
		while (i < str.length) {
			const open = str.indexOf('[', i);
			if (open === -1) {
				out += str.slice(i);
				break;
			}
			const closeLabel = str.indexOf('](', open);
			if (closeLabel === -1) {
				out += str.slice(i);
				break;
			}
			let depth = 1;
			let j = closeLabel + 2;
			while (j < str.length && depth > 0) {
				if (str[j] === '(') depth++;
				else if (str[j] === ')') depth--;
				j++;
			}
			if (depth !== 0) {
				out += str.slice(i, closeLabel + 2);
				i = closeLabel + 2;
				continue;
			}
			const label = str.slice(open + 1, closeLabel);
			const url = str.slice(closeLabel + 2, j - 1);
			const clean = String(url)
				.trim()
				.replace(/&quot;/g, '"')
				.replace(/&#39;/g, "'");
			out += str.slice(i, open);
			out += this.isSafeUrl(clean, false)
				? '<a href="' + this.escapeHtml(clean) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>'
				: label;
			i = j;
		}
		return out;
	},

	renderMarkdown: function (text: unknown): string {
		if (!text || typeof text !== 'string') return '';
		let lines = text.split(/\r?\n/);
		let output = [];
		let inList = false;

		for (let i = 0; i < lines.length; i++) {
			let line = lines[i];
			let trimmed = line.trim();

			// List items
			let listMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
			if (listMatch) {
				if (!inList) {
					output.push('<ul>');
					inList = true;
				}
				output.push('<li>' + this.renderInlineMarkdown(listMatch[2]) + '</li>');
				continue;
			} else if (inList) {
				output.push('</ul>');
				inList = false;
			}

			// Headings
			if (/^###\s+/.test(trimmed)) {
				output.push('<h3>' + this.renderInlineMarkdown(trimmed.replace(/^###\s+/, '')) + '</h3>');
				continue;
			}
			if (/^##\s+/.test(trimmed)) {
				output.push('<h2>' + this.renderInlineMarkdown(trimmed.replace(/^##\s+/, '')) + '</h2>');
				continue;
			}
			if (/^#\s+/.test(trimmed)) {
				output.push('<h1>' + this.renderInlineMarkdown(trimmed.replace(/^#\s+/, '')) + '</h1>');
				continue;
			}

			// Blockquote
			if (/^>\s+/.test(trimmed)) {
				output.push('<blockquote>' + this.renderInlineMarkdown(trimmed.replace(/^>\s+/, '')) + '</blockquote>');
				continue;
			}

			// Empty line -> paragraph break
			if (!trimmed) {
				continue;
			}

			// Paragraph
			output.push('<p>' + this.renderInlineMarkdown(line) + '</p>');
		}

		if (inList) {
			output.push('</ul>');
		}

		return output.join('\n');
	},

	nextUniqueName: function (existingNames: Array<string | undefined | null>, base: string): string {
		const trimmedBase = String(base || '').trim() || 'Item';
		const used = new Set(
			(existingNames || [])
				.map((n) => (typeof n === 'string' ? n.trim().toLowerCase() : ''))
				.filter((n) => n.length > 0),
		);
		if (!used.has(trimmedBase.toLowerCase())) return trimmedBase;
		let idx = 2;
		while (used.has(`${trimmedBase} ${idx}`.toLowerCase())) {
			idx += 1;
		}
		return `${trimmedBase} ${idx}`;
	},

	defaultCharacter: {
		name: '',
		traitSets: [
			{
				id: 'name',
				name: 'Name',
				rating: {
					type: 'Die',
					value: [8],
				},
				traits: [],
			},
		],
		id: '',
		dateCreated: '',
		dateModified: '',
		dateTouched: '',
		version: '0.2',
		$schema: '../schema/0.2/curiosity.schema.json',
	},

	defaultTraitSet: {
		name: 'New Set',
		traits: [],
	},

	defaultTrait: {
		name: 'New Trait',
		rating: { type: 'Die', value: [6] },
	},

	// Built-in Set Presets (styled structural TraitSet templates for Play & Edit)
	characterCurioSetPresets: {
		pool: {
			id: 'pool',
			label: 'Dice Pool',
			blurb: 'Spendable dice pool.',
			preset: {
				name: 'Pool',
				noun: 'Pool',
				plural: 'Pools',
				description: '',
				pool: true,
				spendable: true,
				traits: [
					{
						name: '',
						description: '',
						traits: [],
						tags: [],
						rating: { type: 'Dice', value: [6, 6] },
					},
				],
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'top',
					parts: {
						name: { left: '0%', top: 0, width: '45%', height: 1, marker: 'T' },
						rating: { left: '45%', top: 0, width: '55%', height: 1, ratingType: 'Dice', range: [4, 6, 8, 10, 12] },
					},
					style: { header: 'default', body: 'default' },
				},
			},
		},
		'trait-track': {
			id: 'trait-track',
			label: 'Trait + Track',
			blurb: 'Rated slot paired with a steppable track.',
			preset: {
				name: 'Trait + Track',
				noun: 'Trait',
				plural: 'Traits',
				description: '',
				traits: [
					{
						name: '',
						description: '',
						traits: [],
						tags: [],
						rating: { type: 'Die', value: [8] },
					},
				],
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'top',
					outIndicator: true,
					ratingDisplay: 'rating',
					parts: {
						name: { left: '0%', top: 0, width: '65%', height: 1, marker: 'T' },
						rating: { left: '65%', top: 0, width: '35%', height: 1, ratingType: 'Die', range: [4, 6, 8, 10, 12] },
						trackLabel: { left: '0%', top: 1, width: '28%', height: 1, marker: 'L' },
						track: { left: '28%', top: 1, width: '72%', height: 1, ratingType: 'Die', range: [4, 6, 8, 10, 12] },
					},
					style: { header: 'default', body: 'default' },
				},
			},
		},
		'trait-list': {
			id: 'trait-list',
			label: 'Trait List',
			blurb: 'Open rated trait slots.',
			preset: {
				name: 'Traits',
				noun: 'Trait',
				plural: 'Traits',
				description: '',
				traits: [
					{
						name: '',
						description: '',
						traits: [],
						tags: [],
						rating: { type: 'Die', value: [8] },
					},
				],
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'top',
					outIndicator: true,
					ratingDisplay: 'rating',
					style: { header: 'default', body: 'default' },
				},
			},
		},
		'pip-track': {
			id: 'pip-track',
			label: 'Pip Track',
			blurb: 'Checkable pip bubbles with counter.',
			preset: {
				name: 'Track',
				noun: 'Pip',
				plural: 'Pips',
				description: '',
				rating: { type: 'Pip', value: [false, false, false, false, false] },
				traits: [],
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'top',
					style: { header: 'default', body: 'pips' },
				},
			},
		},
		'framed-ring': {
			id: 'framed-ring',
			label: 'Framed Ring',
			blurb: 'Radial ring with 6 open die slots.',
			preset: {
				name: 'Ring',
				noun: 'Slot',
				plural: 'Slots',
				description: '',
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'top',
					border: 'none',
					ratingDisplay: 'rating',
					frame: {
						shape: 'circle',
						array: 'ring',
						span: [0, 360],
						color: 'primary',
					},
					style: { header: 'default', body: 'default' },
				},
				traits: [
					{ name: '', rating: { type: 'Die', value: [8] } },
					{ name: '', rating: { type: 'Die', value: [8] } },
					{ name: '', rating: { type: 'Die', value: [8] } },
					{ name: '', rating: { type: 'Die', value: [8] } },
					{ name: '', rating: { type: 'Die', value: [8] } },
					{ name: '', rating: { type: 'Die', value: [8] } },
				],
			},
		},
		notes: {
			id: 'notes',
			label: 'Notes',
			blurb: 'Markdown scratchpad.',
			preset: {
				name: 'Notes',
				noun: 'Note',
				plural: 'Notes',
				description: '',
				traits: [],
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'top',
					notesMarkdown: true,
					style: { header: 'default', body: 'default' },
				},
			},
		},
		curiosity: {
			id: 'curiosity',
			label: 'Curiosity',
			blurb: 'Linked GMC, location, item, or branch.',
			preset: {
				name: 'Curiosity',
				noun: 'Curiosity',
				plural: 'Curiosities',
				description: '',
				ref: null,
				traits: [],
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'top',
					style: { header: 'default', body: 'curiosity' },
				},
			},
		},
		'divider-line': {
			id: 'divider-line',
			label: 'Divider Line',
			blurb: 'Horizontal rule.',
			preset: {
				name: '',
				noun: 'Divider',
				plural: 'Dividers',
				description: '',
				traits: [],
				tags: [],
				view: {
					visibility: 'play-only',
					playMutable: true,
					header: 'none',
					border: {
						shape: 'line',
						color: 'accent',
					},
					style: { header: 'none', body: 'default' },
				},
			},
		},
	} as Record<string, SetPresetEntry>,

	_customSetPresets: [] as SetPresetEntry[],
	_customSetPresetsListeners: new Set<(presets: SetPresetEntry[]) => void>(),

	derivePresetId: function (label: string): string {
		return String(label || '')
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
	},

	isBuiltInPresetCollision: function (labelOrId: string): boolean {
		const id = this.derivePresetId(labelOrId);
		if (!id) return false;
		if (this.characterCurioSetPresets && Object.prototype.hasOwnProperty.call(this.characterCurioSetPresets, id)) {
			return true;
		}
		for (const b of Object.values(this.characterCurioSetPresets || {})) {
			if (b.id === id || this.derivePresetId(b.label) === id) return true;
		}
		return false;
	},

	hasPresetCollision: function (labelOrId: string, ignoreCustomId?: string): boolean {
		const id = this.derivePresetId(labelOrId);
		if (!id) return false;
		if (this.isBuiltInPresetCollision(id)) return true;
		const ignored = ignoreCustomId ? this.derivePresetId(ignoreCustomId) : '';
		return this._customSetPresets.some((p) => {
			if (ignored && p.id === ignored) return false;
			return p.id === id || this.derivePresetId(p.label) === id;
		});
	},

	onCustomSetPresetsChange: function (listener: (presets: SetPresetEntry[]) => void): () => void {
		this._customSetPresetsListeners.add(listener);
		return () => {
			this._customSetPresetsListeners.delete(listener);
		};
	},

	_notifyCustomSetPresets: function (): void {
		if (!this._customSetPresetsListeners.size) return;
		const snapshot = this.getCustomSetPresets();
		for (const listener of [...this._customSetPresetsListeners]) {
			listener(cloneDeep(snapshot));
		}
	},

	_sanitizeCustomPresetPayload: function (traitSet: unknown): Record<string, unknown> | null {
		if (!traitSet || typeof traitSet !== 'object' || Array.isArray(traitSet)) return null;
		const cloned = cloneDeep(traitSet) as Record<string, unknown>;
		this.stripInternalIds(
			cloned as { traitSets?: TraitSet[]; traits?: Trait[]; curiosities?: Record<string, unknown> | null },
		);
		delete cloned.id;
		const v = ensureView(cloned);
		delete v.place;
		if (v.pillar === 'play') {
			delete v.pillar;
		}
		return cloned;
	},

	setCustomSetPresets: function (presets: unknown[], options?: { notify?: boolean }): SetPresetEntry[] {
		const next: SetPresetEntry[] = [];
		const seen = new Set<string>();
		for (const entry of Array.isArray(presets) ? presets : []) {
			if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
			const rec = entry as Record<string, unknown>;
			const rawLabel = typeof rec.label === 'string' ? rec.label.trim() : '';
			const rawId = typeof rec.id === 'string' && rec.id.trim().length ? rec.id : rawLabel;
			const id = this.derivePresetId(rawId);
			if (!id || !rawLabel.length || seen.has(id) || this.isBuiltInPresetCollision(id)) continue;
			const sanitized = this._sanitizeCustomPresetPayload(rec.preset);
			if (!sanitized) continue;
			seen.add(id);
			const rawBlurb = typeof rec.blurb === 'string' ? rec.blurb.trim() : '';
			next.push({
				id,
				label: rawLabel,
				...(rawBlurb.length ? { blurb: rawBlurb } : {}),
				preset: sanitized,
			});
		}
		this._customSetPresets = next;
		if (options?.notify !== false) {
			this._notifyCustomSetPresets();
		}
		return this.getCustomSetPresets();
	},

	getCustomSetPresets: function (): SetPresetEntry[] {
		return cloneDeep(this._customSetPresets);
	},

	saveCustomSetPreset: function (
		traitSet: unknown,
		options?: {
			label?: string;
			blurb?: string;
			replaceId?: string;
			overwriteExistingCustom?: boolean;
			disambiguateBuiltIn?: boolean;
		},
	): SetPresetEntry | null {
		const cloned = this._sanitizeCustomPresetPayload(traitSet);
		if (!cloned) return null;
		let rawLabel =
			options?.label !== undefined
				? String(options.label).trim()
				: typeof cloned.name === 'string'
					? cloned.name.trim()
					: '';
		if (!rawLabel.length) return null;
		if (options?.disambiguateBuiltIn && this.isBuiltInPresetCollision(rawLabel)) {
			rawLabel = `Custom ${rawLabel}`;
		}
		const id = this.derivePresetId(rawLabel);
		if (!id || this.isBuiltInPresetCollision(id)) return null;

		let existingIdx = -1;
		if (options?.replaceId) {
			const replaceSlug = this.derivePresetId(options.replaceId);
			if (this.hasPresetCollision(id, replaceSlug)) return null;
			existingIdx = this._customSetPresets.findIndex((p) => p.id === replaceSlug);
		} else if (options?.overwriteExistingCustom) {
			existingIdx = this._customSetPresets.findIndex((p) => p.id === id);
		} else if (this.hasPresetCollision(id)) {
			return null;
		}

		const rawBlurb =
			options?.blurb !== undefined
				? String(options.blurb).trim()
				: existingIdx !== -1
					? this._customSetPresets[existingIdx].blurb || ''
					: '';

		const clonedView = ensureView(cloned);
		clonedView.presetId = id;
		clonedView.presetLabel = rawLabel;
		if (rawBlurb.length) {
			clonedView.presetBlurb = rawBlurb;
		} else {
			delete clonedView.presetBlurb;
		}

		const entry: SetPresetEntry = {
			id,
			label: rawLabel,
			...(rawBlurb.length ? { blurb: rawBlurb } : {}),
			preset: cloned,
		};
		if (existingIdx !== -1) {
			this._customSetPresets[existingIdx] = entry;
		} else {
			this._customSetPresets.push(entry);
		}
		this._notifyCustomSetPresets();
		return cloneDeep(entry);
	},

	upsertCustomSetPresets: function (
		entries: unknown[],
		options?: { notify?: boolean },
	): { presets: SetPresetEntry[]; importedCount: number } {
		let importedCount = 0;
		for (const item of Array.isArray(entries) ? entries : []) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
			const rec = item as Record<string, unknown>;
			const rawSet =
				rec.traitSet && typeof rec.traitSet === 'object' && !Array.isArray(rec.traitSet)
					? (rec.traitSet as Record<string, unknown>)
					: rec.preset && typeof rec.preset === 'object' && !Array.isArray(rec.preset)
						? (rec.preset as Record<string, unknown>)
						: null;
			if (!rawSet) continue;
			const rawView = getView(rawSet);
			const rawLabel =
				typeof rec.label === 'string' && rec.label.trim().length
					? rec.label.trim()
					: typeof rawView?.presetLabel === 'string' && rawView.presetLabel.trim().length
						? rawView.presetLabel.trim()
						: typeof rawSet.name === 'string'
							? rawSet.name.trim()
							: '';
			if (!rawLabel.length) continue;
			const rawId =
				typeof rec.id === 'string' && rec.id.trim().length
					? rec.id
					: typeof rawView?.presetId === 'string' && rawView.presetId.trim().length
						? rawView.presetId
						: rawLabel;
			const id = this.derivePresetId(rawId);
			if (!id || this.isBuiltInPresetCollision(id)) continue;
			const sanitized = this._sanitizeCustomPresetPayload(rawSet);
			if (!sanitized) continue;
			const rawBlurb =
				typeof rec.blurb === 'string'
					? rec.blurb.trim()
					: typeof rawView?.presetBlurb === 'string'
						? rawView.presetBlurb.trim()
						: '';
			const cleanEntry: SetPresetEntry = {
				id,
				label: rawLabel,
				...(rawBlurb.length ? { blurb: rawBlurb } : {}),
				preset: sanitized,
			};
			const existingIdx = this._customSetPresets.findIndex((p) => p.id === id);
			if (existingIdx === -1) {
				this._customSetPresets.push(cleanEntry);
			} else {
				this._customSetPresets[existingIdx] = cleanEntry;
			}
			importedCount++;
		}
		if (importedCount > 0 && options?.notify !== false) {
			this._notifyCustomSetPresets();
		}
		return { presets: this.getCustomSetPresets(), importedCount };
	},

	deleteCustomSetPreset: function (presetId: string): SetPresetEntry[] {
		const prevLen = this._customSetPresets.length;
		this._customSetPresets = this._customSetPresets.filter((p) => p.id !== presetId);
		if (this._customSetPresets.length !== prevLen) {
			this._notifyCustomSetPresets();
		}
		return this.getCustomSetPresets();
	},

	instantiateSetPreset: function (
		presetOrEntry: unknown,
		character: { traitSets?: TraitSet[] } | null | undefined,
		page = 1,
	): TraitSet {
		const rawSet =
			presetOrEntry &&
			typeof presetOrEntry === 'object' &&
			(presetOrEntry as Record<string, unknown>).preset !== undefined
				? (presetOrEntry as Record<string, unknown>).preset
				: presetOrEntry;
		const traitSet = cloneDeep(rawSet) as TraitSet;
		this.stripInternalIds(traitSet);
		delete (traitSet as { id?: string }).id;
		const v = ensureView(traitSet);
		delete v.place;
		delete (v as Record<string, unknown>).location;
		// Propagate custom pillar labels onto character view if not already set on character
		if (character && typeof character === 'object' && v.labels?.pillars && typeof v.labels.pillars === 'object') {
			const charView = ensureView(character);
			if (!charView.labels || typeof charView.labels !== 'object') charView.labels = {};
			if (!charView.labels.pillars || typeof charView.labels.pillars !== 'object') charView.labels.pillars = {};
			for (const [pKey, pVal] of Object.entries(v.labels.pillars)) {
				if (typeof pVal === 'string' && pVal.trim().length && !charView.labels.pillars[pKey]) {
					charView.labels.pillars[pKey] = pVal.trim();
				}
			}
		}
		if (!v.style || typeof v.style !== 'object') {
			v.style = { header: 'default', body: 'default' };
		} else if (!v.style.header) {
			v.style.header = v.style.body || 'default';
		}
		v.page = page || 1;
		if (typeof traitSet.name === 'string' && traitSet.name.trim().length > 0 && character?.traitSets?.length) {
			traitSet.name = this.nextUniqueName(
				(character.traitSets || []).map((ts) => ts?.name ?? ''),
				traitSet.name,
			);
		}
		this.ensureTraitSetIds({ traitSets: [...(character?.traitSets || []), traitSet] });
		this.assignLids({ traitSets: [traitSet] });
		return traitSet;
	},

	collectCharacterTags: function (character: unknown): string[] {
		if (!character || typeof character !== 'object') return [];
		const charRec = character as { tags?: unknown; traitSets?: unknown };
		const seen = new Set<string>();
		const out: string[] = [];
		const addList = (list: unknown) => {
			if (!Array.isArray(list)) return;
			for (const raw of list) {
				if (typeof raw !== 'string') continue;
				const t = raw.trim();
				if (!t) continue;
				const key = t.toLowerCase();
				if (seen.has(key)) continue;
				seen.add(key);
				out.push(t);
			}
		};
		const walkTraits = (traits: unknown) => {
			if (!Array.isArray(traits)) return;
			for (const tr of traits) {
				if (!tr || typeof tr !== 'object') continue;
				const rec = tr as { tags?: unknown; traits?: unknown };
				addList(rec.tags);
				walkTraits(rec.traits);
			}
		};
		addList(charRec.tags);
		addList(getCuriosityPortrait(charRec)?.tags);
		if (Array.isArray(charRec.traitSets)) {
			for (const ts of charRec.traitSets) {
				if (!ts || typeof ts !== 'object') continue;
				const tsRec = ts as { tags?: unknown; portrait?: { tags?: unknown } | null; traits?: unknown };
				addList(tsRec.tags);
				addList(tsRec.portrait?.tags);
				walkTraits(tsRec.traits);
			}
		}
		return out;
	},

	characterMatchesTagQuery: function (character: unknown, query: string): boolean {
		const q = String(query || '')
			.trim()
			.toLowerCase();
		if (!q) return false;
		return this.collectCharacterTags(character).some((t) => t.toLowerCase().includes(q));
	},
};

export interface SetPresetEntry {
	id: string;
	label: string;
	blurb?: string;
	preset: Partial<TraitSet> & Record<string, unknown>;
}

export const characterCurioSetPresets = characterCurioFunctions.characterCurioSetPresets;
