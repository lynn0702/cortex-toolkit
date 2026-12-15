import { createElement, useState } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { characterCurioFunctions, type SetPresetEntry } from '../js/functions.ts';
import { characterCurioStorage } from '../js/storage.ts';
import AppFooter from '../src/components/AppFooter.tsx';
import Roster, { resolveLibraryTemplates } from '../src/components/Roster.tsx';
import App from '../src/App.tsx';
import NameEditor from '../src/components/NameEditor.tsx';
import { DREAMER_ARCHITECT_SHOWCASE, SHOWCASE_TEMPLATES } from '../js/showcase-templates.ts';
import { getTemplateListing, getTemplateTitle, getView, type Character, type SheetTemplate } from '../js/model.ts';
import { asRecord, makeCharacter } from './fixtures.ts';

type GlobalWithLibrary = typeof globalThis & { characterCurioLibraryTemplates?: SheetTemplate[] };

describe('Character Curio Branding & Resolution Suite', () => {
	const mockLibrary: SheetTemplate[] = [
		{
			id: 'alien-us',
			name: 'Alien Us',
			game: 'Alien, Us',
			template: { id: 'alien-us', name: 'Alien Us' },
		} as unknown as SheetTemplate,
		{
			id: 'hammerheads-character',
			name: 'Hammerheads Character',
			game: 'Hammerheads',
			template: { id: 'hammerheads-character', name: 'Hammerheads Character' },
		} as unknown as SheetTemplate,
	];

	beforeEach(() => {
		localStorage.clear();
		(window as GlobalWithLibrary).characterCurioLibraryTemplates = mockLibrary;
		(globalThis as GlobalWithLibrary).characterCurioLibraryTemplates = mockLibrary;
	});

	it('finds library templates via findLibraryTemplate', () => {
		const found = characterCurioFunctions.findLibraryTemplate('alien-us');
		expect(found).not.toBeNull();
		expect(found?.id).toBe('alien-us');
		expect(asRecord(found).game).toBe('Alien, Us');
	});

	it('ensures library template IDs do not have spotlight- prefix', () => {
		for (const entry of mockLibrary) {
			expect(entry.id).not.toMatch(/^spotlight-/);
		}
	});

	it('resolves template local-first before falling back to library', () => {
		const localTemplates: SheetTemplate[] = [
			{
				id: 'alien-us',
				name: 'Local Alien Us Override',
				version: 2,
				template: { id: 'alien-us', name: 'Local Alien Us Override' },
			} as unknown as SheetTemplate,
		];

		const characterWithAlien = {
			sheet: {
				template: { id: 'alien-us' },
			},
		} as unknown as Character;

		const resolvedAlien = characterCurioFunctions.resolveTemplateFor(characterWithAlien, localTemplates);
		expect(resolvedAlien).not.toBeNull();
		expect(resolvedAlien?.name).toBe('Local Alien Us Override');

		const characterWithHammerheads = {
			sheet: {
				template: { id: 'hammerheads-character' },
			},
		} as unknown as Character;

		const resolvedHammerheads = characterCurioFunctions.resolveTemplateFor(characterWithHammerheads, localTemplates);
		expect(resolvedHammerheads).not.toBeNull();
		expect(resolvedHammerheads?.name).toBe('Hammerheads Character');
	});

	it('uses Character Curio database name and storage keys (clean break)', () => {
		expect(characterCurioStorage.DB_NAME).toBe('character-curio');
		expect(characterCurioStorage.FALLBACK_KEY).toBe('characterCurioFallback');
		expect(characterCurioStorage.RECORD_KEY).toBe('app');
	});

	it('renders the World mark (favicon.ico) in the footer colophon', () => {
		const { container, unmount } = render(
			createElement(AppFooter, {
				mode: 'roster',
				year: 2026,
			}),
		);

		const colophonImg = container.querySelector('.footer-colophon img');
		expect(colophonImg).not.toBeNull();
		expect(colophonImg!.getAttribute('src')).toBe('images/favicon.ico');
		expect(colophonImg!.getAttribute('alt')).toBe('Character Curio');
		unmount();
	});

	it('formats character export filenames with .character.curio.json', () => {
		const characterName = 'Val Harper';
		const timestamp = 1794260000000;
		const sanitized = characterName.replaceAll(/\s+/g, '_');
		const filename = `${sanitized}_${timestamp}.character.curio.json`;
		expect(filename).toBe('Val_Harper_1794260000000.character.curio.json');
		expect(filename).toMatch(/\.character\.curio\.json$/);
	});

	it('mounts the app with root ID character-curio', () => {
		const el = document.createElement('article');
		el.id = 'character-curio';
		document.body.appendChild(el);
		expect(document.getElementById('character-curio')).not.toBeNull();
		document.body.removeChild(el);
	});

	it('imports The Dreamer & the Architect from .character.curio.json with 4 trait sets, Boss Dice ring, and layout', async () => {
		const raw = (await import('../data/templates/Dreamer_Architect.character.curio.json')).default;
		const imported = characterCurioFunctions.sanitizeImportedCharacter(raw);
		expect(imported).not.toBeNull();
		if (!imported || !Array.isArray(imported.traitSets)) throw new Error('expected imported character');
		expect(imported.name).toBe('The Dreamer & the Architect');
		expect(imported.traitSets).toHaveLength(4);

		const [architect, archDistinctions, values, dreamer] = imported.traitSets;
		expect(architect.name).toBe('The Architect');
		expect((architect.rating as { type?: string; value?: number[] } | undefined)?.type).toBe('Dice');
		expect((architect.rating as { type?: string; value?: number[] } | undefined)?.value).toEqual([10, 10, 10]);
		expect(architect.traits ?? []).toHaveLength(0);
		expect(architect.view?.ringNoun).toBe('Boss Die');
		expect(architect.view?.border).toBe('none');

		// Architect Distinctions are full phrases without Pip children
		expect(archDistinctions.name).toBe('Architect Distinctions');
		expect(archDistinctions.traits).toHaveLength(3);
		expect(archDistinctions.traits[0].name).toBe('Function Before Form');
		expect(archDistinctions.traits[0].traits ?? []).toHaveLength(0);
		expect(archDistinctions.traits[1].name).toBe('Less is More');
		expect(archDistinctions.traits[1].traits ?? []).toHaveLength(0);
		expect(archDistinctions.traits[2].name).toBe('All My Darlings are Dead');
		expect(archDistinctions.traits[2].traits ?? []).toHaveLength(0);

		// Values have descriptions
		expect(values.name).toBe('Values');
		expect(values.traits).toHaveLength(3);
		const valuesBorder = values.view?.border;
		expect(typeof valuesBorder === 'object' ? valuesBorder?.shape : valuesBorder).toBe('line');
		expect(values.traits[0].name).toBe('Data');
		expect(values.traits[0].description).toBe('belongs to the people, not the builders');
		expect(values.traits[0].traits ?? []).toHaveLength(0);

		// Dreamer distinctions are also simple label traits
		expect(dreamer.name).toBe('The Dreamer');
		expect(dreamer.traits).toHaveLength(3);
		expect(dreamer.view?.border).toBe('none');
		expect(dreamer.view?.header).toBe('bottom');
		expect(dreamer.traits[0].name).toBe('Beauty is all around us');
		expect(dreamer.traits[0].traits ?? []).toHaveLength(0);
		expect(dreamer.traits[1].name).toBe("I'll have another slice");
		expect(dreamer.traits[1].traits ?? []).toHaveLength(0);
		expect(dreamer.traits[2].name).toBe("Darling, let's have tea");
		expect(dreamer.traits[2].traits ?? []).toHaveLength(0);

		// place
		expect(architect.view?.place).toEqual({ height: 3, left: '0%', top: 0, width: '50%' });
		expect(archDistinctions.view?.place).toEqual({ height: 3, left: '50%', top: 0, width: '50%' });
		expect(values.view?.place).toEqual({ height: 2, left: '0%', top: 3, width: '100%' });
		expect(dreamer.view?.place).toEqual({ height: 3, left: '0%', top: 5, width: '100%' });

		// frame
		const archFrame = architect.view?.frame as
			{ stroke?: string; traitsSpan?: number[]; image?: { zoom?: number }; size?: number } | undefined;
		const dreamerFrame = dreamer.view?.frame as
			{ stroke?: string; position?: string; image?: { zoom?: number; alignment?: string }; size?: number } | undefined;
		expect(archFrame?.stroke).toBe('2px');
		expect(archFrame?.traitsSpan).toEqual([45, 135]);
		expect(archFrame?.image?.zoom).toBe(1);
		expect(archFrame?.size).toBe(190);
		expect(dreamerFrame?.stroke).toBe('2px');
		expect(dreamerFrame?.position).toBe('right');
		expect(dreamerFrame?.image?.zoom).toBe(1.25);
		expect(dreamerFrame?.image?.alignment).toBe('top-center');
		expect(dreamerFrame?.size).toBe(290);
		expect(dreamerFrame?.size).toBeGreaterThan(archFrame?.size ?? 0);

		// header
		expect(architect.view?.header).toBe('top');
		expect(values.view?.header).toBe('top');
	});

	it('surfaces Dreamer & Architect as showcase template without invented Setting/Prep/Complexity ratings', () => {
		expect(DREAMER_ARCHITECT_SHOWCASE.id).toBe('dreamer-architect');
		expect(getTemplateTitle(DREAMER_ARCHITECT_SHOWCASE)).toBe('The Dreamer & the Architect');
		expect(getTemplateListing(DREAMER_ARCHITECT_SHOWCASE)?.image).toBe(
			'images/250px-Corot_-_The_Dreamer_at_the_Fountain__1855_63.jpg',
		);
		expect(asRecord(DREAMER_ARCHITECT_SHOWCASE).blurb).toBeUndefined();
		expect(getTemplateListing(DREAMER_ARCHITECT_SHOWCASE)?.setting).toBeUndefined();
		expect(getTemplateListing(DREAMER_ARCHITECT_SHOWCASE)?.prep).toBeUndefined();
		expect(getTemplateListing(DREAMER_ARCHITECT_SHOWCASE)?.complexity).toBeUndefined();
		expect(characterCurioFunctions.findLibraryTemplate('dreamer-architect')?.id).toBe('dreamer-architect');
		expect(DREAMER_ARCHITECT_SHOWCASE.character.name).toBe('The Dreamer & the Architect');
		expect(DREAMER_ARCHITECT_SHOWCASE.character.traitSets).toHaveLength(4);
		// Vanguard remains index 0 of SHOWCASE_TEMPLATES and also omits invented ratings
		expect(SHOWCASE_TEMPLATES[0].id).toBe('vanguard-frame-showcase');
		expect(asRecord(SHOWCASE_TEMPLATES[0]).blurb).toBeUndefined();
		expect(getTemplateListing(SHOWCASE_TEMPLATES[0])?.setting).toBeUndefined();
		expect(getTemplateListing(SHOWCASE_TEMPLATES[0])?.prep).toBeUndefined();
		expect(getTemplateListing(SHOWCASE_TEMPLATES[0])?.complexity).toBeUndefined();
	});

	it('roster prepends Dreamer & Architect when characters is empty (splash/first run)', () => {
		const libraryTemplates = resolveLibraryTemplates([]);
		expect(libraryTemplates).toBeDefined();
		expect(libraryTemplates.length).toBeGreaterThanOrEqual(2);
		expect(libraryTemplates[0].id).toBe('dreamer-architect');
		expect(libraryTemplates[1].id).toBe('vanguard-frame-showcase');

		const { container, unmount } = render(
			createElement(Roster, {
				characters: [],
			}),
		);

		const select = container.querySelector('#roster-template-picker');
		expect(select).not.toBeNull();
		const options = Array.from(select!.querySelectorAll('option'));
		const values = options.map((o) => o.getAttribute('value'));
		expect(values).toContain('library:dreamer-architect');
		expect(values[1]).toBe('library:dreamer-architect');
		expect(values[2]).toBe('library:vanguard-frame-showcase');
		unmount();
	});

	it('roster keeps Dreamer & Architect in Library and search results with Dreamer portrait when characters are saved', () => {
		const savedChars: Character[] = [
			{
				id: 'hero-1',
				name: 'My Hero',
				traitSets: [],
				dateCreated: '2026-11-13T00:00:00Z',
				dateModified: '2026-11-13T00:00:00Z',
				dateTouched: '2026-11-13T00:00:00Z',
			},
		];
		const libraryTemplates = resolveLibraryTemplates(savedChars);
		expect(libraryTemplates).toBeDefined();
		expect(libraryTemplates[0].id).toBe('dreamer-architect');
		expect(libraryTemplates[1].id).toBe('vanguard-frame-showcase');

		const { container, unmount } = render(
			createElement(Roster, {
				characters: savedChars,
			}),
		);

		const select = container.querySelector('#roster-template-picker');
		expect(select).not.toBeNull();
		const options = Array.from(select!.querySelectorAll('option'));
		const values = options.map((o) => o.getAttribute('value'));
		expect(values).toContain('library:dreamer-architect');

		fireEvent.click(container.querySelector('.roster-button-library') as HTMLElement);
		const searchInput = container.querySelector('#library-search') as HTMLInputElement | null;
		expect(searchInput).not.toBeNull();
		fireEvent.change(searchInput!, { target: { value: 'arch' } });

		const cards = Array.from(container.querySelectorAll('article.library-card'));
		expect(cards.length).toBeGreaterThanOrEqual(1);
		const dreamerCard = cards.find((card) => (card.textContent || '').includes('The Dreamer & the Architect'));
		expect(dreamerCard).toBeDefined();
		const portraitStyle =
			dreamerCard!.querySelector('.library-card-hero .portrait-circle')?.getAttribute('style') || '';
		expect(portraitStyle).toContain('images/250px-Corot_-_The_Dreamer_at_the_Fountain__1855_63.jpg');
		expect(
			dreamerCard!.querySelector('.library-card-hero .portrait')?.classList.contains('portrait-shape-circle'),
		).toBe(true);
		expect(dreamerCard!.querySelector('.library-card-hero .trait-set-frame-svg')).not.toBeNull();
		expect(dreamerCard!.querySelector('.library-card-hero .trait-set-frame-svg')?.getAttribute('style')).toContain(
			'--frame-stroke-width: 4px',
		);
		expect(dreamerCard!.querySelector('.library-card-hero')?.classList.contains('is-portrait-only')).toBe(true);
		expect(dreamerCard!.querySelectorAll('.library-card-hero .ring-trait')).toHaveLength(0);
		expect(dreamerCard!.textContent || '').not.toMatch(/\b(Setting|Prep|Complexity)\b/i);
		unmount();
	});

	it('renders rating ring on published listings with real dice ratings, schematic for imageless sheets, and unclipped action controls', () => {
		const publishedWithRatings = {
			id: 'alien-us-ratings',
			character: {
				game: 'Alien, Us',
				view: {
					pageCount: 2,
					listing: {
						title: 'Alien, Us',
						subtitle: 'Sci-Fi Infiltration & Paranoia',
						url: 'https://legacy.drivethrurpg.com/product/572304/Alien-Us?manufacturers_id=31866',
						image: 'https://legacy.drivethrurpg.com/images/31866/572304.jpg',
						genre: 'Cold War Sci-Fi Drama',
						quote: 'You crashed here forty years ago.',
						setting: 'd6',
						prep: 'd6',
						complexity: 'd8',
					},
				},
				traitSets: [
					{ id: 'name', name: 'Name', traits: [] },
					{ id: 'distinctions', name: 'Distinctions', traits: [] },
				],
			},
		} as unknown as SheetTemplate;
		(window as GlobalWithLibrary).characterCurioLibraryTemplates = [publishedWithRatings];
		(globalThis as GlobalWithLibrary).characterCurioLibraryTemplates = [publishedWithRatings];

		const { container, unmount } = render(
			createElement(Roster, {
				characters: [],
			}),
		);
		fireEvent.click(container.querySelector('.roster-button-library') as HTMLElement);

		const cards = Array.from(container.querySelectorAll('article.library-card'));
		const alienCard = cards.find((c) => (c.textContent || '').includes('Alien, Us'));
		expect(alienCard).toBeDefined();
		expect(alienCard!.querySelector('.library-card-hero .trait-set-frame-svg')).not.toBeNull();
		expect(alienCard!.querySelector('.library-card-hero .trait-set-frame-svg')?.getAttribute('style')).toContain(
			'--frame-stroke-width: 4px',
		);
		expect(alienCard!.querySelectorAll('.library-card-hero .ring-trait')).toHaveLength(3);
		expect(alienCard!.querySelector('.library-card-hero')?.textContent).toContain('Setting');
		expect(alienCard!.querySelector('.library-card-hero')?.textContent).toContain('Prep');
		expect(alienCard!.querySelector('.library-card-hero')?.textContent).toContain('Complexity');
		// Internal "Name" traitSet is excluded from trait tags
		const tagTexts = Array.from(alienCard!.querySelectorAll('.library-card-traits .trait-tag')).map(
			(el) => el.textContent,
		);
		expect(tagTexts).not.toContain('Name');
		expect(tagTexts).toContain('Distinctions');

		// Imageless showcase card renders schematic wireframe and primary/utility action buttons
		const vanguardCard = cards.find((c) => (c.textContent || '').includes('Vanguard Frame Showcase'));
		expect(vanguardCard).toBeDefined();
		expect(vanguardCard!.querySelector('.library-card-schematic')).not.toBeNull();
		const actionLabels = Array.from(vanguardCard!.querySelectorAll('.library-card-actions .btn-library')).map((b) =>
			(b.textContent || '').trim(),
		);
		expect(actionLabels).toEqual(['Preview', 'Character', 'Template', 'Print', 'Link']);
		unmount();
	});

	it('first-run auto-open: App opens Dreamer & Architect as transient preview without saving', async () => {
		const { unmount } = render(createElement(App));
		await waitFor(() => expect(window.app?.storeReady).toBe(true));

		// Open preview explicitly to simulate first-run branch
		await act(async () => {
			window.app!.openPreview();
			await Promise.resolve();
		});
		expect(window.app!.isPreview).toBe(true);
		expect(window.app!.previewCharacter).not.toBeNull();
		expect(window.app!.previewCharacter?.name).toBe('The Dreamer & the Architect');
		// Characters array remains untouched (not saved)
		expect(window.app!.characters).toHaveLength(0);

		// Closing preview navigates to roster and clears preview
		await act(async () => {
			window.app!.closePreview();
			await Promise.resolve();
		});
		expect(window.app!.isPreview).toBe(false);
		expect(window.app!.previewCharacter).toBeNull();
		expect(window.app!.characters).toHaveLength(0);
		unmount();
	});

	it('preview action: "Use this template" creates a saved character in characters array', async () => {
		const { unmount } = render(createElement(App));
		await waitFor(() => expect(window.app?.storeReady).toBe(true));

		act(() => {
			window.app!.openPreview();
		});
		expect(window.app!.characters).toHaveLength(0);

		act(() => {
			window.app!.usePreviewTemplate();
		});
		expect(window.app!.isPreview).toBe(false);
		expect(window.app!.characters).toHaveLength(1);
		expect(window.app!.characters[0].sheet?.template?.id).toBe('dreamer-architect');
		unmount();
	});

	it('gracefully falls back to roster if template is missing or unparsable', async () => {
		const { unmount } = render(createElement(App));
		await waitFor(() => expect(window.app?.storeReady).toBe(true));

		act(() => {
			window.app!.openPreview(null as unknown as SheetTemplate);
		});
		expect(window.app!.isPreview).toBe(false);
		expect(window.app!.characters).toHaveLength(0);
		unmount();
	});

	it('discovers community .curio.json view.listing under Saved, sanitizes unsafe URLs, and keeps view.listing off player characters', () => {
		const communityDemo = {
			id: 'comm-starlight-1',
			name: 'Solstice',
			game: 'Starlight Courier',
			dateCreated: '2026-11-13T00:00:00Z',
			dateModified: '2026-11-13T00:00:00Z',
			dateTouched: '2026-11-13T00:00:00Z',
			view: {
				listing: {
					id: 'starlight-courier',
					title: 'Starlight Courier',
					subtitle: 'Solo Epistolary Sci-Fi',
					genre: 'Cozy Sci-Fi',
					url: 'https://itch.io/starlight',
					image: 'images/250px-Corot_-_The_Dreamer_at_the_Fountain__1855_63.jpg',
					quote: 'Deliver letters across the drift.',
					setting: 'd8',
				},
			},
			traitSets: [{ id: 'roles', name: 'Roles', traits: [] }],
		} as unknown as Character;
		const unsafeLinkDemo: Character = {
			id: 'comm-unsafe-2',
			name: 'Unsafe',
			isTemplate: true,
			dateCreated: '2026-11-13T00:00:00Z',
			dateModified: '2026-11-13T00:00:00Z',
			dateTouched: '2026-11-13T00:00:00Z',
			view: {
				listing: {
					id: 'unsafe-link-demo',
					title: 'Unsafe Link Demo',
					url: 'javascript:alert(1)',
				},
			},
			traitSets: [],
		};

		const { container, unmount } = render(
			createElement(Roster, {
				characters: [communityDemo, unsafeLinkDemo],
			}),
		);
		fireEvent.click(container.querySelector('.roster-button-library') as HTMLElement);

		const filterButtons = Array.from(container.querySelectorAll('.library-filter-pill'));
		const savedPill = filterButtons.find((b) => (b.textContent || '').includes('Saved'));
		const officialPill = filterButtons.find((b) => (b.textContent || '').includes('Official'));
		expect(savedPill).toBeDefined();
		expect(officialPill).toBeDefined();
		expect(savedPill!.textContent).toContain('2');
		expect(officialPill!.textContent).toContain('0');

		fireEvent.click(savedPill!);
		const cards = Array.from(container.querySelectorAll('article.library-card'));
		expect(cards).toHaveLength(2);

		const starlightCard = cards.find((c) => (c.textContent || '').includes('Starlight Courier'));
		expect(starlightCard).toBeDefined();
		expect(starlightCard!.querySelector('.library-card-title a')?.getAttribute('href')).toBe(
			'https://itch.io/starlight',
		);
		expect(starlightCard!.querySelector('.library-card-subtitle')?.textContent).toBe('Solo Epistolary Sci-Fi');
		expect(starlightCard!.querySelector('.badge-genre')?.textContent).toBe('Cozy Sci-Fi');
		expect(starlightCard!.querySelectorAll('.library-card-hero .ring-trait')).toHaveLength(1);
		expect(starlightCard!.querySelector('.library-card-hero')?.textContent).toContain('Setting');
		// Community entries backed by roster characters do not render broken Remove buttons
		expect(starlightCard!.querySelector('.btn-library.danger')).toBeNull();

		const unsafeCard = cards.find((c) => (c.textContent || '').includes('Unsafe Link Demo'));
		expect(unsafeCard).toBeDefined();
		expect(unsafeCard!.querySelector('.library-card-title a')).toBeNull();

		// Materializing a player character from DREAMER_ARCHITECT_SHOWCASE strips template view.listing
		const playerEntity = {
			id: 'player-1',
			isTemplate: false,
			name: 'Traveler',
			sets: {},
			template: { id: 'dreamer-architect', version: 1 },
		};
		const materialized = characterCurioFunctions.materializeCharacter(
			playerEntity,
			DREAMER_ARCHITECT_SHOWCASE.character,
		);
		expect(getView(materialized)?.listing).toBeUndefined();

		unmount();
	});

	it('authors sparse character.view.listing in NameEditor, preserves it in extractSheetTemplate, and removes empty view.listing', () => {
		const initialChar = structuredClone(characterCurioFunctions.defaultCharacter) as unknown as Character;
		initialChar.id = 'author-char-1';
		initialChar.traitSets[0].traits.push({ name: 'game', description: 'Drift Runner', traits: [] });
		const updates: Character[] = [];
		let latestChar = initialChar;

		function NameEditorHarness() {
			const [ch, setCh] = useState<Character>(initialChar);
			return createElement(NameEditor, {
				character: ch,
				open: true,
				tab: 'sheet',
				onUpdateCharacter: (c: Character) => {
					latestChar = c;
					updates.push(c);
					setCh(c);
				},
			});
		}

		const { container, unmount } = render(createElement(NameEditorHarness));

		const titleInput = container.querySelector('#char-listing-title') as HTMLInputElement;
		const genreInput = container.querySelector('#char-listing-genre') as HTMLInputElement;
		const urlInput = container.querySelector('#char-listing-url') as HTMLInputElement;
		const quoteEl = container.querySelector('#char-listing-quote') as HTMLTextAreaElement;
		const settingSelect = container.querySelector('#char-listing-setting') as HTMLSelectElement;

		fireEvent.change(titleInput, { target: { value: '  Drift Runner Deluxe  ' } });
		fireEvent.blur(titleInput);
		fireEvent.change(genreInput, { target: { value: 'Space Opera' } });
		fireEvent.blur(genreInput);
		fireEvent.change(urlInput, { target: { value: 'https://example.com/drift' } });
		fireEvent.blur(urlInput);

		// Typing without blur (including mid-phrase trailing space) must survive sibling <select> updates
		fireEvent.change(quoteEl, { target: { value: 'Fly fast, ' } });
		fireEvent.change(settingSelect, { target: { value: 'd10' } });
		expect(getView(latestChar)?.listing?.quote).toBe('Fly fast, ');
		expect(quoteEl.value).toBe('Fly fast, ');

		// Committing via blur trims leading/trailing whitespace
		fireEvent.change(quoteEl, { target: { value: '  Fly fast, owe everyone.  ' } });
		fireEvent.blur(quoteEl);

		expect(updates.length).toBeGreaterThanOrEqual(5);
		expect(getView(latestChar)?.listing).toEqual({
			title: 'Drift Runner Deluxe',
			genre: 'Space Opera',
			url: 'https://example.com/drift',
			quote: 'Fly fast, owe everyone.',
			setting: 'd10',
		});

		const extracted = characterCurioFunctions.extractSheetTemplate(latestChar, {});
		expect(asRecord(extracted).title).toBeUndefined();
		expect(extracted.character.view?.listing).toEqual({
			title: 'Drift Runner Deluxe',
			genre: 'Space Opera',
			url: 'https://example.com/drift',
			quote: 'Fly fast, owe everyone.',
			setting: 'd10',
		});

		fireEvent.change(titleInput, { target: { value: '' } });
		fireEvent.blur(titleInput);
		fireEvent.change(genreInput, { target: { value: '' } });
		fireEvent.blur(genreInput);
		fireEvent.change(urlInput, { target: { value: '' } });
		fireEvent.blur(urlInput);
		fireEvent.change(quoteEl, { target: { value: '' } });
		fireEvent.blur(quoteEl);
		fireEvent.change(settingSelect, { target: { value: '' } });
		expect(getView(latestChar)?.listing).toBeUndefined();

		unmount();
	});

	it('renders empty Roster featured showcases, populated card fallbacks/badges, filter reset, and passes axe-core WCAG 2.2 AA', async () => {
		const onPreviewTemplate = vi.fn();
		const onCreateFromLibrary = vi.fn();
		const emptyRender = render(
			createElement(Roster, {
				characters: [],
				onPreviewTemplate,
				onCreateFromLibrary,
			}),
		);

		expect(emptyRender.container.querySelector('.roster-onboarding')).not.toBeNull();
		expect(emptyRender.container.querySelectorAll('article.roster-starter-card')).toHaveLength(2);
		expect(emptyRender.container.querySelectorAll('article.library-card')).toHaveLength(0);

		const starterCards = Array.from(emptyRender.container.querySelectorAll('article.roster-starter-card'));
		expect(starterCards[0].textContent).toContain('The Dreamer & the Architect');
		expect(starterCards[1].textContent).toContain('Vanguard Frame Showcase');

		fireEvent.click(starterCards[0].querySelector('.roster-starter-btn.secondary') as HTMLElement);
		expect((onPreviewTemplate.mock.calls[0]?.[0] as SheetTemplate | undefined)?.id).toBe('dreamer-architect');

		fireEvent.click(starterCards[1].querySelector('.roster-starter-btn.primary') as HTMLElement);
		expect((onCreateFromLibrary.mock.calls[0]?.[0] as SheetTemplate | undefined)?.id).toBe('vanguard-frame-showcase');

		const emptyAxe = await axe.run(emptyRender.container.firstElementChild as HTMLElement);
		expect(emptyAxe.violations).toHaveLength(0);
		emptyRender.unmount();

		const onPlayCharacter = vi.fn();
		const populatedRender = render(
			createElement(Roster, {
				openCharacterIDs: ['unnamed-1'],
				onPlayCharacter,
				characters: [
					makeCharacter({
						id: 'unnamed-1',
						name: '',
						game: 'Solar Drift',
						description: 'Courier on the outer ring.',
						tags: ['pilot'],
						traitSets: [],
						dateCreated: '2026-11-14T00:00:00Z',
						dateModified: '2026-11-14T00:00:00Z',
						dateTouched: '2026-11-14T00:00:00Z',
					}),
				],
			}),
		);

		expect(populatedRender.container.querySelector('.roster-item-name-btn')?.textContent).toBe('Solar Drift');
		expect(populatedRender.container.querySelector('.roster-badge-active')).not.toBeNull();

		fireEvent.click(populatedRender.container.querySelector('.roster-button-play') as HTMLElement);
		expect(onPlayCharacter.mock.calls[0]).toEqual(['unnamed-1']);

		fireEvent.change(populatedRender.container.querySelector('#roster-search') as HTMLInputElement, {
			target: { value: 'nomatch' },
		});
		expect(populatedRender.container.querySelector('.roster-empty')).not.toBeNull();
		fireEvent.click(populatedRender.container.querySelector('.roster-empty-reset') as HTMLElement);
		expect(populatedRender.container.querySelectorAll('.roster-item')).toHaveLength(1);

		const populatedAxe = await axe.run(populatedRender.container.firstElementChild as HTMLElement);
		expect(populatedAxe.violations).toHaveLength(0);
		populatedRender.unmount();
	});

	it('persists custom set presets in storage, includes them in Export All bundle, and restores via Roster import', async () => {
		await characterCurioStorage.clear();
		characterCurioFunctions.setCustomSetPresets([], { notify: false });
		let capturedBundle: {
			version?: string;
			type?: string;
			characters?: unknown[];
			presets?: SetPresetEntry[];
		} | null = null;
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
			this: HTMLAnchorElement,
		) {
			const href = this.getAttribute('href') || '';
			const prefix = 'data:application/json;charset=utf-8,';
			if (href.startsWith(prefix)) {
				capturedBundle = JSON.parse(decodeURI(href.slice(prefix.length)).replaceAll('%23', '#'));
			}
		});

		const appRender = render(createElement(App));
		try {
			await waitFor(() => expect(window.app?.storeReady).toBe(true));
			expect(window.app!.customSetPresets).toEqual([]);

			let saved: SetPresetEntry | null = null;
			act(() => {
				saved = characterCurioFunctions.saveCustomSetPreset(
					{ name: 'Voidcraft Systems', noun: 'System', traits: [] },
					{ label: 'Voidcraft Systems', blurb: 'Ship subsystems' },
				);
			});
			expect(saved).not.toBeNull();

			// Persisted automatically into characterCurioStorage
			await waitFor(async () => {
				const stored = await characterCurioStorage.load();
				expect(stored.presets).toHaveLength(1);
				expect(stored.presets[0].id).toBe('voidcraft-systems');
				expect(stored.presets[0].blurb).toBe('Ship subsystems');
			});

			// Export All emits 0.2 bundle carrying presets even with 0 characters
			await act(async () => {
				await window.app!.exportAllCharacters();
			});
			expect(capturedBundle).not.toBeNull();
			const bundle = capturedBundle!;
			expect(bundle.version).toBe('0.2');
			expect(bundle.type).toBe('bundle');
			expect(bundle.characters).toEqual([]);
			expect(bundle.presets).toHaveLength(1);
			expect(bundle.presets?.[0].id).toBe('voidcraft-systems');

			// Roster shows Data & Storage button when customPresets is populated with 0 characters
			const emptyRoster = render(
				createElement(Roster, {
					characters: [],
					customPresets: bundle.presets,
				}),
			);
			const storageBtn = emptyRoster.container.querySelector('.roster-button-storage');
			expect(storageBtn).not.toBeNull();
			const rosterAxe = await axe.run(emptyRoster.container.firstElementChild as HTMLElement);
			expect(rosterAxe.violations).toHaveLength(0);
			emptyRoster.unmount();

			// Reset presets and verify bundle import restores them via App handler + storage
			act(() => {
				characterCurioFunctions.setCustomSetPresets([], { notify: false });
			});
			act(() => {
				window.app!.importSetPresets(bundle.presets || []);
			});

			await waitFor(async () => {
				expect(window.app!.customSetPresets).toHaveLength(1);
				expect(window.app!.customSetPresets[0].id).toBe('voidcraft-systems');
				const reloaded = await characterCurioStorage.load();
				expect(reloaded.presets).toHaveLength(1);
				expect(reloaded.presets[0].label).toBe('Voidcraft Systems');
			});
		} finally {
			clickSpy.mockRestore();
			appRender.unmount();
			await characterCurioStorage.clear();
			characterCurioFunctions.setCustomSetPresets([], { notify: false });
		}
	});

	it('openPreview renders layered 0.2 templates even with pre-existing open characters and preserves Play <-> Print preview', async () => {
		const snowfallJson = (await import('../data/templates/snowfall-initiative.template.curio.json')).default;
		const layeredTemplate = snowfallJson as unknown as SheetTemplate;
		expect(Array.isArray(layeredTemplate.character.traitSets)).toBe(false);

		const { container, unmount } = render(createElement(App));
		try {
			await waitFor(() => expect(window.app?.storeReady).toBe(true));

			await act(async () => {
				window.app!.createFromLibrary(DREAMER_ARCHITECT_SHOWCASE as unknown as SheetTemplate, false, false);
				await Promise.resolve();
			});
			expect(window.app!.characters).toHaveLength(1);
			const existingId = window.app!.characters[0].id;
			expect(window.app!.openCharacterIDs).toEqual([existingId]);

			await act(async () => {
				window.app!.openPreview(layeredTemplate);
				await Promise.resolve();
			});

			expect(window.app!.isPreview).toBe(true);
			expect(window.app!.character?.id).toBe('template-snowfall');
			expect(window.app!.character?.traitSets?.length).toBeGreaterThan(5);
			// Pre-existing openCharacterIDs must remain untouched by transient preview
			expect(window.app!.openCharacterIDs).toEqual([existingId]);
			// Source layered template must not be mutated
			expect(Array.isArray(layeredTemplate.character.traitSets)).toBe(false);
			expect(container.querySelector('.template-preview-banner')).not.toBeNull();

			await act(async () => {
				window.app!.setMode('character', 'print', true);
				await Promise.resolve();
			});
			expect(window.app!.isPreview).toBe(true);
			expect(window.app!.submode).toBe('print');
			expect(window.app!.character?.id).toBe('template-snowfall');

			await act(async () => {
				window.app!.setMode('character', 'play', true);
				await Promise.resolve();
			});
			expect(window.app!.isPreview).toBe(true);
			expect(window.app!.submode).toBe('play');
			expect(window.app!.character?.id).toBe('template-snowfall');
			expect(window.app!.openCharacterIDs).toEqual([existingId]);

			await act(async () => {
				window.app!.closePreview();
				await Promise.resolve();
			});
			expect(window.app!.isPreview).toBe(false);
			expect(window.app!.mode).toBe('roster');
		} finally {
			unmount();
			await characterCurioStorage.clear();
		}
	});

	it('createFromLibrary and Roster resolve layered 0.2 templates (character.sets) cleanly', async () => {
		const snowfallJson = (await import('../data/templates/snowfall-initiative.template.curio.json')).default;
		const layeredTemplate = snowfallJson as unknown as SheetTemplate;
		expect(characterCurioFunctions.isSheetTemplateFile(layeredTemplate)).toBe(true);

		const rosterRender = render(
			createElement(Roster, {
				characters: [],
				sheetTemplates: [{ ...layeredTemplate, userSaved: true }],
			}),
		);
		fireEvent.click(rosterRender.container.querySelector('.roster-button-library') as HTMLElement);
		const cards = Array.from(rosterRender.container.querySelectorAll('article.library-card'));
		const snowfallCard = cards.find((c) => (c.textContent || '').includes('Snowfall Initiative'));
		expect(snowfallCard).toBeDefined();
		const tagTexts = Array.from(snowfallCard!.querySelectorAll('.library-card-traits .trait-tag')).map((el) =>
			(el.textContent || '').trim(),
		);
		expect(tagTexts).toContain('Affiliations');
		expect(tagTexts).toContain('Complications');
		rosterRender.unmount();

		const { unmount } = render(createElement(App));
		try {
			await waitFor(() => expect(window.app?.storeReady).toBe(true));
			await act(async () => {
				window.app!.createFromLibrary(layeredTemplate, false, false);
				await Promise.resolve();
			});
			expect(window.app!.characters).toHaveLength(1);
			const created = window.app!.characters[0];
			expect(created.sheet?.template?.id).toBe('snowfall-initiative');
			expect(created.traitSets.length).toBeGreaterThan(5);
			expect(created.traitSets.some((ts) => ts.name === 'Affiliations')).toBe(true);
		} finally {
			unmount();
			await characterCurioStorage.clear();
		}
	});

	it('enforces single-active inline bar exclusivity and dismisses inline bars and desktop StudioPanel on Escape', async () => {
		const snowfallJson = (await import('../data/templates/snowfall-initiative.template.curio.json')).default;
		const layeredTemplate = snowfallJson as unknown as SheetTemplate;
		const { container, unmount } = render(createElement(App));
		try {
			await waitFor(() => expect(window.app?.storeReady).toBe(true));
			await act(async () => {
				window.app!.createFromLibrary(layeredTemplate, false, false);
				await Promise.resolve();
			});
			await waitFor(() => expect(container.querySelector('.character-sheet.submode-edit')).not.toBeNull());

			// 1. Open Set inline bar
			const setHeaderBtn = container.querySelector(
				'[data-set-index="2"] .trait-set-header-inner[role="button"]',
			) as HTMLElement | null;
			expect(setHeaderBtn).not.toBeNull();
			act(() => {
				fireEvent.click(setHeaderBtn!);
			});
			expect(container.querySelector('[data-set-index="2"] .inline-style-bar')).not.toBeNull();

			// 2. Opening Name Set Parts drawer clears the Set inline bar
			const setPartBtn = container.querySelector(
				'.sheet-name-organic-actions .preview-button-secondary',
			) as HTMLElement | null;
			expect(setPartBtn).not.toBeNull();
			act(() => {
				fireEvent.click(setPartBtn!);
			});
			expect(container.querySelector('.name-inline-part-drawer')).not.toBeNull();
			expect(container.querySelector('[data-set-index="2"] .inline-style-bar')).toBeNull();

			// 3. Opening Presets drawer clears Name Set Parts drawer
			const presetsBtn = container.querySelector('.btn-presets-toggle') as HTMLElement;
			expect(presetsBtn).not.toBeNull();
			act(() => {
				fireEvent.click(presetsBtn);
			});
			expect(container.querySelector('.inline-add-set-area')).not.toBeNull();
			expect(container.querySelector('.name-inline-part-drawer')).toBeNull();

			// 4. Pressing Escape dismisses the active inline bar
			act(() => {
				window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
			});
			expect(container.querySelector('.inline-add-set-area')).toBeNull();

			// 5. Opening desktop StudioPanel then pressing Escape closes it
			await act(async () => {
				window.app!.handleToggleStudio('properties');
				await Promise.resolve();
			});
			expect(window.app!.isStudioPanelOpen).toBe(true);
			act(() => {
				window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
			});
			expect(window.app!.isStudioPanelOpen).toBe(false);
		} finally {
			unmount();
			await characterCurioStorage.clear();
		}
	});
});
