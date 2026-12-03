// Pack validator: schema shape + template join rules (decision brief D1/D2/D8).
// Usage: node scripts/validate.js  (exit 1 on any error)
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
let errors = [];
let warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

// ---- 1. Schema: optional fields accept null; id+name required on curiosities and trait sets; no trait-level id.
const schemaPath = path.join(root, 'schema/0.2/curiosity.schema.json');
const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));

function allowsNull(prop) {
	if (!prop || typeof prop !== 'object') return false;
	if (prop.type === 'null') return true;
	if (Array.isArray(prop.type) && prop.type.includes('null')) return true;
	if (Array.isArray(prop.enum) && prop.enum.includes(null)) return true;
	for (const k of ['anyOf', 'oneOf']) {
		if (Array.isArray(prop[k]) && prop[k].some(allowsNull)) return true;
	}
	if (prop.$ref) return true; // resolved refs validated separately; assume nullable via union
	return false;
}

function checkDef(name, def) {
	const req = def.required || [];
	const props = def.properties || {};
	for (const [k, sub] of Object.entries(props)) {
		if (req.includes(k)) continue;
		if (!allowsNull(sub)) err(`schema $defs.${name}.${k}: optional field does not accept null`);
	}
}
checkDef('traitSet', schema.$defs.traitSet);
checkDef('trait', schema.$defs.trait);

for (const need of ['id', 'name']) {
	if (!schema.required.includes(need)) err(`schema character: required missing "${need}"`);
	if (!schema.$defs.traitSet.required.includes(need)) err(`schema traitSet: required missing "${need}"`);
}
if (schema.$defs.trait.properties.id) err('schema trait: trait-level id must be forbidden');
if (schema.additionalProperties !== false) warn('schema character: additionalProperties not false');

// ---- 1b. Library card copy (2026-10-20, moved to character.view.listing 2026-11-13):
// Metadata lives inside character.view.listing on every template/showcase entry;
// outer wrapper catalog keys and duplicate blurbs are retired.
const HANDBOOK_SETTINGS = ['Eidolon Alpha', 'Hammerheads', 'TRACE 2.0'];
const RETIRED_TEMPLATE_WRAPPER_KEYS = [
	'title',
	'subtitle',
	'game',
	'variant',
	'pages',
	'genre',
	'description',
	'blurb',
	'listing',
];
const ALLOWED_LISTING_KEYS = new Set([
	'id',
	'title',
	'subtitle',
	'genre',
	'variant',
	'url',
	'image',
	'quote',
	'setting',
	'prep',
	'complexity',
]);

function checkCharacterViewListing(where, ch) {
	if (!ch || typeof ch !== 'object' || Array.isArray(ch)) return;
	if (ch.blurb !== undefined) {
		err(`${where}: retired blurb field — use view.listing.quote or character.description`);
	}
	const cv = ch.view;
	if (cv && typeof cv === 'object' && !Array.isArray(cv) && cv.blurb !== undefined) {
		err(`${where}.view: retired blurb field — use view.listing.quote`);
	}
	const listing = cv && typeof cv === 'object' && !Array.isArray(cv) ? cv.listing : undefined;
	if (listing === undefined) return;
	if (!listing || typeof listing !== 'object' || Array.isArray(listing)) {
		err(`${where}.view.listing: must be an object`);
		return;
	}
	for (const k of Object.keys(listing)) {
		if (!ALLOWED_LISTING_KEYS.has(k)) {
			err(`${where}.view.listing: unknown key ${JSON.stringify(k)}`);
			continue;
		}
		if (typeof listing[k] !== 'string') {
			err(`${where}.view.listing.${k}: must be a string`);
		}
	}
	if (typeof listing.url === 'string' && listing.url.trim().length && !/^https?:\/\//i.test(listing.url.trim())) {
		err(`${where}.view.listing.url: must start with http:// or https://`);
	}
	if (typeof listing.image === 'string' && listing.image.trim().length) {
		const imgClean = listing.image.trim();
		if (/[\s'"()\\<>`]/.test(imgClean)) {
			err(`${where}.view.listing.image: contains unsafe characters`);
		}
		const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(imgClean);
		if (scheme) {
			const s = scheme[1].toLowerCase();
			if (
				s !== 'http' &&
				s !== 'https' &&
				!(s === 'data' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml|bmp|avif);base64,/i.test(imgClean))
			) {
				err(`${where}.view.listing.image: unsupported URL scheme`);
			}
		}
	}
	for (const k of ['setting', 'prep', 'complexity']) {
		if (typeof listing[k] === 'string' && listing[k].trim().length && !isDiceString(listing[k].trim())) {
			err(`${where}.view.listing.${k}: must be a dice string (${JSON.stringify(listing[k])})`);
		}
	}
}

function getCuriosityGame(ch) {
	if (!ch || typeof ch !== 'object') return '';
	if (Array.isArray(ch.traitSets)) {
		const ns = ch.traitSets.find(
			(s) => s && (s.id === 'name' || (s.view && s.view.style && s.view.style.body === 'name')),
		);
		const gt = ns && Array.isArray(ns.traits) ? ns.traits.find((t) => t && t.name === 'game') : null;
		if (gt && typeof gt.description === 'string' && gt.description.trim().length) return gt.description.trim();
	}
	if (ch.sets && typeof ch.sets === 'object' && !Array.isArray(ch.sets)) {
		const ns =
			ch.sets.Name ||
			Object.values(ch.sets).find(
				(s) =>
					s && typeof s === 'object' && (s.id === 'name' || (s.view && s.view.style && s.view.style.body === 'name')),
			);
		const gt = ns && ns.traits && typeof ns.traits === 'object' ? ns.traits.game : null;
		if (gt && typeof gt.description === 'string' && gt.description.trim().length) return gt.description.trim();
	}
	return '';
}

