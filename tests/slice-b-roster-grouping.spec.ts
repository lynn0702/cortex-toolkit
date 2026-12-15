import { createElement, useState } from 'react';
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, renderHook, within } from '@testing-library/react';
import axe from 'axe-core';
import CommandPalette from '../src/components/CommandPalette.tsx';
import Roster from '../src/components/Roster.tsx';
import { ToastProvider } from '../src/hooks/useToast.tsx';
import { useRosterActions } from '../src/hooks/useRosterActions.ts';
import type { Character } from '../js/model.ts';
import { makeCharacter, makeTrait, makeTraitSet } from './fixtures.ts';

beforeAll(() => {
	if (typeof HTMLDialogElement !== 'undefined') {
		if (!HTMLDialogElement.prototype.showModal) {
			HTMLDialogElement.prototype.showModal = function () {
				this.setAttribute('open', '');
			};
		}
		if (!HTMLDialogElement.prototype.close) {
			HTMLDialogElement.prototype.close = function () {
				this.removeAttribute('open');
			};
		}
	}
});

async function runAxeAudit(container: HTMLElement) {
	const needsAttach = !container.isConnected;
	if (needsAttach) {
		document.body.appendChild(container);
	}
	try {
		const results = await axe.run(container, {
			rules: {
				'color-contrast': { enabled: false },
				region: { enabled: false },
				'nested-interactive': { enabled: true },
				'button-name': { enabled: true },
				'aria-roles': { enabled: true },
				'aria-valid-attr': { enabled: true },
				'aria-valid-attr-value': { enabled: true },
				'aria-required-attr': { enabled: true },
				label: { enabled: true },
			},
		});
		if (results.violations.length > 0) {
			const summary = results.violations
				.map((v) => `[${v.id}] (${v.impact}): ${v.help}\n  Nodes: ${v.nodes.map((n) => n.html).join('\n         ')}`)
				.join('\n\n');
			throw new Error(`Accessibility violations detected:\n\n${summary}`);
		}
	} finally {
		if (needsAttach && container.parentNode) {
			container.parentNode.removeChild(container);
		}
	}
}

function makeSheet(
	id: string,
	name: string,
	opts: { game?: string; tags?: string[]; isTemplate?: boolean } = {},
): Character {
	const nameTraits = opts.game ? [makeTrait({ id: 'game', noun: 'Game', name: 'Game', description: opts.game })] : [];
	return makeCharacter({
		id,
		name,
		isTemplate: opts.isTemplate,
		tags: opts.tags ?? [],
		traitSets: [
			makeTraitSet({
				id: 'name',
				name: 'Name',
				view: { style: { body: 'name' } },
				traits: nameTraits,
			}),
		],
	});
}

function RosterHarness({
	initialCharacters,
	initialGroupMode = 'none',
	onOpenGroup = () => {},
	onGroupModeChange = () => {},
}: {
	initialCharacters: Character[];
	initialGroupMode?: 'none' | 'game' | 'tag';
	onOpenGroup?: (ids: string[], label?: string) => void;
	onGroupModeChange?: (mode: 'none' | 'game' | 'tag') => void;
}) {
	const [characters, setCharacters] = useState<Character[]>(initialCharacters);
	const [groupMode, setGroupMode] = useState<'none' | 'game' | 'tag'>(initialGroupMode);
	function handleUpdateTags(id: string, nextTags: string[]) {
		setCharacters((prev) => prev.map((c) => (c.id === id ? { ...c, tags: nextTags } : c)));
	}
	return createElement(
		ToastProvider,
		null,
		createElement(Roster, {
			characters,
			openCharacterIDs: [],
			sheetTemplates: [],
			groupMode,
			onGroupModeChange: (next) => {
				setGroupMode(next);
				onGroupModeChange(next);
			},
			onOpenGroup,
			onUpdateCharacterTags: handleUpdateTags,
		}),
	);
}

