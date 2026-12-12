import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import axe from 'axe-core';
import TagEditor from '../src/components/TagEditor.tsx';
import { useHistory, type EditingPath } from '../src/hooks/useHistory.ts';
import { characterCurioFunctions } from '../js/functions.ts';
import type { Character } from '../js/model.ts';
import { makeCharacter } from './fixtures.ts';

describe('TagEditor, tag search, and edit-mode history snapshots', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('validates tags against schema regex, supports add/remove/Backspace, and passes axe-core', async () => {
		let latestTags = ['alpha'];
		function TagEditorHarness() {
			const [tags, setTags] = useState<string[]>(['alpha']);
			return createElement(TagEditor, {
				value: tags,
				inputId: 'test-tags-input',
				label: 'Tags',
				onChange: (next: string[]) => {
					latestTags = next;
					setTags(next);
				},
			});
		}

		const { container, unmount } = render(createElement(TagEditorHarness));
		const input = container.querySelector('#test-tags-input') as HTMLInputElement;

		// Invalid tag with spaces is rejected with inline alert
		fireEvent.change(input, { target: { value: 'bad tag!' } });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(container.querySelector('.tag-editor-error')).not.toBeNull();
		expect(latestTags).toEqual(['alpha']);

		// Valid tag with allowed schema punctuation (- . /) is accepted cleanly (strips leading #)
		fireEvent.change(input, { target: { value: '#hero/tier-2.v1' } });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(container.querySelector('.tag-editor-error')).toBeNull();
		expect(latestTags).toEqual(['alpha', 'hero/tier-2.v1']);

		// Audit rendered component + chips with axe-core while attached to document.body
		const results = await axe.run(container.firstElementChild as HTMLElement, {
			rules: {
				'color-contrast': { enabled: false },
				region: { enabled: false },
			},
		});
		expect(results.violations).toEqual([]);

		// Backspace on empty input removes last tag
		fireEvent.keyDown(input, { key: 'Backspace' });
		expect(latestTags).toEqual(['alpha']);

		// Remove button deletes specific tag
		const removeBtn = container.querySelector('.tag-chip-remove') as HTMLButtonElement;
		fireEvent.click(removeBtn);
		expect(latestTags).toEqual([]);

		unmount();
	});

	it('characterMatchesTagQuery searches character, portrait, traitSet, trait, and nested subtrait tags', () => {
		const sample = makeCharacter({
			name: 'Dreamer',
			tags: ['solo'],
			portrait: { url: '', alt: '', tags: ['portrait'] },
			traitSets: [
				{
					id: 'set-1',
					name: 'Values',
					tags: ['core-set'],
					traits: [
						{
							name: 'Design',
							tags: ['craft'],
							traits: [{ name: 'Blueprint', tags: ['nested-sub'] }],
						},
					],
				},
			],
		});

		expect(characterCurioFunctions.characterMatchesTagQuery(sample, 'solo')).toBe(true);
		expect(characterCurioFunctions.characterMatchesTagQuery(sample, 'core-set')).toBe(true);
		expect(characterCurioFunctions.characterMatchesTagQuery(sample, 'craft')).toBe(true);
		expect(characterCurioFunctions.characterMatchesTagQuery(sample, 'nested-sub')).toBe(true);
		expect(characterCurioFunctions.characterMatchesTagQuery(sample, 'missing-tag')).toBe(false);
	});

	it('useHistory scheduleHistorySnapshot records debounced steps while editing is non-empty', () => {
		vi.useFakeTimers();
		const saveCalls: number[] = [];

		const { result } = renderHook(() => {
			const [characters, setCharacters] = useState<Character[]>([
				makeCharacter({ id: 'c1', name: 'Original', traitSets: [] }),
			]);
			const [editing, setEditing] = useState<EditingPath>(['name']);
			const historyApi = useHistory({
				mode: 'character',
				character: characters[0] ?? null,
				characters,
				characterIndex: 0,
				setCharacters,
				editing,
				setEditing,
				saveLocalData: () => saveCalls.push(Date.now()),
				showToast: () => {},
			});
			return { characters, setCharacters, ...historyApi };
		});

		act(() => {
			result.current.initHistory();
		});
		expect(result.current.canUndo).toBe(false);

		// First burst of typing inside open editor -> coalesced after 400ms into 1 undo step
		act(() => {
			result.current.setCharacters((prev) => [{ ...prev[0], name: 'Edited' }]);
			result.current.markDirty();
			result.current.scheduleHistorySnapshot(400);
		});
		act(() => {
			result.current.setCharacters((prev) => [{ ...prev[0], name: 'Edited Once' }]);
			result.current.scheduleHistorySnapshot(400);
		});

		act(() => {
			vi.advanceTimersByTime(400);
		});
		expect(result.current.canUndo).toBe(true);

		// Second distinct edit after pause -> creates a second undo step
		act(() => {
			result.current.setCharacters((prev) => [{ ...prev[0], name: 'Edited Twice' }]);
			result.current.markDirty();
			result.current.scheduleHistorySnapshot(400);
		});
		act(() => {
			vi.advanceTimersByTime(400);
		});

		act(() => {
			result.current.undo();
		});
		expect(result.current.characters[0].name).toBe('Edited Once');
		expect(result.current.canRedo).toBe(true);

		act(() => {
			result.current.undo();
		});
		expect(result.current.characters[0].name).toBe('Original');

		act(() => {
			result.current.redo();
		});
		expect(result.current.characters[0].name).toBe('Edited Once');
		expect(saveCalls.length).toBeGreaterThanOrEqual(3);
	});
});