const RETIRED_ROOT_IDENTITY_KEYS = ['pronouns', 'player', 'game', 'nickname', 'notes', 'portrait'];
function checkRetiredRootIdentity(where, ch) {
	if (!ch || typeof ch !== 'object' || Array.isArray(ch)) return;
	for (const k of RETIRED_ROOT_IDENTITY_KEYS) {
		if (ch[k] !== undefined) {
			err(`${where}: retired 0.1 root key "${k}" — identity parts live on sets.Name in 0.2`);
		}
	}
	if (ch.version === '0.1' || (typeof ch.$schema === 'string' && ch.$schema.includes('/0.1/'))) {
		err(`${where}: retired 0.1 version/$schema — migrate to 0.2`);
	}
}

function checkListing(where, entry) {
	for (const k of RETIRED_TEMPLATE_WRAPPER_KEYS) {
		if (entry[k] !== undefined) {
			err(`${where}: retired wrapper key ${JSON.stringify(k)} — move into character.view.listing`);
		}
	}
	const ch = entry.character;
	if (!ch || typeof ch !== 'object' || Array.isArray(ch)) return;
	checkRetiredRootIdentity(`${where}.character`, ch);
	checkCharacterViewListing(`${where}.character`, ch);
	const sp = getCuriosityGame(ch);
	const listing = ch.view && typeof ch.view === 'object' && !Array.isArray(ch.view) ? ch.view.listing : undefined;
	if (!listing || typeof listing !== 'object' || Array.isArray(listing)) {
		err(`${where}: character.view.listing block is required`);
		return;
	}
	for (const reqKey of ['subtitle', 'genre']) {
		if (typeof listing[reqKey] !== 'string' || !listing[reqKey].trim().length) {
			err(`${where}: character.view.listing.${reqKey} is required`);
		}
	}
	if (sp === 'Showcase') {
		if (typeof listing.title !== 'string' || !listing.title.trim().length) {
			err(`${where}: showcase character.view.listing.title is required`);
		}
		for (const forbidden of ['url', 'image', 'quote', 'setting', 'prep', 'complexity']) {
			if (listing[forbidden] !== undefined) {
				err(`${where}: showcase entries must not carry view.listing.${forbidden}`);
			}
		}
		return;
	}
	if (
		typeof listing.url !== 'string' ||
		listing.url.indexOf('https://legacy.drivethrurpg.com/product/') !== 0 ||
		listing.url.indexOf('manufacturers_id=') === -1
	) {
		err(`${where}: character.view.listing.url must be the live DriveThruRPG product URL`);
	}
	if (HANDBOOK_SETTINGS.indexOf(sp) !== -1) {
		for (const k of ['quote', 'image', 'setting', 'prep', 'complexity']) {
			if (listing[k] !== undefined) {
				err(`${where}: core-book setting carries only the Handbook URL (no view.listing.${k})`);
			}
		}
		return;
	}
	for (const k of ['quote', 'setting', 'prep', 'complexity']) {
		if (typeof listing[k] !== 'string' || !listing[k].length) {
			err(`${where}: character.view.listing.${k} is required verbatim text`);
		}
	}
	// Cover image: publisher id + the product id from the entry's own url.
	const m = /\/product\/(\d+)\//.exec(listing.url || '');
	const wantImage = m ? 'https://legacy.drivethrurpg.com/images/31866/' + m[1] + '.jpg' : null;
	if (listing.image !== wantImage) {
		err(`${where}: character.view.listing.image must be the DriveThruRPG cover for the stored url`);
	}
}