describe('Slice B: Roster Grouping, Quick Tag Editing, Open Group & Palette Duplicate', () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it('groups by Game and Tag, persists selection, collapses groups, and launches Open Group with non-template IDs', async () => {
		const sample = [
			makeSheet('c1', 'Aria', { game: 'Starflight', tags: ['PC', 'Pilot'] }),
			makeSheet('c2', 'Drone Patrol', { game: 'Starflight', tags: ['GMC'] }),
			makeSheet('c3', 'Starflight Frame', { game: 'Starflight', isTemplate: true, tags: ['Pilot'] }),
			makeSheet('c4', 'Alden', { game: 'Ashen Vale', tags: ['PC'] }),
			makeSheet('c5', 'Drifter', { tags: [] }),
		];

		const onOpenGroup = vi.fn();
		const onGroupModeChange = vi.fn();
		let persistedMode: 'none' | 'game' | 'tag' = 'none';
		const { container, getByRole, unmount } = render(
			createElement(RosterHarness, {
				initialCharacters: sample,
				onOpenGroup,
				onGroupModeChange: (next) => {
					persistedMode = next;
					onGroupModeChange(next);
				},
			}),
		);

		const groupBar = within(getByRole('group', { name: 'Group sheets' }));
		fireEvent.click(groupBar.getByRole('button', { name: 'Game' }));

		const groups = Array.from(container.querySelectorAll('.roster-group'));
		expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Ashen Vale', 'Starflight', 'No Game']);
		expect(onGroupModeChange).toHaveBeenCalledWith('game');

		// Open Group on Starflight excludes template c3
		const starflightGroup = groups[1] as HTMLElement;
		fireEvent.click(within(starflightGroup).getByRole('button', { name: 'Open Starflight in session' }));
		expect(onOpenGroup).toHaveBeenCalledWith(['c1', 'c2'], 'Starflight');

		// Collapsing hides its list and flips aria-expanded
		const groupHeader = starflightGroup.querySelector('.roster-group-header') as HTMLElement;
		const toggleBtn = within(groupHeader).getByRole('button', { name: /^Starflight/i });
		expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
		fireEvent.click(toggleBtn);
		expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
		expect(starflightGroup.querySelector('ul.roster-list')).toBeNull();

		// Switch to Group by Tag: multi-tagged Aria appears under both Pilot & PC; Drifter under Untagged last
		fireEvent.click(groupBar.getByRole('button', { name: 'Tag' }));
		const tagGroups = Array.from(container.querySelectorAll('.roster-group'));
		expect(tagGroups.map((g) => g.getAttribute('aria-label'))).toEqual(['GMC', 'PC', 'Pilot', 'Untagged']);
		expect(
			within(tagGroups[2] as HTMLElement)
				.getAllByRole('heading', { level: 2 })
				.map((h) => h.textContent),
		).toEqual(['Pilot', 'Aria', 'Starflight Frame']);

		await runAxeAudit(container);
		unmount();

		// Persisted groupMode survives remount
		const remount = render(
			createElement(RosterHarness, { initialCharacters: sample, initialGroupMode: persistedMode }),
		);
		expect(remount.container.querySelectorAll('.roster-group').length).toBe(4);
		remount.unmount();
	});

	it('edits tags inline on a Roster card (comma additions, suggestions, removals) with zero axe violations', async () => {
		const sample = [
			makeSheet('c1', 'Aria', { tags: ['PC'] }),
			makeSheet('c2', 'Garrick', { tags: ['GMC', 'Frontier'] }),
		];

		const { container, getByRole, unmount } = render(createElement(RosterHarness, { initialCharacters: sample }));

		fireEvent.click(getByRole('button', { name: 'Tag editor for Aria' }));
		const input = getByRole('textbox', { name: 'Add tag to Aria' }) as HTMLInputElement;
		fireEvent.change(input, { target: { value: 'Scout, pc, Voidfarer' } });
		fireEvent.click(getByRole('button', { name: 'Add' }));

		const ariaCard = container.querySelector('.roster-item') as HTMLElement;
		expect(Array.from(ariaCard.querySelectorAll('.roster-tag-chip')).map((el) => el.textContent?.trim())).toEqual([
			'PC',
			'Scout',
			'Voidfarer',
		]);

		// Suggestion chip adds 'Frontier'
		fireEvent.click(within(ariaCard).getByRole('button', { name: 'Frontier' }));
		expect(Array.from(ariaCard.querySelectorAll('.roster-tag-chip')).map((el) => el.textContent?.trim())).toEqual([
			'PC',
			'Scout',
			'Voidfarer',
			'Frontier',
		]);

		await runAxeAudit(container);

		// Remove 'Scout'
		fireEvent.click(within(ariaCard).getByRole('button', { name: 'Remove tag Scout from Aria' }));
		expect(Array.from(ariaCard.querySelectorAll('.roster-tag-chip')).map((el) => el.textContent?.trim())).toEqual([
			'PC',
			'Voidfarer',
			'Frontier',
		]);
		unmount();
	});

	it('exposes Duplicate Curiosity in CommandPalette and opens clone in session via useRosterActions', async () => {
		const activeChar = makeSheet('char-1', 'Security Droid', { tags: ['GMC'] });
		const onDuplicate = vi.fn();
		const palette = render(
			createElement(CommandPalette, {
				open: true,
				character: activeChar,
				characters: [activeChar],
				mode: 'character',
				submode: 'play',
				activePoolSide: 'player',
				playerPoolCount: 0,
				oppositionPoolCount: 0,
				onDuplicateCharacter: onDuplicate,
			}),
		);

		const palInput = palette.getByRole('combobox') as HTMLInputElement;
		fireEvent.change(palInput, { target: { value: 'duplicate' } });
		const dupOption = palette.getByRole('option', { name: /Duplicate Curiosity/i });
		expect(dupOption).toBeTruthy();
		fireEvent.click(dupOption);
		expect(onDuplicate).toHaveBeenCalledTimes(1);
		expect(onDuplicate).toHaveBeenCalledWith('char-1');
		palette.unmount();

		// Hook verification: openGroupInSession, updateCharacterTags, duplicateCharacter(id, { open: true })
		const c1 = makeSheet('id-1', 'Scout A', { game: 'Horizon', tags: ['PC'] });
		const c2 = makeSheet('id-2', 'Drone B', { game: 'Horizon', tags: ['GMC'] });
		let chars = [c1, c2];
		let openIds = ['id-1'];
		let activeId: string | null = 'id-1';
		const setModeSpy = vi.fn();
		const syncPoolsSpy = vi.fn();
		const saveLocalSpy = vi.fn();

		const { result } = renderHook(() =>
			useRosterActions({
				characters: chars,
				getLatestCharacters: () => chars,
				setCharacters: (updater) => {
					chars = typeof updater === 'function' ? updater(chars) : updater;
				},
				characterID: activeId,
				setCharacterID: (next) => {
					activeId = next;
				},
				openCharacterIDs: openIds,
				setOpenCharacterIDs: (updater) => {
					openIds = typeof updater === 'function' ? updater(openIds) : updater;
				},
				setWebTrailIds: () => {},
				submode: 'play',
				sheetTemplates: [],
				setSheetTemplates: () => {},
				customSetPresets: [],
				prefs: { version: 1, global: {}, characters: {} },
				setPrefs: () => {},
				previewCharacter: null,
				setPreviewCharacter: () => {},
				setPreviewTemplateEntry: () => {},
				setPreviewDismissed: () => {},
				totalStagedDiceCount: 0,
				manuallyRemovedPoolKeys: new Set<string>(),
				cloneDeep: <T>(val: T) => structuredClone(val),
				ensureLibraryTemplates: async () => true,
				resolveTemplateEntry: () => null,
				sheetTemplateForExport: () => null,
				downloadJson: () => {},
				recordCharOrder: () => {},
				applyPrefs: (c) => c,
				saveOpenCharacterIDs: () => {},
				syncSessionPools: syncPoolsSpy,
				initHistory: () => {},
				setMode: setModeSpy,
				setPageTitle: () => {},
				touchCharacter: () => {},
				saveLocalData: saveLocalSpy,
				persist: () => Promise.resolve(),
				showToast: () => {},
			}),
		);

		act(() => {
			result.current.updateCharacterTags('id-2', [' GMC ', 'gmc', 'Boss']);
		});
		expect(chars[1].tags).toEqual(['GMC', 'Boss']);

		act(() => {
			result.current.openGroupInSession(['id-1', 'id-2'], 'Horizon');
		});
		expect(openIds).toEqual(['id-1', 'id-2']);
		expect(activeId).toBe('id-1');
		expect(setModeSpy).toHaveBeenCalledWith('character', 'play', true);
		expect(syncPoolsSpy).toHaveBeenCalled();

		act(() => {
			result.current.duplicateCharacter('id-2', { open: true });
		});
		expect(chars.length).toBe(3);
		expect(chars[2].name).toBe('Drone B (Copy)');
		expect(openIds.length).toBe(3);
		expect(activeId).toBe(chars[2].id);
		expect(saveLocalSpy).toHaveBeenCalledWith(expect.objectContaining({ allowSessionCharacterSave: true }));
	});
});
