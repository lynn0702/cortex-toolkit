// Shared data-driven helpers: slot ratings, fixed-name sets.
// Usage: node scripts/functions-tests.js  (exit 1 on failure)
const F = require('../js/functions.ts').characterCurioFunctions;

let pass = 0,
	fail = 0;
function ok(cond, name, extra) {
	if (cond) {
		pass++;
	} else {
		fail++;
		console.log('  FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
	}
}

const paired = { view: { style: { body: 'paired-slots' } } };
const plain = { view: { style: { body: 'default' } } };
const customScale = { view: { style: { body: 'paired-slots' }, subtraitRatingLadder: [6, 8, 10] } };

// ---- slot ratings: secondary slots floor at d6 on standard scales.
{
	ok(JSON.stringify(F.getSubtraitSlotRatings(paired, 0)) === '[4,6,8,10,12]', 'slot 0 keeps the full scale');
	ok(
		JSON.stringify(F.getSubtraitSlotRatings(paired, 1)) === '[6,8,10,12]',
		'slot 1 floors at d6',
		F.getSubtraitSlotRatings(paired, 1),
	);
	ok(JSON.stringify(F.getSubtraitSlotRatings(paired, 2)) === '[6,8,10,12]', 'later slots floor too');
	ok(JSON.stringify(F.getSubtraitSlotRatings(plain, 1)) === '[4,6,8,10,12]', 'floor is paired-slots only');
	ok(JSON.stringify(F.getSubtraitSlotRatings(customScale, 1)) === '[6,8,10]', 'custom scales pass through unfloored');
	ok(JSON.stringify(F.getSubtraitSlotRatings({}, 1)) === '[4,6,8,10,12]', 'missing view falls back to full scale');
}

// ---- fixed-name sets: structural flags and layout styles print on blank sheets.
{
	ok(F.isFixedTraitNamesSet({ view: { fixedNames: true } }) === true, 'explicit view.fixedNames matches');
	ok(F.isFixedTraitNamesSet({ view: { style: { body: 'die-track' } } }) === true, 'die-track body matches');
	ok(F.isFixedTraitNamesSet({ view: { style: { body: 'portrait-ring' } } }) === true, 'portrait-ring body matches');
	ok(F.isFixedTraitNamesSet({ view: { traitColumns: 2 } }) === true, 'multi-column trait set matches');
	ok(F.isFixedTraitNamesSet({ view: { parts: { name: {}, track: {} } } }) === true, 'track-part set matches');
	ok(F.isFixedTraitNamesSet({ name: 'Attributes', view: {} }) === false, 'ordinary name alone does not sniff');
	ok(F.isFixedTraitNamesSet(null) === false && F.isFixedTraitNamesSet(undefined) === false, 'non-objects miss');
}

// ---- isPlayMutableSet (playMutable-only carveout)
{
	ok(
		F.isPlayMutableSet({ name: 'Complications', view: { playMutable: true } }) === true,
		'flagged complication set is play-add/removable',
	);
	ok(
		F.isPlayMutableSet({ name: 'Complications', view: { playMutable: false } }) === false,
		'explicit false is not play-add/removable',
	);
	ok(
		F.isPlayMutableSet({ name: 'Complications' }) === false,
		'unflagged complication set is not play-add/removable (no name sniffing)',
	);
	ok(F.isPlayMutableSet({ name: 'Session Complications' }) === false, 'fuzzy complication name does not match');
	ok(
		F.isPlayMutableSet({ name: 'Custom Stress', view: { style: { body: 'die-track' } } }) === false,
		'die-track set is not play-add/removable (no stress fallback)',
	);
	ok(
		F.isPlayMutableSet({ name: 'Skills', view: { playMutable: true } }) === true,
		'explicit playMutable true wins on any set',
	);
	ok(F.isPlayMutableSet({ name: 'Distinctions' }) === false, 'unflagged set returns false');
	ok(F.isPlayMutableSet(null) === false, 'null trait set returns false');
}

// ---- setPlotPoints & 0.2 validation
{
	const char = {
		plotPoints: 1,
		traitSets: [{ id: 'name', name: 'Name', view: { style: { body: 'name' } }, traits: [] }],
	};
	F.setPlotPoints(char, 2);
	ok(char.plotPoints === 2, 'curiosity.plotPoints updated to 2');
	F.setPlotPoints(char, null);
	ok(char.plotPoints === null, 'curiosity.plotPoints cleared when set to null');
	ok(
		F.isValidCurrentCharacter({ id: 'old-1', name: 'Old', version: '0.1', sets: {} }) === false,
		'0.1 version rejected',
	);
	ok(
		F.isValidCurrentCharacter({ id: 'old-2', name: 'Old', game: 'X', sets: {} }) === false,
		'retired root game rejected',
	);
	ok(
		F.isValidCurrentCharacter({ id: 'cur-1', name: 'Vault', version: '0.2', sets: {} }) === true,
		'0.2 curiosity accepted',
	);
}

// ---- play-only visibility, resolveSetPillar, getPillarLabel, characterCurioSetPresets
{
	const Model = require('../js/model.ts');
	const playOnlyNode = { view: { visibility: 'play-only' } };
	ok(Model.resolveVisibility(playOnlyNode) === 'play-only', 'resolveVisibility recognizes play-only');
	ok(Model.isHiddenIn(playOnlyNode, 'edit') === false, 'play-only is visible in edit');
	ok(Model.isHiddenIn(playOnlyNode, 'play') === false, 'play-only is visible in play');
	ok(Model.isHiddenIn(playOnlyNode, 'print') === true, 'play-only is hidden in print');
	ok(Model.nextVisibility('shown') === 'play-only', 'shown cycles to play-only');
	ok(Model.nextVisibility('play-only') === 'editor-only', 'play-only cycles to editor-only');

	ok(F.resolveSetPillar({ id: 'name' }) === 'prime', 'Name set defaults to prime pillar');
	ok(F.resolveSetPillar({ view: { pillar: 'cyberware' } }) === 'cyberware', 'explicit custom pillar wins');
	ok(F.resolveSetPillar({ view: { visibility: 'play-only' } }) === 'play', 'play-only defaults to play pillar');
	ok(F.resolveSetPillar({ view: { playMutable: true } }) === 'play', 'playMutable defaults to play pillar');
	ok(F.resolveSetPillar({ view: { pillar: 'play' } }) === 'play', 'explicit play pillar works');
	ok(
		F.resolveSetPillar({ view: { style: { body: 'portrait-ring' } } }) === 'prime',
		'portrait-ring defaults to prime pillar',
	);
	ok(F.resolveSetPillar({ view: { style: { body: 'default' } } }) === 'plus', 'default style defaults to plus pillar');

	const charWithLabels = {
		view: { labels: { pillars: { prime: 'Core', cyberware: 'Augments' } } },
	};
	ok(F.getPillarLabel(charWithLabels, 'prime') === 'Core', 'getPillarLabel reads view.labels.pillars');
	ok(F.getPillarLabel(charWithLabels, 'cyberware') === 'Augments', 'getPillarLabel reads custom pillar label');
	ok(F.getPillarLabel(charWithLabels, 'plus') === 'Plus', 'getPillarLabel capitalizes uncustomized key');

	const presets = F.characterCurioSetPresets;
	ok(
		presets &&
			presets['pool'] &&
			presets['trait-track'] &&
			presets['trait-list'] &&
			presets['pip-track'] &&
			presets['framed-ring'] &&
			!presets['cut-corner-block'] &&
			presets['notes'] &&
			presets['divider-line'],
		'7 built-in structural set presets exist (cut-corner-block retired)',
	);
	const inst = F.instantiateSetPreset(presets['pool'], { traitSets: [] }, 1);
	ok(
		inst &&
			inst.name === 'Pool' &&
			inst.traits[0].name === '' &&
			inst.view.pillar === undefined &&
			inst.view.visibility === 'play-only' &&
			inst.view.playMutable === true,
		'instantiateSetPreset clones with empty slot, omits forced play pillar, and assigns id',
	);
	const customTrackTrait = {
		name: 'Physical',
		rating: { type: 'Die', value: [8] },
		traits: [
			{ name: 'Injured', rating: { type: 'Die', value: [6], range: [4, 6, 8, 10, 12] }, view: { part: 'track' } },
		],
	};
	const customTrackSet = {
		name: 'Attributes',
		view: {
			labels: { track: 'Stress' },
			parts: {
				trackLabel: { left: '0%', top: 1, width: '30%', height: 1 },
				track: { left: '30%', top: 1, width: '70%', height: 1 },
			},
		},
		traits: [customTrackTrait],
	};
	ok(
		F.getTrackCompanion(customTrackSet, customTrackTrait)?.name === 'Injured',
		'getTrackCompanion resolves individual view.part=track companion even when renamed away from set track label',
	);

	// ---- Phase 3a: derivePresetId, collision check, saveCustomSetPreset, getTrackScale, renderDieGeometrySVG
	F.setCustomSetPresets([], { notify: false });
	let presetNotifications = 0;
	const unsubPresets = F.onCustomSetPresetsChange(() => {
		presetNotifications++;
	});

	ok(
		F.derivePresetId('  Doom Pool & Stress! ') === 'doom-pool-stress',
		'derivePresetId lowercases and hyphenates label',
	);
	ok(F.hasPresetCollision('Pool') === true, 'hasPresetCollision detects built-in preset collision');
	ok(F.hasPresetCollision('Brand New Card') === false, 'hasPresetCollision passes unused label');

	const customCard = {
		name: 'Ship Damage',
		noun: 'System',
		traits: [
			{
				name: 'Engines',
				rating: { type: 'Die', values: [8] },
				traits: [{ name: 'Wear', rating: { type: 'Die', value: 6, range: [6, 8, 10] } }],
			},
		],
		view: {
			pillar: 'ship',
			labels: { pillars: { ship: 'Starship' }, stress: 'Wear' },
			parts: {
				name: { left: '0%', top: 0, width: '50%', height: 1 },
				rating: { left: '50%', top: 0, width: '50%', height: 1 },
				trackLabel: { left: '0%', top: 1, width: '30%', height: 1 },
				track: { left: '30%', top: 1, width: '70%', height: 1 },
			},
		},
	};

	ok(
		JSON.stringify(F.getTrackScale(customCard)) === '[6,8,10]',
		'getTrackScale resolves first companion range [6,8,10]',
	);
	ok(
		JSON.stringify(
			F.getTrackScale({
				name: 'LadderSet',
				view: { subtraitRatingLadder: [12, 6, 8] },
				traits: [{ name: 'A', traits: [{ name: 'Stress', rating: { type: 'Die', range: [4, 6] } }] }],
			}),
		) === '[6,8,12]',
		'getTrackScale prefers view.subtraitRatingLadder when present and returns sorted copy',
	);
	ok(
		JSON.stringify(
			F.getTrackScale({
				name: 'Bare',
				traits: [{ name: 'A', traits: [{ name: 'AnyTrack', rating: { type: 'Die', range: [4, 6, 8] } }] }],
			}),
		) === '[4,6,8]',
		'getTrackScale falls back to first rated companion range even without matching trackLabel',
	);
	ok(
		JSON.stringify(F.getTrackScale({ name: 'NoTrack', traits: [] })) === '[4,6,8,10,12]',
		'getTrackScale falls back to default [4,6,8,10,12]',
	);

	const savedEntry = F.saveCustomSetPreset(customCard, { label: 'Starship Systems' });
	ok(
		savedEntry && savedEntry.id === 'starship-systems' && savedEntry.label === 'Starship Systems',
		'saveCustomSetPreset derives id from creator label',
	);
	ok(savedEntry && !('blurb' in savedEntry), 'saveCustomSetPreset keeps blurb sparse when omitted');
	ok(F.hasPresetCollision('Starship Systems') === true, 'saved custom preset triggers collision on duplicate label');
	ok(
		F.saveCustomSetPreset(customCard, { label: 'Starship Systems' }) === null,
		'saveCustomSetPreset rejects collision without overwriting',
	);

	// TraitSetEditor quick-save options: disambiguateBuiltIn + overwriteExistingCustom + replaceId
	const builtInNamedSave = F.saveCustomSetPreset(
		{ ...customCard, name: 'Pool' },
		{ disambiguateBuiltIn: true, overwriteExistingCustom: true },
	);
	ok(
		builtInNamedSave && builtInNamedSave.id === 'custom-pool' && builtInNamedSave.label === 'Custom Pool',
		'saveCustomSetPreset disambiguates built-in collision when disambiguateBuiltIn is true',
		builtInNamedSave,
	);
	const overwrittenCustomSave = F.saveCustomSetPreset(
		{ ...customCard, name: 'Custom Pool', noun: 'SysMk2' },
		{ overwriteExistingCustom: true, disambiguateBuiltIn: true },
	);
	ok(
		overwrittenCustomSave &&
			overwrittenCustomSave.id === 'custom-pool' &&
			overwrittenCustomSave.preset.noun === 'SysMk2',
		'saveCustomSetPreset updates existing custom preset in place when overwriteExistingCustom is true',
	);
	const renamedCustomSave = F.saveCustomSetPreset(
		{ ...customCard, name: 'Custom Pool Mk II' },
		{ label: 'Custom Pool Mk II', blurb: 'Renamed blurb', replaceId: 'custom-pool' },
	);
	ok(
		renamedCustomSave &&
			renamedCustomSave.id === 'custom-pool-mk-ii' &&
			renamedCustomSave.blurb === 'Renamed blurb' &&
			!F.getCustomSetPresets().some((p) => p.id === 'custom-pool'),
		'saveCustomSetPreset replaceId renames custom preset in place without self-collision',
	);
	F.deleteCustomSetPreset('custom-pool-mk-ii');

	// Upsert bundle / .card.json entries by static id and skip built-in collisions
	const upserted = F.upsertCustomSetPresets([
		{ id: 'pool', label: 'Pool', preset: customCard },
		{
			id: 'starship-systems',
			label: 'Starship Systems Mk II',
			blurb: 'Updated deck',
			preset: { ...customCard, name: 'Ship Damage Mk II' },
		},
		{
			format: 'character-curio-set',
			version: '0.2',
			traitSet: { name: 'Alien Relic', view: { presetId: 'alien-relic', presetLabel: 'Alien Relic' }, traits: [] },
		},
	]);
	ok(
		upserted.importedCount === 2 && upserted.presets.length === 2,
		'upsertCustomSetPresets upserts non-built-in presets',
		upserted,
	);
	ok(
		upserted.presets.find((p) => p.id === 'starship-systems')?.label === 'Starship Systems Mk II',
		'upsertCustomSetPresets replaces matching static id without duplicating',
	);
	ok(
		upserted.presets.some((p) => p.id === 'alien-relic' && p.label === 'Alien Relic'),
		'upsertCustomSetPresets accepts standalone .card.json export shape',
	);
	const afterDelete = F.deleteCustomSetPreset('alien-relic');
	ok(
		afterDelete.length === 1 && afterDelete[0].id === 'starship-systems',
		'deleteCustomSetPreset removes target entry',
	);
	ok(presetNotifications >= 3, 'onCustomSetPresetsChange fires for save, upsert, and delete', presetNotifications);
	unsubPresets();
	F.setCustomSetPresets([], { notify: false });

	const targetChar = { name: 'Capt. Kirk', traitSets: [] };
	const addedSet = F.instantiateSetPreset(savedEntry, targetChar, 1);
	targetChar.traitSets.push(addedSet);
	ok(
		F.getPillarLabel(targetChar, 'ship') === 'Starship',
		'instantiateSetPreset propagates custom pillar display label onto character',
	);

	const geomSvg = F.renderDieGeometrySVG(8, true);
	ok(
		geomSvg.includes('<svg') && geomSvg.includes('aria-hidden="true"') && !geomSvg.includes('<text'),
		'renderDieGeometrySVG outputs pure geometry SVG without inner text',
	);
	ok(F.renderDieGeometrySVG(8, true) === geomSvg, 'renderDieGeometrySVG returns deterministic cached SVG strings');

	for (const size of [4, 6, 8, 10, 12, 20]) {
		const svg = F.renderDieconSVG(size, true);
		ok(
			svg.includes('class="diecon-numeral"') &&
				svg.includes('<path ') &&
				svg.includes('stroke="none"') &&
				!svg.includes('<text'),
			`renderDieconSVG(${size}) renders Open Sans 800 vector path numerals with stroke="none"`,
		);
		ok(F.renderDieconSVG(size, true) === svg, `renderDieconSVG(${size}) returns deterministic cached SVG strings`);
	}

	const { SELF_HOSTED_FONTS, isSelfHostedFont } = require('../js/self-hosted-fonts.ts');
	const splashFonts = JSON.parse(
		require('node:fs').readFileSync(
			require('node:path').join(__dirname, '..', 'data', 'templates', 'Dreamer_Architect.character.curio.json'),
			'utf8',
		),
	)?.view?.theme?.fonts;
	for (const fam of Object.values(splashFonts || {})) {
		if (typeof fam === 'string' && fam.trim()) {
			ok(
				isSelfHostedFont(fam),
				`splash showcase font "${fam}" from Dreamer_Architect.character.curio.json is registered in SELF_HOSTED_FONTS`,
			);
		}
	}
	ok(
		SELF_HOSTED_FONTS.length >= 3 && !isSelfHostedFont('Cinzel'),
		'SELF_HOSTED_FONTS distinguishes bundled splash fonts from on-demand catalog Google Fonts',
	);

	const customSvg = F.renderDieconSVG(4, true, 'extra" onclick="alert(1)', {
		style: 'custom',
		backgroundType: 'gradient',
		backgroundColor1: '#10b981',
		backgroundColor2: '#047857',
		gradientAngle: 135,
		numeralColor: '#ffffff',
		borderColor: '" onload="alert(1)',
		borderWidth: 3,
	});
	ok(
		customSvg.includes('diecon-custom') &&
			customSvg.includes('<linearGradient') &&
			customSvg.includes('stroke="#000000"') &&
			!customSvg.includes('onclick=') &&
			!customSvg.includes('onload'),
		'renderDieconSVG tags custom styles with diecon-custom, builds gradients, and rejects attribute injection',
	);

	const fs = require('node:fs');
	const path = require('node:path');
	const charCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'character.css'), 'utf8');
	ok(
		/\.trait-set-frame-svg\s*\{[^}]*stroke:\s*var\(--frame-color\)/.test(charCss),
		'.trait-set-frame-svg applies --frame-color stroke to frame SVG only',
	);
	const frameColorBlocks = charCss.match(/\.frame-color-(?:primary|accent|muted|strong|black)\s*\{[^}]*\}/g) || [];
	ok(
		frameColorBlocks.length >= 5 && frameColorBlocks.every((block) => !/\bstroke\s*:/.test(block)),
		'.frame-color-* classes do not declare stroke on container section',
	);

	// ---- Retired usableBy check + 2-arg checkSetPick
	const H = require('../js/character-curio-trait-helpers.ts');
	ok(H.usableBy === undefined, 'usableBy helper is retired from character-curio-trait-helpers');
	ok(
		H.checkSetPick({ name: 'Distinctions', select: 'one', requiresSelect: true }, ['A']).length === 0,
		'checkSetPick validates selection constraints cleanly with 2 args',
	);
	ok(
		H.checkSetPick({ name: 'Distinctions', select: 'one', requiresSelect: true }, ['A', 'B']).length === 1,
		'checkSetPick catches select=one violations',
	);
	ok(
		H.checkSetPick({ name: 'Distinctions', select: 'one', requiresSelect: true }, []).length === 1,
		'checkSetPick catches requiresSelect violations',
	);

	// ---- Slice 3: Curiosity Graph, Wiki-Links, Presets & Pop Out / Pull In ----
	const CG = require('../js/curiosity-graph.ts');
	const { characterCurioSetPresets } = require('../js/functions.ts');
	ok(
		Boolean(characterCurioSetPresets.curiosity) &&
			characterCurioSetPresets.curiosity.preset?.view?.style?.body === 'curiosity',
		'characterCurioSetPresets exposes built-in curiosity set preset',
	);
	const curPresetInstance = F.instantiateSetPreset(characterCurioSetPresets.curiosity, null);
	ok(
		curPresetInstance &&
			curPresetInstance.view?.style?.body === 'curiosity' &&
			curPresetInstance.view?.playMutable === true,
		'instantiateSetPreset("curiosity") builds play-mutable curiosity set',
	);

	const wikiHtml = F.renderText(
		'Visit [[The Sunken Vault]] or [[cur-99|Old Lighthouse]] & [[<img src=x onerror=alert(1)>]]',
	);
	ok(
		wikiHtml.includes('class="curio-wikilink"') &&
			wikiHtml.includes('data-curio-ref="The Sunken Vault"') &&
			wikiHtml.includes('data-curio-ref="cur-99"') &&
			wikiHtml.includes('Old Lighthouse</a>') &&
			!wikiHtml.includes('<img'),
		'renderText renders [[Target]] and [[ID|Label]] wiki-links while escaping HTML injection',
	);

	const embeddedChild = CG.createBlankEmbeddedCuriosity({ id: 'sub-vault', name: 'Sunken Vault', die: 8 });
	embeddedChild.traitSets.push({
		id: 'hazards',
		name: 'Hazards',
		traits: [{ name: 'Crushing Tide', rating: { type: 'Die', value: [10] } }],
	});
	const rootBundle = {
		id: 'root-adv',
		name: 'Harbor Mystery',
		version: '0.2',
		traitSets: [
			{ id: 'name', name: 'Harbor Mystery', view: { style: { body: 'name' } }, traits: [] },
			{
				id: 'locations',
				name: 'Locations',
				traits: [{ name: 'Sunken Vault', ref: 'sub-vault', rating: { type: 'Die', value: [8] } }],
			},
			{
				id: 'featured-loc',
				name: 'Featured',
				ref: 'sub-vault',
				view: { style: { body: 'curiosity' } },
				traits: [],
			},
		],
		curiosities: {
			'sub-vault': embeddedChild,
		},
	};
	ok(
		F.isValidCurrentCharacter(rootBundle),
		'isValidCurrentCharacter accepts 0.2 curiosity bundle with trait/set ref edges',
	);

	F.ensureTraitSetIds(rootBundle);
	F.assignLids(rootBundle);
	ok(
		typeof rootBundle.curiosities['sub-vault'].traitSets[1].traits[0]._lid === 'string',
		'assignLids recurses into embedded curiosities map',
	);
	const layeredBundle = F.toLayeredEntity(rootBundle);
	const rematerializedBundle = F.materializeCharacter(layeredBundle, null);
	ok(
		rematerializedBundle.curiosities &&
			rematerializedBundle.curiosities['sub-vault']?.name === 'Sunken Vault' &&
			rematerializedBundle.traitSets[1]?.traits[0]?.ref === 'sub-vault' &&
			rematerializedBundle.traitSets[2]?.ref === 'sub-vault',
		'toLayeredEntity and materializeCharacter round-trip curiosities map + trait.ref + traitSet.ref',
	);

	const rosterList = [rootBundle];
	const popped = CG.popOutFromRoot(rootBundle, 'sub-vault', rosterList);
	ok(
		popped && popped.id === 'sub-vault' && rosterList.length === 2 && rootBundle.curiosities === undefined,
		'popOutFromRoot promotes embedded curiosity to top-level roster preserving UUID',
	);
	const pulled = CG.pullInToRoot(rootBundle, 'sub-vault', rosterList);
	ok(
		pulled &&
			pulled.id === 'sub-vault' &&
			rosterList.length === 1 &&
			rootBundle.curiosities['sub-vault']?.name === 'Sunken Vault',
		'pullInToRoot moves top-level curiosity back into host root bundle preserving UUID',
	);
}

console.log(`functions-tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