// ---- 2. Templates vs join rules.
const templates = require(path.join(root, 'js/templates.js'));
const seenTplIds = new Set();
templates.forEach((tpl, ti) => {
	const where = `templates[${ti}](${tpl && tpl.id})`;
	if (!tpl || typeof tpl.id !== 'string' || !tpl.id.length) {
		err(`${where}: missing static template id`);
		return;
	}
	if (seenTplIds.has(tpl.id)) err(`${where}: duplicate template id`);
	seenTplIds.add(tpl.id);
	const ch = tpl.character;
	if (!ch || !Array.isArray(ch.traitSets)) {
		err(`${where}: character.traitSets missing`);
		return;
	}
	const setIds = new Set();
	ch.traitSets.forEach((ts, si) => {
		const sw = `${where}.traitSets[${si}]`;
		if (!ts || typeof ts.id !== 'string' || !ts.id.length) {
			err(`${sw}: missing stable set id`);
			return;
		}
		if (setIds.has(ts.id)) err(`${sw}: duplicate set id "${ts.id}"`);
		setIds.add(ts.id);
		const checkTraits = (traits, pw, isSub) => {
			if (!Array.isArray(traits)) {
				err(`${pw}: traits not an array`);
				return;
			}
			const seen = new Set();
			traits.forEach((tr, i) => {
				const tw = `${pw}[${i}]`;
				if (!tr || typeof tr !== 'object') {
					err(`${tw}: not an object`);
					return;
				}
				if (tr.id !== undefined) err(`${tw}: trait-level id forbidden (D1)`);
				if (tr._lid !== undefined) err(`${tw}: internal _lid must never be stored in templates (D10)`);
				const nm = tr.name;
				if (typeof nm === 'string' && nm.length) {
					if (seen.has(nm)) err(`${tw}: duplicate ${isSub ? 'subtrait' : 'trait'} name ${JSON.stringify(nm)} (D8)`);
					seen.add(nm);
				}
				if (Array.isArray(tr.traits)) checkTraits(tr.traits, `${tw}.traits`, true);
			});
		};
		checkTraits(ts.traits, `${sw}.traits`, false);
	});
	// Page-count tripwire (2026-10-18): a pinned pageCount below the highest
	// set page hides whole sets; a top-level pages disagreement means the
	// entry metadata and the sheet disagree. Absent pageCount is legal.
	{
		let maxPage = 1;
		ch.traitSets.forEach((ts) => {
			const p = Number((ts.view || {}).page) || 1;
			if (p > maxPage) maxPage = p;
		});
		const pinned = ch.view && ch.view.pageCount;
		if (pinned !== undefined && pinned !== null) {
			if (Number(pinned) < maxPage) err(`${where}: view.pageCount ${pinned} is below highest set page ${maxPage}`);
			if (tpl.pages !== undefined && tpl.pages !== null && Number(tpl.pages) !== Number(pinned)) {
				err(`${where}: top-level pages ${tpl.pages} disagrees with view.pageCount ${pinned}`);
			}
		}
	}
	checkListing(where, tpl);
	const hasNameSet = ch.traitSets.some((ts) => ts && ts.view && ts.view.style && ts.view.style.body === 'name');
	if (!hasNameSet) err(`${where}: template needs a Name set first (the name block is a trait set)`);
	// Retired character-level style flags (sheetStyle, style.hasAttributes, style.sheet) must not appear in corpus templates.
	{
		const cv = ch.view && typeof ch.view === 'object' ? ch.view : {};
		if (cv.sheetStyle !== undefined) err(`${where}: retired view.sheetStyle key`);
		const cs = cv.style && typeof cv.style === 'object' ? cv.style : {};
		if (cs.hasAttributes !== undefined) err(`${where}: retired view.style.hasAttributes key`);
		if (cs.sheet !== undefined) err(`${where}: retired view.style.sheet key`);
	}
	ch.traitSets.forEach((ts, si) => {
		const bag = (ts && (ts.view || (ts.custom && ts.custom.characterCurio))) || {};
		if (ts && ts.counterLabel !== undefined) err(`${where}.traitSets[${si}]: retired counterLabel key`);
		if (bag.headerRight !== undefined) err(`${where}.traitSets[${si}]: retired headerRight key (2026-10-22)`);
		checkViewRetired(bag, `${where}.traitSets[${si}].view`);
		checkNodeOptions(ts, `${where}.traitSets[${si}]`);
		const tbody = bag.style && typeof bag.style === 'object' ? bag.style.body : undefined;
		if (tbody === 'session-record' || tbody === 'angled-lines')
			err(`${where}.traitSets[${si}]: retired ${tbody} body (unified into pips+labels)`);
		if (tbody === 'dice-ladder')
			err(`${where}.traitSets[${si}]: retired dice-ladder body (consolidated into die-rows)`);
		if (tbody === 'sfx-rows') err(`${where}.traitSets[${si}]: retired sfx-rows body`);
		if (tbody === 'boxed-rows') err(`${where}.traitSets[${si}]: retired boxed-rows body`);
		if (tbody === 'notes') err(`${where}.traitSets[${si}]: retired notes body`);
		if (tbody === 'paired-slots') err(`${where}.traitSets[${si}]: retired paired-slots body`);
		if (tbody === 'three-column-table') err(`${where}.traitSets[${si}]: retired three-column-table body`);
		if (tbody === 'labeled-fields') err(`${where}.traitSets[${si}]: retired labeled-fields body`);
		if (
			tbody === 'distinctions' ||
			tbody === 'assets' ||
			tbody === 'resources' ||
			tbody === 'stress' ||
			tbody === 'attributes'
		)
			err(`${where}.traitSets[${si}]: retired game-named style.body '${tbody}'`);
		const branch = bag.branch;
		if (branch !== undefined) {
			const ok =
				branch &&
				typeof branch === 'object' &&
				!Array.isArray(branch) &&
				['left', 'center', 'right'].every(
					(k) => typeof branch[k] === 'number' && Number.isFinite(branch[k]) && branch[k] >= 0,
				);
			if (!ok) err(`${where}.traitSets[${si}]: view.branch must be {left,center,right} finite numbers >= 0`);
		}
		const setType = effectiveRatingType(ts);
		(ts.traits || []).forEach((tr, ti) => {
			if (!tr || typeof tr !== 'object') return;
			checkRetiredTraitKeys(tr, `${where}.traitSets[${si}].traits[${ti}]`);
			checkNodeOptions(tr, `${where}.traitSets[${si}].traits[${ti}]`, setType);
		});
	});
});

// ---- 3. data/templates files: must parse; characters validate structurally.
const dataDir = path.join(root, 'data/templates');
if (fs.existsSync(dataDir)) {
	for (const f of fs.readdirSync(dataDir)) {
		if (f === 'desktop.ini') continue;
		const fp = path.join(dataDir, f);
		// Layered template files (presentation layers): complete, not sparse.
		// Presentation keys and custom stay verbatim; set ids are kept for join
		// continuity. Structural old-model keys are still forbidden.
		if (f.endsWith('.template.curio.json')) {
			try {
				checkTemplateFile(`data/templates/${f}`, JSON.parse(fs.readFileSync(fp, 'utf8')));
			} catch (e) {
				err(`data/templates/${f}: invalid JSON (${e.message})`);
			}
			continue;
		}
		// Terse layered format (Phase-1 item 10): real validation, D1/D2/D8 ported
		// to maps. Dupes (D8) are structurally impossible — map keys are unique by
		// construction. Stable set ids (D2) dissolve the same way: the name is key.
		if (f.endsWith('.character.curio.json')) {
			const data = JSON.parse(fs.readFileSync(fp, 'utf8'));
			if (data && data.sets && typeof data.sets === 'object' && !Array.isArray(data.sets)) {
				checkLayeredFile(`data/templates/${f}`, data);
				continue;
			}
		}
		try {
			const data = JSON.parse(fs.readFileSync(fp, 'utf8'));
			const isChar = data && typeof data.id === 'string' && Array.isArray(data.traitSets);
			const isEntry = data && typeof data.id === 'string' && data.character && Array.isArray(data.character.traitSets);
			const isBundle = data && Array.isArray(data.characters);
			if (!isChar && !isEntry && !isBundle) {
				err(`data/templates/${f}: unrecognized shape (not character, template entry, or bundle)`);
			} else {
				const checkArrayTrait = (tr, tw, inheritedType) => {
					if (!tr || typeof tr !== 'object') return;
					checkNodeOptions(tr, tw, inheritedType);
					const nextType = effectiveRatingType(tr, inheritedType);
					if (Array.isArray(tr.traits)) {
						tr.traits.forEach((sub, ti) => checkArrayTrait(sub, `${tw}.traits[${ti}]`, nextType));
					}
				};
				const checkCharRatings = (ch, cw) => {
					if (!ch || !Array.isArray(ch.traitSets)) return;
					ch.traitSets.forEach((ts, si) => {
						if (!ts || typeof ts !== 'object') return;
						const sw = `${cw}.traitSets[${si}]`;
						checkNodeOptions(ts, sw);
						const setType = effectiveRatingType(ts);
						if (Array.isArray(ts.traits)) {
							ts.traits.forEach((tr, ti) => checkArrayTrait(tr, `${sw}.traits[${ti}]`, setType));
						}
					});
				};
				if (isChar) {
					checkRetiredRootIdentity(`data/templates/${f}`, data);
					checkCharacterViewListing(`data/templates/${f}`, data);
					checkCharRatings(data, `data/templates/${f}`);
				}
				if (isEntry) {
					checkCharacterViewListing(`data/templates/${f}.character`, data.character);
					checkCharRatings(data.character, `data/templates/${f}.character`);
				}
				if (isBundle) {
					data.characters.forEach((c, ci) => {
						checkCharacterViewListing(`data/templates/${f}.characters[${ci}]`, c);
						checkCharRatings(c, `data/templates/${f}.characters[${ci}]`);
					});
				}
			}
		} catch (e) {
			err(`data/templates/${f}: invalid JSON (${e.message})`);
		}
	}
}

// ---- 4. Terse layered validation (Phase-1 item 10).
function isDiceString(s) {
	if (typeof s !== 'string' || !s.length) return false;
	const re = /(\d*)d(4|6|8|10|12|20)/g;
	let m,
		covered = 0,
		tokens = 0;
	while ((m = re.exec(s)) !== null) {
		tokens++;
		covered += m[0].length;
	}
	const rest = s.replace(/(\d*)d(4|6|8|10|12|20)/g, '').trim();
	return tokens > 0 && covered > 0 && rest.length === 0;
}

// Ratings have one shape (2026-10-23): { type, value: [], range: [] }.
function effectiveRatingType(node, inheritedType) {
	const t = node && node.rating && typeof node.rating === 'object' ? node.rating.type : undefined;
	if (typeof t === 'string' && ['Counter', 'Die', 'Dice', 'Pip'].indexOf(t) !== -1) return t;
	return inheritedType;
}

// Range and type are optional with inheritance: omitted Die/Dice range
// inherits the set's ladder, and omitted/null rating.type inherits from
// an enclosing trait/set. Root sets still require an explicit rating.type.
function checkRatingObject(rating, where, inheritedType) {
	if (rating === undefined || rating === null) return;
	if (!rating || typeof rating !== 'object' || Array.isArray(rating)) {
		err(`${where}: rating must be { type, value: [], range: [] }`);
		return;
	}
	const effectiveType = rating.type === undefined || rating.type === null ? inheritedType : rating.type;
	if (['Counter', 'Die', 'Dice', 'Pip'].indexOf(effectiveType) === -1) {
		err(`${where}: rating.type must be Counter|Die|Dice|Pip`);
	}
	if (!Array.isArray(rating.value) || rating.value.some((x) => typeof x !== 'number' && typeof x !== 'boolean')) {
		err(`${where}: rating.value must be a list of numbers/booleans`);
	}
	if (rating.range !== undefined) {
		if (!Array.isArray(rating.range) || rating.range.length === 0 || rating.range.some((x) => typeof x !== 'number')) {
			err(`${where}: rating.range must be a non-empty list of numbers`);
		}
	}
	if (rating.out !== undefined && rating.out !== null && typeof rating.out !== 'boolean') {
		err(`${where}: rating.out must be boolean (Out in range, default off)`);
	}
}

function checkNodeOptions(node, where, inheritedType) {
	if (node.pool !== undefined && node.pool !== null && typeof node.pool !== 'boolean') {
		err(`${where}: pool must be boolean`);
	}
	if (node.spendable !== undefined && node.spendable !== null && typeof node.spendable !== 'boolean') {
		err(`${where}: spendable must be boolean`);
	}
	if (node.hitches !== undefined && node.hitches !== null && !(Number.isInteger(node.hitches) && node.hitches >= 0)) {
		err(`${where}: hitches must be an integer >= 0`);
	}
	if (
		node.keepsExtra !== undefined &&
		node.keepsExtra !== null &&
		!(Number.isInteger(node.keepsExtra) && node.keepsExtra >= 1)
	) {
		err(`${where}: keepsExtra must be an integer >= 1`);
	}
	if (node.ppDelta !== undefined && node.ppDelta !== null && !Number.isInteger(node.ppDelta)) {
		err(`${where}: ppDelta must be an integer`);
	}
	if (node.ref !== undefined && node.ref !== null && typeof node.ref !== 'string') {
		err(`${where}: ref must be a string or null`);
	}
	checkRatingObject(node.rating, `${where}.rating`, inheritedType);
}

function checkViewRetired(bag, where) {
	if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return;
	if (bag.setDie !== undefined) err(`${where}: retired view.setDie (the set node's own Rating supersedes it)`);
	if (bag.isChallengePool !== undefined || bag.challengePool !== undefined)
		err(`${where}: retired challenge-pool flag (Dice + pool + spendable supersedes it)`);
	if (bag.hidden !== undefined) err(`${where}: retired hidden boolean (visibility word supersedes it)`);
	if (bag.sharedHinder !== undefined || bag.sharedHinderText !== undefined) {
		err(`${where}: retired sharedHinder key (use view.altRoll and view.notes)`);
	}
	for (const k of ['counterLabel', 'borderless', 'ringConfig', 'scaleDie']) {
		if (bag[k] !== undefined) err(`${where}: retired ${k} key`);
	}
	const vis = bag.visibility;
	if (vis !== undefined && vis !== 'shown' && vis !== 'play-only' && vis !== 'editor-only' && vis !== 'hidden') {
		err(`${where}: view.visibility must be shown|play-only|editor-only|hidden`);
	}
	if (bag.pool !== undefined) err(`${where}: retired view.pool (node pool supersedes it)`);
	for (const k of ['statement', 'hasQuestionedPip', 'hasCounterColumn']) {
		if (bag[k] !== undefined) err(`${where}: view-home flag ${k} belongs on the set`);
	}
	for (const k of [
		'location',
		'track',
		'span',
		'colSpan',
		'columnSpan',
		'widths',
		'rowBreak',
		'colWidth',
		'rowSpan',
		'row',
	]) {
		if (bag[k] !== undefined) err(`${where}: retired column/band key ${k} (place supersedes it)`);
	}
	if (bag.frame === 'block' || bag.frame === 'line') {
		err(`${where}: retired frame '${bag.frame}' (use view.border)`);
	}
	if (bag.frame && typeof bag.frame === 'object') {
		if (bag.frame.shape === 'ellipse') {
			err(`${where}: retired ellipse frame shape`);
		}
		if (bag.frame.shape === 'block' || bag.frame.shape === 'line') {
			err(`${where}: retired frame.shape '${bag.frame.shape}' (use view.border)`);
		}
		if (bag.frame.box !== undefined) {
			err(`${where}: retired frame.box key (use view.border)`);
		}
		if (bag.frame.traitsSpan !== undefined) {
			if (
				!Array.isArray(bag.frame.traitsSpan) ||
				bag.frame.traitsSpan.length !== 2 ||
				typeof bag.frame.traitsSpan[0] !== 'number' ||
				typeof bag.frame.traitsSpan[1] !== 'number'
			) {
				err(`${where}: frame.traitsSpan must be a 2-element array of numbers`);
			}
		}
	}
}

function checkRetiredTraitKeys(node, where) {
	if (!node || typeof node !== 'object' || Array.isArray(node)) return;
	if (node.value !== undefined) err(`${where}: retired value key (rating supersedes it)`);
	if (node.dice !== undefined) err(`${where}: retired dice key (rating supersedes it)`);
	if (node.xp !== undefined) err(`${where}: retired xp key (Counter child trait supersedes it)`);
	if (node.counter !== undefined) err(`${where}: retired counter key (Counter rating supersedes it)`);
	if (
		node.custom &&
		typeof node.custom === 'object' &&
		!Array.isArray(node.custom) &&
		node.custom.checked !== undefined
	) {
		err(`${where}: retired custom.checked (Pip rating supersedes it)`);
	}
	if (node.statement !== undefined) err(`${where}: retired trait statement (a Statement child trait supersedes it)`);
	if (node.questioned !== undefined)
		err(`${where}: retired trait questioned (the statement child's Pip supersedes it)`);
	if (
		node.custom &&
		typeof node.custom === 'object' &&
		!Array.isArray(node.custom) &&
		node.custom.questioned !== undefined
	) {
		err(`${where}: retired custom.questioned (the statement child's Pip supersedes it)`);
	}
	if (node.view && typeof node.view === 'object' && !Array.isArray(node.view) && node.view.questioned !== undefined) {
		err(`${where}: retired view.questioned (the statement child's Pip supersedes it)`);
	}
}

function checkLayeredTrait(node, where, depth, inheritedType) {
	if (node === null) return; // local clear, governed by the null-emit rule
	if (typeof node === 'string') {
		err(`${where}: dice-string shorthand retired (rating object supersedes it)`);
		return;
	}
	if (!node || typeof node !== 'object' || Array.isArray(node)) {
		err(`${where}: trait must be an object or null`);
		return;
	}
	for (const k of ['id', '_lid']) {
		if (node[k] !== undefined) err(`${where}: trait-level ${k} forbidden (D1)`);
	}
	for (const k of ['removedTraits', 'removedSets']) {
		if (node[k] !== undefined) err(`${where}: tombstone ${k} is gone, use local nulls`);
	}
	if (node.custom !== undefined) err(`${where}: custom stays app-side, never in entity JSON`);
	if (node.traitSets !== undefined) err(`${where}: array-form traitSets has no map form here`);
	if (Array.isArray(node.traits)) err(`${where}: traits must be a name-keyed map, not an array`);
	for (const k of ['ratingPosition', 'hasQuestionedPip', 'hasCounterColumn', 'counterLabel']) {
		if (node[k] !== undefined) err(`${where}: presentation key ${k} lives in the type layer`);
	}
	checkRetiredTraitKeys(node, where);
	checkNodeOptions(node, where, inheritedType);
	const childType = effectiveRatingType(node, inheritedType);
	if (node.usableBy !== undefined) {
		err(`${where}: usableBy is retired (trait ownership is not tracked)`);
	}
	const visLayered =
		node.view && typeof node.view === 'object' && !Array.isArray(node.view) ? node.view.visibility : undefined;
	if (
		visLayered !== undefined &&
		visLayered !== 'shown' &&
		visLayered !== 'play-only' &&
		visLayered !== 'editor-only' &&
		visLayered !== 'hidden'
	) {
		err(`${where}: view.visibility must be shown|play-only|editor-only|hidden`);
	}
	checkViewRetired(node.view, `${where}.view`);
	if (node.select !== undefined) warn(`${where}: select lives on the set, not the trait`);
	if (node.requiresSelect !== undefined) warn(`${where}: requiresSelect lives on the set, not the trait`);
	if (node.traits !== undefined) {
		if (!node.traits || typeof node.traits !== 'object' || Array.isArray(node.traits)) {
			err(`${where}.traits: must be a name-keyed map`);
		} else {
			for (const name of Object.keys(node.traits)) {
				if (!name.length) err(`${where}.traits: blank names have no map form`);
				else if (depth < 8) checkLayeredTrait(node.traits[name], `${where}/${name}`, depth + 1, childType);
			}
		}
	}
}

function checkLayeredFile(where, data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		err(`${where}: must be an object`);
		return;
	}
	if (Array.isArray(data.traitSets))
		err(`${where}: array-form traitSets is old format, use the separate converter project`);
	if (data.removedTraits !== undefined || data.removedSets !== undefined) {
		err(`${where}: tombstone arrays are gone, use local nulls`);
	}
	if (data.custom !== undefined) err(`${where}: custom stays app-side, never in entity JSON`);
	if (typeof data.name !== 'string') err(`${where}: name must be a string`);
	if (data.sets === undefined) {
		err(`${where}: missing sets map`);
		return;
	}
	if (!data.sets || typeof data.sets !== 'object' || Array.isArray(data.sets)) {
		err(`${where}: sets must be a name-keyed map`);
		return;
	}
	for (const name of Object.keys(data.sets)) {
		if (!name.length) {
			err(`${where}: blank set names have no map form`);
			continue;
		}
		const set = data.sets[name];
		if (set === null) continue; // local clear of an inherited set
		if (!set || typeof set !== 'object' || Array.isArray(set)) {
			err(`${where}/${name}: set must be an object or null`);
			continue;
		}
		for (const k of ['id', '_lid']) {
			if (set[k] !== undefined) err(`${where}/${name}: set-level ${k} is old format (D1/D2)`);
		}
		if (set.custom !== undefined) err(`${where}/${name}: custom stays app-side`);
		checkViewRetired(set.view, `${where}/${name}.view`);
		checkNodeOptions(set, `${where}/${name}`);
		if (set.value !== undefined) err(`${where}/${name}: retired value key (rating supersedes it)`);
		if (set.dice !== undefined) err(`${where}/${name}: retired dice key (rating supersedes it)`);
		if (Array.isArray(set.traits)) err(`${where}/${name}: traits must be a name-keyed map, not an array`);
		for (const k of ['ratingPosition', 'counterLabel']) {
			if (set[k] !== undefined) err(`${where}/${name}: presentation key ${k} lives in the type layer`);
		}
		if (set.usableBy !== undefined) {
			err(`${where}/${name}: usableBy is retired (trait ownership is not tracked)`);
		}
		if (set.select !== undefined && ['one', 'any'].indexOf(set.select) === -1) {
			err(`${where}/${name}: select must be one|any`);
		}
		if (set.requiresSelect !== undefined && typeof set.requiresSelect !== 'boolean') {
			err(`${where}/${name}: requiresSelect must be boolean`);
		}
		if (set.traits !== undefined && set.traits !== null) {
			if (typeof set.traits !== 'object' || Array.isArray(set.traits)) {
				err(`${where}/${name}: traits must be a name-keyed map`);
			} else {
				for (const tname of Object.keys(set.traits)) {
					if (!tname.length) err(`${where}/${name}: blank trait names have no map form`);
					else checkLayeredTrait(set.traits[tname], `${where}/${name}/${tname}`, 0, effectiveRatingType(set));
				}
			}
		}
	}
}

// ---- 5. Layered template validation (presentation layers are complete).
function checkTemplateTrait(node, where, depth, inSlot, inheritedType) {
	if (node === null) return; // removal record against the wrapped base
	if (typeof node === 'string') {
		err(`${where}: dice-string shorthand retired (rating object supersedes it)`);
		return;
	}
	if (!node || typeof node !== 'object' || Array.isArray(node)) {
		err(`${where}: trait must be an object or null`);
		return;
	}
	if (node.id !== undefined) err(`${where}: trait-level id forbidden (D1)`);
	if (node._lid !== undefined) err(`${where}: _lid is app-local, never in files`);
	for (const k of ['removedTraits', 'removedSets']) {
		if (node[k] !== undefined) err(`${where}: tombstone ${k} is gone, use local nulls`);
	}
	if (node.traitSets !== undefined) err(`${where}: array-form traitSets has no map form here`);
	if (Array.isArray(node.traits)) err(`${where}: traits must be a name-keyed map, not an array`);
	checkRetiredTraitKeys(node, where);
	checkNodeOptions(node, where, inheritedType);
	const childType = effectiveRatingType(node, inheritedType);
	if (node.usableBy !== undefined) {
		err(`${where}: usableBy is retired (trait ownership is not tracked)`);
	}
	const visTemplate =
		node.view && typeof node.view === 'object' && !Array.isArray(node.view) ? node.view.visibility : undefined;
	if (
		visTemplate !== undefined &&
		visTemplate !== 'shown' &&
		visTemplate !== 'play-only' &&
		visTemplate !== 'editor-only' &&
		visTemplate !== 'hidden'
	) {
		err(`${where}: view.visibility must be shown|play-only|editor-only|hidden`);
	}
	checkViewRetired(node.view, `${where}.view`);
	const kids = (map, label) => {
		if (map === undefined || map === null) return;
		if (!map || typeof map !== 'object' || Array.isArray(map)) {
			err(`${where}.${label}: must be a name-keyed map`);
			return;
		}
		for (const name of Object.keys(map)) {
			if (!name.length) err(`${where}.${label}: blank names live in slots, not traits`);
			else if (depth < 8) checkTemplateTrait(map[name], `${where}/${name}`, depth + 1, false, childType);
		}
	};
	kids(node.traits, 'traits');
	checkSlots(node, where, depth, (s, i) => checkTemplateTrait(s, `${where}/slot${i}`, depth + 1, true, childType));
}

function checkSlots(node, where, depth, check) {
	if (node.slots === undefined) return;
	if (!node.slots || typeof node.slots !== 'object' || Array.isArray(node.slots)) {
		err(`${where}.slots: must be an object keyed by 0-based position`);
		return;
	}
	const named =
		node.traits && typeof node.traits === 'object' && !Array.isArray(node.traits) ? Object.keys(node.traits).length : 0;
	const idx = Object.keys(node.slots);
	if (idx.some((k) => !/^\d+$/.test(k) || Number(k) >= named + idx.length)) {
		err(`${where}.slots: keys must be 0-based positions within the trait order`);
	}
	idx.forEach((k) => {
		const s = node.slots[k];
		// Slots are not traits (2026-10-22): empty slot objects are render-time
		// expansion, never stored. Data-carrying slots stay indexed.
		if (s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).length === 0) {
			err(`${where}.slots[${k}]: empty slot objects are never stored`);
		} else if (s && typeof s === 'object' && !Array.isArray(s) && s.name !== undefined) {
			err(`${where}.slots[${k}]: slots carry no name key`);
		} else check(s, k);
	});
}

function checkTemplateFile(where, data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		err(`${where}: must be an object`);
		return;
	}
	checkListing(where, data);
	const ch = data.character;
	if (!ch || typeof ch !== 'object' || Array.isArray(ch)) {
		err(`${where}: entry must wrap character`);
		return;
	}
	if (Array.isArray(ch.traitSets))
		err(`${where}: array-form traitSets is old format, use the separate converter project`);
	if (ch.removedSets !== undefined) err(`${where}: tombstone removedSets is gone, use local nulls`);
	if (typeof ch.name !== 'string') err(`${where}: character name must be a string`);
	if (ch.$schema !== undefined || ch.version !== undefined) {
		warn(`${where}: old-format $schema/version markers do not belong in layered form`);
	}
	if (ch.sets === undefined) {
		err(`${where}: missing sets map`);
		return;
	}
	if (!ch.sets || typeof ch.sets !== 'object' || Array.isArray(ch.sets)) {
		err(`${where}: sets must be a name-keyed map`);
		return;
	}
	for (const name of Object.keys(ch.sets)) {
		if (!name.length) {
			err(`${where}: blank set names have no map form`);
			continue;
		}
		const set = ch.sets[name];
		if (set === null) continue; // local clear of an inherited set
		if (!set || typeof set !== 'object' || Array.isArray(set)) {
			err(`${where}/${name}: set must be an object or null`);
			continue;
		}
		if (set._lid !== undefined) err(`${where}/${name}: _lid is app-local, never in files`);
		// Retired view keys: headerRight read nowhere; setDie, challenge-pool
		// flags, hidden booleans, and view.pool superseded by the node shape.
		const setBag = set.view || (set.custom && set.custom.characterCurio) || {};
		if (set.counterLabel !== undefined) err(`${where}/${name}: retired counterLabel key`);
		if (setBag.headerRight !== undefined) err(`${where}/${name}: retired headerRight key`);
		checkViewRetired(setBag, `${where}/${name}.view`);
		checkNodeOptions(set, `${where}/${name}`);
		if (set.value !== undefined) err(`${where}/${name}: retired value key (rating supersedes it)`);
		if (set.dice !== undefined) err(`${where}/${name}: retired dice key (rating supersedes it)`);
		const setBody = setBag.style && typeof setBag.style === 'object' ? setBag.style.body : undefined;
		if (setBody === 'session-record' || setBody === 'angled-lines')
			err(`${where}/${name}: retired ${setBody} body (unified into pips+labels)`);
		if (setBody === 'dice-ladder') err(`${where}/${name}: retired dice-ladder body (consolidated into die-rows)`);
		if (setBody === 'sfx-rows') err(`${where}/${name}: retired sfx-rows body`);
		if (setBody === 'boxed-rows') err(`${where}/${name}: retired boxed-rows body`);
		if (setBody === 'notes') err(`${where}/${name}: retired notes body`);
		if (setBody === 'paired-slots') err(`${where}/${name}: retired paired-slots body`);
		if (setBody === 'three-column-table') err(`${where}/${name}: retired three-column-table body`);
		if (setBody === 'labeled-fields') err(`${where}/${name}: retired labeled-fields body`);
		// Branch column shares (subtrait-columns split rows): three finite
		// non-negative fr numbers around the fixed link column.
		const branch = setBag.branch;
		if (branch !== undefined) {
			const ok =
				branch &&
				typeof branch === 'object' &&
				!Array.isArray(branch) &&
				['left', 'center', 'right'].every(
					(k) => typeof branch[k] === 'number' && Number.isFinite(branch[k]) && branch[k] >= 0,
				);
			if (!ok) err(`${where}/${name}: view.branch must be {left,center,right} finite numbers >= 0`);
		}
		// Identity (2026-10-20): the map key is the address, the set id the
		// stable identity — rename the key freely, never the id. Suffixed
		// duplicate keys resolve through their label.
		if (typeof set.id !== 'string' || !set.id.length) {
			err(`${where}/${name}: set needs a stable id (join key)`);
		}
		const tilde = name.indexOf('~');
		if (tilde !== -1 && set.label !== name.slice(0, tilde)) {
			err(`${where}/${name}: suffixed duplicate key needs label ${JSON.stringify(name.slice(0, tilde))}`);
		}
		if (set.removedTraits !== undefined || set.removedSets !== undefined) {
			err(`${where}/${name}: tombstones are gone, use local nulls`);
		}
		if (Array.isArray(set.traits)) err(`${where}/${name}: traits must be a name-keyed map, not an array`);
		if (set.usableBy !== undefined) {
			err(`${where}/${name}: usableBy is retired (trait ownership is not tracked)`);
		}
		if (set.select !== undefined && ['one', 'any'].indexOf(set.select) === -1) {
			err(`${where}/${name}: select must be one|any`);
		}
		if (set.requiresSelect !== undefined && typeof set.requiresSelect !== 'boolean') {
			err(`${where}/${name}: requiresSelect must be boolean`);
		}
		if (set.traits !== undefined && set.traits !== null) {
			if (typeof set.traits !== 'object' || Array.isArray(set.traits)) {
				err(`${where}/${name}: traits must be a name-keyed map`);
			} else {
				const setType = effectiveRatingType(set);
				for (const tname of Object.keys(set.traits)) {
					if (!tname.length) err(`${where}/${name}: blank trait names live in slots, not traits`);
					else checkTemplateTrait(set.traits[tname], `${where}/${name}/${tname}`, 0, false, setType);
				}
			}
		}
		checkSlots(set, `${where}/${name}`, 0, (s, i) =>
			checkTemplateTrait(s, `${where}/${name}/slot${i}`, 0, true, effectiveRatingType(set)),
		);
	}
}

// ---- 6. Nested-grid placement (2026-10-19): view.place + view.parts.
const KNOWN_PARTS = ['name', 'rating', 'description', 'badge', 'block', 'subtraits', 'trackLabel', 'track'];

function isKnownPartName(part) {
	return KNOWN_PARTS.indexOf(part) !== -1 || part.startsWith('child:') || part.startsWith('child_');
}

function parseStoredPct(v) {
	if (typeof v !== 'string') return null;
	const m = v.trim().match(/^(-?\d+(?:\.\d+)?)\s*%$/);
	if (!m) return null;
	const n = Number(m[1]);
	return Number.isFinite(n) ? n : null;
}

function checkCell(where, cell, label) {
	if (!cell || typeof cell !== 'object' || Array.isArray(cell)) {
		err(`${where}: ${label} must be an object`);
		return null;
	}
	let bad = false;
	for (const k of ['left', 'width']) {
		if (typeof cell[k] === 'number') {
			err(`${where}: ${label}.${k} is a bare number, stored form carries the "%" unit`);
			bad = true;
		}
	}
	const left = parseStoredPct(cell.left);
	const width = parseStoredPct(cell.width);
	if (left === null || left < 0 || left > 100) {
		err(`${where}: ${label}.left must be a "%" string parsing to 0-100`);
		bad = true;
	}
	if (width === null || width <= 0 || width > 100) {
		err(`${where}: ${label}.width must be a "%" string parsing to 0-100 with width > 0`);
		bad = true;
	}
	if (!Number.isInteger(cell.top) || cell.top < 0) {
		err(`${where}: ${label}.top must be an integer >= 0`);
		bad = true;
	}
	if (!Number.isInteger(cell.height) || cell.height < 1) {
		err(`${where}: ${label}.height must be an integer >= 1`);
		bad = true;
	}
	if (left !== null && width !== null && left + width > 100 + 1e-6) {
		err(`${where}: ${label} exceeds its parent (left + width <= 100)`);
		bad = true;
	}
	return bad ? null : { left, top: cell.top, width, height: cell.height };
}

function checkSetPlacement(where, setName, set, pageOf) {
	if (!set || typeof set !== 'object' || Array.isArray(set)) return null;
	const view = set.view;
	const hasParts =
		view && typeof view === 'object' && view.parts && typeof view.parts === 'object' && !Array.isArray(view.parts);
	let rect = null;
	if (view && view.place !== undefined) {
		rect = checkCell(where, view.place, `place (${setName})`);
	}
	if (hasParts) {
		for (const part of Object.keys(view.parts)) {
			if (!isKnownPartName(part)) {
				err(`${where}/${setName}: unknown part ${JSON.stringify(part)}`);
				continue;
			}
			checkCell(where, view.parts[part], `parts.${part} (${setName})`);
		}
	}
	if (rect) {
		const page = pageOf(set);
		return { page, rect, setName };
	}
	return null;
}

function checkOverlaps(where, placed) {
	const byKey = {};
	placed.forEach((e) => {
		const key = e.page + ':' + e.rect.top;
		(byKey[key] = byKey[key] || []).push(e);
	});
	Object.keys(byKey).forEach((key) => {
		const list = byKey[key];
		for (let a = 0; a < list.length; a++) {
			for (let b = a + 1; b < list.length; b++) {
				const A = list[a].rect,
					B = list[b].rect;
				const h = A.left < B.left + B.width - 1e-6 && B.left < A.left + A.width - 1e-6;
				const v = A.top < B.top + B.height && B.top < A.top + A.height;
				if (h && v)
					err(
						`${where}: overlap on page ${list[a].page} between ${JSON.stringify(list[a].setName)} and ${JSON.stringify(list[b].setName)}`,
					);
			}
		}
	});
}

// js/templates.js sets.
{
	templates.forEach((tpl, ti) => {
		const ch = tpl && tpl.character;
		if (!ch || !Array.isArray(ch.traitSets)) return;
		const where = `templates[${ti}](${tpl.id})`;
		const placed = [];
		ch.traitSets.forEach((ts) => {
			if (!ts || typeof ts !== 'object') return;
			const hit = checkSetPlacement(where, ts.name || '?', ts, (s) => Number((s.view || {}).page) || 1);
			if (hit) placed.push(hit);
		});
		checkOverlaps(where, placed);
	});
}

// data/templates layered sets.
if (fs.existsSync(dataDir)) {
	for (const f of fs.readdirSync(dataDir)) {
		if (!f.endsWith('.template.curio.json')) continue;
		let data;
		try {
			data = JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));
		} catch (e) {
			continue;
		}
		const ch = data && data.character;
		if (!ch || !ch.sets || typeof ch.sets !== 'object' || Array.isArray(ch.sets)) continue;
		const where = `data/templates/${f}`;
		const placed = [];
		let maxPage = 1;
		for (const name of Object.keys(ch.sets)) {
			const set = ch.sets[name];
			if (set && typeof set === 'object' && !Array.isArray(set)) {
				const p = Number((set.view || {}).page) || 1;
				if (p > maxPage) maxPage = p;
			}
			const hit = checkSetPlacement(where, name, set, (s) => Number((s.view || {}).page) || 1);
			if (hit) placed.push(hit);
		}
		checkOverlaps(where, placed);
		{
			const cv = ch.view && typeof ch.view === 'object' ? ch.view : {};
			if (cv.sheetStyle !== undefined) err(`${where}: retired view.sheetStyle key`);
			const cs = cv.style && typeof cv.style === 'object' ? cv.style : {};
			if (cs.hasAttributes !== undefined) err(`${where}: retired view.style.hasAttributes key`);
			if (cs.sheet !== undefined) err(`${where}: retired view.style.sheet key`);
		}
		const pinned = ch.view && ch.view.pageCount;
		if (pinned !== undefined && pinned !== null) {
			if (Number(pinned) < maxPage) err(`${where}: view.pageCount ${pinned} is below highest set page ${maxPage}`);
			if (data.pages !== undefined && data.pages !== null && Number(data.pages) !== Number(pinned)) {
				err(`${where}: top-level pages ${data.pages} disagrees with view.pageCount ${pinned}`);
			}
		}
	}
}

console.log(`validate: ${errors.length} error(s), ${warnings.length} warning(s)`);
warnings.slice(0, 20).forEach((w) => console.log('  WARN ' + w));
errors.slice(0, 60).forEach((e) => console.log('  ERR ' + e));
process.exit(errors.length ? 1 : 0);
