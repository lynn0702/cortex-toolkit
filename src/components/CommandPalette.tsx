import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CommandInput as CmdkInput } from 'cmdk';
import {
	Bookmark,
	Copy,
	Dices,
	Download,
	HardDrive,
	Layers,
	Lightbulb,
	Moon,
	Palette,
	Pencil,
	Plus,
	Printer,
	RefreshCw,
	Search,
	Sun,
	Trash2,
	Users,
	X,
} from 'lucide-react';
import {
	availableDice,
	getCuriosityGame,
	getView,
	isHiddenIn,
	isNameSet,
	keepsExtraDice,
	resolveAltRoll,
	resolveCurrencyLabel,
	resolveHitches,
	resolvePpDelta,
	type AltRollOption,
	type Character,
} from '@engine/model.ts';
import { formatDiceNotation, type DiceItem } from '@engine/dice-pool.ts';
import { Command, CommandItem, CommandList } from '@/components/ui/command';
import { badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { ModalDialog } from './ModalDialog.tsx';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

type PaletteIconKind =
	| 'bookmark'
	| 'copy'
	| 'layers'
	| 'dices'
	| 'lightbulb'
	| 'pencil'
	| 'printer'
	| 'palette'
	| 'download'
	| 'users'
	| 'trash'
	| 'sun'
	| 'moon'
	| 'storage'
	| 'sync';

function PaletteIcon({ kind }: { kind: PaletteIconKind }) {
	switch (kind) {
		case 'bookmark':
			return <Bookmark className="size-4" aria-hidden="true" />;
		case 'copy':
			return <Copy className="size-4" aria-hidden="true" />;
		case 'layers':
			return <Layers className="size-4" aria-hidden="true" />;
		case 'dices':
			return <Dices className="size-4" aria-hidden="true" />;
		case 'lightbulb':
			return <Lightbulb className="size-4" aria-hidden="true" />;
		case 'pencil':
			return <Pencil className="size-4" aria-hidden="true" />;
		case 'printer':
			return <Printer className="size-4" aria-hidden="true" />;
		case 'palette':
			return <Palette className="size-4" aria-hidden="true" />;
		case 'download':
			return <Download className="size-4" aria-hidden="true" />;
		case 'users':
			return <Users className="size-4" aria-hidden="true" />;
		case 'trash':
			return <Trash2 className="size-4" aria-hidden="true" />;
		case 'sun':
			return <Sun className="size-4" aria-hidden="true" />;
		case 'moon':
			return <Moon className="size-4" aria-hidden="true" />;
		case 'storage':
			return <HardDrive className="size-4" aria-hidden="true" />;
		case 'sync':
			return <RefreshCw className="size-4" aria-hidden="true" />;
	}
}

interface PaletteItem {
	id: string;
	kind: 'set' | 'trait' | 'sfx' | 'statement' | 'character' | 'action';
	kindLabel?: string;
	icon: PaletteIconKind;
	title: string;
	subtitle: string;
	description: string;
	parentTitle?: string;
	dice: number[];
	notation: string;
	canHinder: boolean;
	altRoll?: AltRollOption | null;
	hitches: number;
	keepsExtra: number;
	selector?: EditingPath;
	setIndex?: number;
	charId?: string;
	actionId?: string;
	tags: string[];
	searchBlob: string;
}

export interface CommandPaletteProps {
	open: boolean;
	character?: Character | null;
	characters: Character[];
	mode: string;
	submode: string | null;
	activePoolSide: 'player' | 'opposition';
	playerPoolCount: number;
	oppositionPoolCount: number;
	isDarkMode?: boolean;
	onClose?: () => void;
	onAddDie?: (dieData: Partial<DiceItem> | Partial<DiceItem>[]) => void;
	onRollPool?: () => void;
	onClearPools?: () => void;
	onTogglePoolSide?: () => void;
	onSelectElement?: (selector: EditingPath) => void;
	onNavigate?: (mode: string, submode: string | null) => void;
	onLoadCharacter?: (id: string) => void;
	onDuplicateCharacter?: (characterID: string) => void;
	onExportCharacter?: (id: string) => void;
	onToggleTheme?: () => void;
	vaultConnected?: boolean;
	onOpenStorageHub?: () => void;
	onSyncVaultNow?: () => void;
}

function normalizeTags(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	return raw.map((t) => String(t || '').trim()).filter((t) => t.length > 0);
}

function buildSearchBlob(parts: Array<string | string[]>): string {
	return parts
		.flat()
		.map((s) =>
			String(s || '')
				.trim()
				.toLowerCase(),
		)
		.filter(Boolean)
		.join(' ');
}

function gDescIfDistinct(title: string, desc: unknown): string {
	const clean = String(desc || '').trim();
	return clean && clean !== title ? clean : '';
}

function makeAction(
	actionId: string,
	icon: PaletteIconKind,
	title: string,
	subtitle: string,
	keywords: string[],
): PaletteItem {
	return {
		id: `action-${actionId}`,
		kind: 'action',
		icon,
		title,
		subtitle,
		description: '',
		dice: [],
		notation: '',
		canHinder: false,
		hitches: 1,
		keepsExtra: 0,
		actionId,
		tags: [],
		searchBlob: buildSearchBlob([title, subtitle, ...keywords]),
	};
}

export function CommandPalette({
	open,
	character,
	characters,
	mode,
	submode,
	activePoolSide,
	playerPoolCount,
	oppositionPoolCount,
	isDarkMode,
	onClose,
	onAddDie,
	onRollPool,
	onClearPools,
	onTogglePoolSide,
	onSelectElement,
	onNavigate,
	onLoadCharacter,
	onDuplicateCharacter,
	onExportCharacter,
	onToggleTheme,
	vaultConnected,
	onOpenStorageHub,
	onSyncVaultNow,
}: CommandPaletteProps) {
	const [query, setQuery] = useState('');
	const [activeIndex, setActiveIndex] = useState(0);
	const inputRef = useRef<HTMLInputElement | null>(null);
	const listRef = useRef<HTMLDivElement | null>(null);
	const shiftSelectRef = useRef(false);

	useLayoutEffect(() => {
		const el = inputRef.current;
		if (!el) return;
		const prevId = el.id;
		if (prevId !== 'command-palette-input') {
			el.id = 'command-palette-input';
			const lbl = el.closest('[cmdk-root]')?.querySelector('label[cmdk-label]');
			if (lbl && lbl.getAttribute('for') === prevId) {
				lbl.setAttribute('for', 'command-palette-input');
			}
		}
	}, [open]);

	useEffect(() => {
		if (!open) return;
		setQuery('');
		setActiveIndex(0);
		const raf = requestAnimationFrame(() => {
			inputRef.current?.focus();
		});
		return () => cancelAnimationFrame(raf);
	}, [open]);

	const totalPoolCount = (playerPoolCount || 0) + (oppositionPoolCount || 0);
	const currencyLabel = useMemo(() => resolveCurrencyLabel(character), [character]);

	const formatAltNotation = useCallback(
		(alt: AltRollOption): string => {
			const sign = alt.ppDelta > 0 ? '+' : '';
			const deltaStr = alt.ppDelta === 1 ? `+ ${currencyLabel}` : `${sign}${alt.ppDelta} ${currencyLabel}`;
			return `d${alt.die} ${deltaStr}`;
		},
		[currencyLabel],
	);

	const allItems = useMemo<PaletteItem[]>(() => {
		const items: PaletteItem[] = [];
		const visContext = submode === 'play' ? 'play' : 'edit';
		const ch = character;

		if (ch && Array.isArray(ch.traitSets)) {
			for (let sIdx = 0; sIdx < ch.traitSets.length; sIdx++) {
				const ts = ch.traitSets[sIdx];
				if (!ts || isHiddenIn(ts, visContext)) continue;

				if (isNameSet(ts)) {
					const setTitle = String(ts.name || 'Identity & Name').trim();
					const tags = normalizeTags(ts.tags);
					items.push({
						id: `set-name-${sIdx}`,
						kind: 'set',
						icon: 'bookmark',
						title: setTitle,
						subtitle: 'Identity Block',
						description: String(ts.description || '').trim(),
						dice: [],
						notation: '',
						canHinder: false,
						altRoll: null,
						hitches: 1,
						keepsExtra: 0,
						selector: ['name'],
						setIndex: sIdx,
						tags,
						searchBlob: buildSearchBlob([setTitle, 'identity name header', tags]),
					});
					continue;
				}

				const setName = String(ts.name || ts.noun || `Trait Set ${sIdx + 1}`).trim();
				const setNoun = String(ts.noun || '').trim();
				const setHitches = resolveHitches(ts);
				const setKeepsExtra = keepsExtraDice(ts);
				const setDice = availableDice(ts);
				const setTags = normalizeTags(ts.tags);

				items.push({
					id: `set-${ts.id || sIdx}`,
					kind: 'set',
					icon: 'layers',
					title: setName,
					subtitle: setNoun || 'Trait Set',
					description: String(ts.description || '').trim(),
					dice: setDice,
					notation: setDice.length ? formatDiceNotation(setDice) : '',
					canHinder: false,
					altRoll: null,
					hitches: setHitches,
					keepsExtra: setKeepsExtra,
					selector: ['traitSet', sIdx],
					setIndex: sIdx,
					tags: setTags,
					searchBlob: buildSearchBlob([setName, setNoun, ts.description ?? '', formatDiceNotation(setDice), setTags]),
				});

				const traits = Array.isArray(ts.traits) ? ts.traits : [];
				for (let tIdx = 0; tIdx < traits.length; tIdx++) {
					const tr = traits[tIdx];
					if (!tr || isHiddenIn(tr, visContext) || tr.id === 'plotPoints' || getView(tr)?.part === 'block') continue;

					const trName = String(tr.name || tr.label || '').trim();
					const trDesc = String(tr.description || '').trim();
					const trDice = tr.spent === true ? [] : availableDice(tr, [ts]);
					const children = Array.isArray(tr.traits) ? tr.traits : [];
					if (!trName && !trDesc && trDice.length === 0 && children.length === 0) continue;

					const displayTitle = trName || `${setNoun || setName} ${tIdx + 1}`;
					const trAltRoll = resolveAltRoll(tr, ts);
					const canHinder = Boolean(trAltRoll);
					const trHitches = resolveHitches(tr, [ts]);
					const trKeepsExtra = keepsExtraDice(tr);
					const trTags = normalizeTags(tr.tags);
					const trNotation = trDice.length ? formatDiceNotation(trDice) : '';

					items.push({
						id: `trait-${sIdx}-${tIdx}`,
						kind: 'trait',
						icon: trDice.length ? 'dices' : 'bookmark',
						title: displayTitle,
						subtitle: setName,
						description: trDesc,
						dice: trDice,
						notation: trNotation,
						canHinder,
						altRoll: trAltRoll,
						hitches: trHitches,
						keepsExtra: trKeepsExtra,
						selector: ['trait', sIdx, tIdx],
						setIndex: sIdx,
						tags: trTags,
						searchBlob: buildSearchBlob([displayTitle, setName, setNoun, trDesc, trNotation, trTags]),
					});

					for (let cIdx = 0; cIdx < children.length; cIdx++) {
						const child = children[cIdx];
						if (!child || isHiddenIn(child, visContext)) continue;
						const childName = String(child.name || '').trim();
						const childDesc = String(child.description || '').trim();
						const childNoun = String(child.noun || getView(child)?.noun || '').trim();
						const childDice = child.spent === true ? [] : availableDice(child, [tr, ts]);
						if (!childName && !childDesc && childDice.length === 0) continue;

						const childTags = normalizeTags(child.tags);
						const childPpDelta = resolvePpDelta(child);
						const childAltRoll: AltRollOption | null =
							childPpDelta !== 0
								? {
										die: childDice[0] || trAltRoll?.die || 4,
										ppDelta: childPpDelta,
										label: childName || childNoun || trAltRoll?.label || 'Alt',
									}
								: null;
						const childCanHinder = Boolean(childAltRoll);
						const childNotation = childAltRoll
							? formatAltNotation(childAltRoll)
							: childDice.length
								? formatDiceNotation(childDice)
								: '';
						const entryTitle = childName || childDesc || childNoun || 'Entry';
						const kindLabel = childAltRoll
							? childNoun || 'Effect'
							: childDice.length > 0
								? undefined
								: childNoun || 'Note';
						const subtitle =
							childAltRoll || childDice.length === 0
								? `${displayTitle} · ${kindLabel}`
								: `${setName} › ${displayTitle}`;
						items.push({
							id: `sub-${sIdx}-${tIdx}-${cIdx}`,
							kind: childAltRoll ? 'sfx' : childDice.length > 0 ? 'trait' : 'sfx',
							kindLabel,
							icon: childDice.length || childCanHinder ? 'dices' : 'bookmark',
							title: entryTitle,
							parentTitle: displayTitle,
							subtitle,
							description: gDescIfDistinct(entryTitle, childDesc),
							dice: childAltRoll ? [] : childDice,
							notation: childNotation,
							canHinder: childCanHinder,
							altRoll: childAltRoll,
							hitches: resolveHitches(child, [tr, ts]),
							keepsExtra: keepsExtraDice(child),
							selector: ['trait', sIdx, tIdx, cIdx],
							setIndex: sIdx,
							tags: childTags,
							searchBlob: buildSearchBlob([
								entryTitle,
								childNoun,
								displayTitle,
								setName,
								childDesc,
								childNotation,
								childTags,
							]),
						});
					}
				}
			}
		}

		for (const c of characters || []) {
			if (!c || !c.id || c.id === ch?.id) continue;
			const cName = String(c.name || 'Unnamed Curiosity').trim();
			const cSub = String(getCuriosityGame(c) || (c.isTemplate ? 'Saved Template' : 'Curiosity')).trim();
			const cTags = normalizeTags(c.tags);
			items.push({
				id: `char-${c.id}`,
				kind: 'character',
				icon: 'lightbulb',
				title: cName,
				subtitle: cSub,
				description: '',
				dice: [],
				notation: '',
				canHinder: false,
				hitches: 1,
				keepsExtra: 0,
				charId: c.id,
				tags: cTags,
				searchBlob: buildSearchBlob([cName, cSub, 'switch curiosity character', cTags]),
			});
		}

		if (ch) {
			if (mode !== 'character' || submode !== 'play') {
				items.push(
					makeAction('play', 'dices', 'Switch to Play Mode', 'Roll dice and stage pools', ['mode', 'play', 'roller']),
				);
			}
			if (mode !== 'character' || submode !== 'edit') {
				items.push(
					makeAction('edit', 'pencil', 'Switch to Create / Edit Mode', 'Edit sheet layout and traits', [
						'mode',
						'edit',
						'create',
						'studio',
					]),
				);
			}
			if (mode !== 'character' || submode !== 'print') {
				items.push(makeAction('print', 'printer', 'Open Print View', 'Preview printable sheet', ['mode', 'print']));
			}
			items.push(
				makeAction('open-fonts', 'palette', 'Sheet Typography & Fonts', 'Heading, body, trait, and external fonts', [
					'font',
					'fonts',
					'typography',
					'typeface',
					'heading',
					'body',
					'google',
					'external',
					'style',
				]),
				makeAction('open-theme', 'palette', 'Sheet Theme & Colors', 'Palettes, primary, accent, and secondary colors', [
					'theme',
					'color',
					'colors',
					'palette',
					'style',
				]),
				makeAction('open-dice', 'dices', 'Die Style & Geometry', 'Die shapes, fill, and custom dice colors', [
					'dice',
					'die',
					'geometry',
					'style',
				]),
			);
			if (ch.id) {
				items.push(
					makeAction('duplicate-character', 'copy', 'Duplicate Curiosity', 'Clone active sheet into session', [
						'duplicate',
						'clone',
						'copy',
						'gmc',
						'npc',
					]),
					makeAction('export-json', 'download', 'Export Character JSON', 'Download .character.curio.json file', [
						'export',
						'download',
						'json',
						'save',
						'backup',
						'curio',
					]),
				);
			}
		}
		if (mode !== 'roster') {
			items.push(
				makeAction('roster', 'users', 'Go to Roster', 'View all characters and templates', ['roster', 'home']),
			);
		}
		if (submode === 'play') {
			const nextSideLabel = activePoolSide === 'opposition' ? 'Player Pool' : 'Opposition Pool';
			items.push(
				makeAction('toggle-pool-side', 'dices', `Target ${nextSideLabel}`, 'Switch staging destination (Alt+P)', [
					'pool',
					'target',
					'opposition',
					'player',
				]),
			);
			if (totalPoolCount > 0) {
				items.push(
					makeAction('roll-pool', 'dices', 'Roll Current Pool', 'Evaluate staged dice now (Ctrl+Enter)', [
						'roll',
						'evaluate',
						'dice',
					]),
					makeAction('clear-pools', 'trash', 'Clear Dice Pools', 'Empty both Player and Opposition pools', [
						'clear',
						'reset',
						'pool',
					]),
				);
			}
		}
		items.push(
			makeAction('open-storage', 'storage', 'Data & Storage', 'Sync vault, export backup, and inspect storage', [
				'storage',
				'sync',
				'drive',
				'github',
				'folder',
				'backup',
				'export',
				'data',
			]),
		);
		if (vaultConnected && onSyncVaultNow) {
			items.push(
				makeAction('sync-vault', 'sync', 'Sync Vault', 'Push and pull changes with connected vault', [
					'sync',
					'vault',
					'drive',
					'github',
					'folder',
				]),
			);
		}
		items.push(
			makeAction(
				'toggle-theme',
				isDarkMode ? 'sun' : 'moon',
				isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
				'Toggle interface color scheme',
				['theme', 'dark', 'light', 'appearance'],
			),
		);

		return items;
	}, [
		character,
		characters,
		mode,
		submode,
		activePoolSide,
		totalPoolCount,
		isDarkMode,
		vaultConnected,
		onSyncVaultNow,
		formatAltNotation,
	]);

	const filteredItems = useMemo<PaletteItem[]>(() => {
		const raw = query.trim().toLowerCase();
		if (!raw) return allItems.slice(0, 40);
		const tokens = raw.split(/\s+/).filter(Boolean);

		const scored: Array<{ item: PaletteItem; score: number }> = [];
		for (const item of allItems) {
			let matchedAll = true;
			let score = 0;
			const titleLower = item.title.toLowerCase();

			for (const tok of tokens) {
				if (tok.startsWith('#')) {
					const tagNeedle = tok.slice(1);
					if (!tagNeedle) continue;
					const hasTag = item.tags.some((t) => t.toLowerCase().includes(tagNeedle));
					if (!hasTag) {
						matchedAll = false;
						break;
					}
					score += 40;
					continue;
				}
				if (!item.searchBlob.includes(tok)) {
					matchedAll = false;
					break;
				}
				if (titleLower === tok) score += 100;
				else if (titleLower.startsWith(tok)) score += 60;
				else if (titleLower.includes(tok)) score += 35;
				else score += 15;
			}
			if (matchedAll) {
				if (item.dice.length) score += 5;
				scored.push({ item, score });
			}
		}
		scored.sort((a, b) => b.score - a.score);
		return scored.slice(0, 40).map((s) => s.item);
	}, [allItems, query]);

	useEffect(() => {
		if (activeIndex >= filteredItems.length) {
			setActiveIndex(Math.max(0, filteredItems.length - 1));
		}
	}, [filteredItems.length, activeIndex]);

	const safeActiveIndex = filteredItems.length > 0 ? Math.min(activeIndex, filteredItems.length - 1) : 0;
	const activeItem = filteredItems[safeActiveIndex] || null;

	function buildStagePayload(item: PaletteItem, asHinder = false): Partial<DiceItem> | Partial<DiceItem>[] | null {
		if (asHinder || (item.dice.length === 0 && item.canHinder)) {
			const alt = item.altRoll;
			if (!alt) return null;
			const baseName = item.parentTitle || item.title;
			const altTag = alt.label || 'Alt';
			return {
				size: alt.die,
				source: `${baseName} (${altTag})`,
				hitches: item.hitches || 1,
				keepsExtra: item.keepsExtra || 0,
				ppDelta: alt.ppDelta,
				ppCommitted: false,
			};
		}
		if (item.dice.length === 1) {
			return {
				size: item.dice[0],
				source: item.title,
				hitches: item.hitches,
				keepsExtra: item.keepsExtra,
			};
		}
		if (item.dice.length > 1) {
			return item.dice.map((d) => ({
				size: d,
				source: item.title,
				hitches: item.hitches,
				keepsExtra: item.keepsExtra,
			}));
		}
		return null;
	}

	function stageItem(item: PaletteItem, closeAfter = false, asHinder = false): boolean {
		const payload = buildStagePayload(item, asHinder);
		if (!payload) return false;
		onAddDie?.(payload);
		if (closeAfter) onClose?.();
		else inputRef.current?.focus();
		return true;
	}

	function scrollSetIntoView(setIndex: number | undefined) {
		if (setIndex === undefined || setIndex < 0) return;
		requestAnimationFrame(() => {
			const el = document.querySelector(`.trait-set[data-set-index="${setIndex}"]`);
			if (el && typeof el.scrollIntoView === 'function') {
				el.scrollIntoView({ behavior: 'smooth', block: 'center' });
			}
		});
	}

	function activateItem(item: PaletteItem, keepOpen = false) {
		if (item.kind === 'action') {
			if (item.actionId === 'play') onNavigate?.('character', 'play');
			else if (item.actionId === 'edit') onNavigate?.('character', 'edit');
			else if (item.actionId === 'print') onNavigate?.('character', 'print');
			else if (item.actionId === 'duplicate-character' && character?.id) onDuplicateCharacter?.(character.id);
			else if (item.actionId === 'export-json' && character?.id) onExportCharacter?.(character.id);
			else if (item.actionId === 'roster') onNavigate?.('roster', null);
			else if (item.actionId === 'toggle-pool-side') onTogglePoolSide?.();
			else if (item.actionId === 'roll-pool') onRollPool?.();
			else if (item.actionId === 'clear-pools') onClearPools?.();
			else if (item.actionId === 'open-fonts' || item.actionId === 'open-theme' || item.actionId === 'open-dice') {
				const target = item.actionId === 'open-fonts' ? 'fonts' : item.actionId === 'open-dice' ? 'dice' : 'theme';
				if (mode !== 'character' || submode !== 'edit') {
					onNavigate?.('character', 'edit');
				}
				requestAnimationFrame(() => {
					onSelectElement?.([target]);
				});
			} else if (item.actionId === 'open-storage') onOpenStorageHub?.();
			else if (item.actionId === 'sync-vault') onSyncVaultNow?.();
			else if (item.actionId === 'toggle-theme') onToggleTheme?.();
			if (!keepOpen) onClose?.();
			return;
		}

		if (item.kind === 'character' && item.charId) {
			onLoadCharacter?.(item.charId);
			onClose?.();
			return;
		}

		if (submode === 'play') {
			const isStageable = item.dice.length > 0 || item.canHinder;
			if (isStageable) {
				stageItem(item, !keepOpen, item.dice.length === 0 && item.canHinder);
				return;
			}
			if (item.selector) {
				onSelectElement?.(item.selector);
				scrollSetIntoView(item.setIndex);
				onClose?.();
			}
			return;
		}

		if (keepOpen) return;

		if (mode !== 'character' || submode !== 'edit') {
			onNavigate?.('character', 'edit');
		}
		if (item.selector) {
			const sel = item.selector;
			const setIdx = item.setIndex;
			requestAnimationFrame(() => {
				onSelectElement?.(sel);
				scrollSetIntoView(setIdx);
			});
		}
		onClose?.();
	}

	function handleOptionSelect(item: PaletteItem) {
		const keepOpen = shiftSelectRef.current;
		shiftSelectRef.current = false;
		activateItem(item, keepOpen);
	}

	function clearQuery() {
		setQuery('');
		setActiveIndex(0);
		inputRef.current?.focus();
	}

	function handleValueChange(val: string) {
		const idx = filteredItems.findIndex((item) => item.id === val);
		if (idx !== -1) {
			setActiveIndex(idx);
		}
	}

	function handleKeydown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.altKey && event.key.toLowerCase() === 'p') {
			event.preventDefault();
			onTogglePoolSide?.();
			return;
		}
		if (event.key === 'ArrowDown') {
			if (!filteredItems.length) return;
			event.preventDefault();
			const nextIdx = (safeActiveIndex + 1) % filteredItems.length;
			setActiveIndex(nextIdx);
			const targetEl = listRef.current?.querySelectorAll('[role="option"]')[nextIdx] as HTMLElement | undefined;
			targetEl?.scrollIntoView?.({ block: 'nearest' });
			return;
		}
		if (event.key === 'ArrowUp') {
			if (!filteredItems.length) return;
			event.preventDefault();
			const nextIdx = (safeActiveIndex - 1 + filteredItems.length) % filteredItems.length;
			setActiveIndex(nextIdx);
			const targetEl = listRef.current?.querySelectorAll('[role="option"]')[nextIdx] as HTMLElement | undefined;
			targetEl?.scrollIntoView?.({ block: 'nearest' });
			return;
		}
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			if (submode === 'play') {
				event.preventDefault();
				if (totalPoolCount === 0 && activeItem && (activeItem.dice.length > 0 || activeItem.canHinder)) {
					stageItem(activeItem, false, activeItem.dice.length === 0 && activeItem.canHinder);
				}
				if (totalPoolCount > 0 || (activeItem && (activeItem.dice.length > 0 || activeItem.canHinder))) {
					onRollPool?.();
					onClose?.();
				}
			}
			return;
		}
		if (event.key === 'Enter') {
			if (!activeItem) return;
			event.preventDefault();
			activateItem(activeItem, event.shiftKey);
		}
	}

	return (
		<ModalDialog
			open={open}
			label="Quick palette"
			dialogClass="modal-command-palette rounded-xl border border-border bg-card text-card-foreground shadow-2xl"
			onClose={onClose}
		>
			<Command
				shouldFilter={false}
				loop
				vimBindings={false}
				label="Quick palette"
				value={activeItem?.id ?? ''}
				onValueChange={handleValueChange}
				className="palette-shell rounded-none bg-transparent text-inherit"
			>
				<div className="palette-search-row border-b border-border bg-muted/40">
					<Search className="palette-search-icon size-4 text-muted-foreground shrink-0" aria-hidden="true" />
					<CmdkInput
						ref={inputRef}
						name="commandPaletteQuery"
						value={query}
						onValueChange={(next) => {
							setQuery(next);
							setActiveIndex(0);
						}}
						className="palette-input text-foreground placeholder:text-muted-foreground"
						aria-label="Search traits, SFX, tags, characters, and actions"
						placeholder="Search traits, SFX, #tags, characters, or actions..."
						onKeyDown={handleKeydown}
					/>
					{query && (
						<button
							type="button"
							className={cn(
								'palette-icon-btn rounded-md border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
								FOCUS_RING,
							)}
							aria-label="Clear search"
							onClick={(e) => {
								e.stopPropagation();
								clearQuery();
							}}
						>
							<X className="size-3.5" aria-hidden="true" />
						</button>
					)}
					<button
						type="button"
						className={cn(
							'palette-icon-btn rounded-md border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
							FOCUS_RING,
						)}
						aria-label="Close palette"
						title="Close (Esc)"
						onClick={(e) => {
							e.stopPropagation();
							onClose?.();
						}}
					>
						<X className="size-4" aria-hidden="true" />
					</button>
				</div>

				{submode === 'play' && (
					<div className="palette-play-bar border-b border-border bg-muted/60">
						<span className="palette-pool-summary">
							Pool: <strong>{activePoolSide === 'opposition' ? 'Opposition' : 'Player'}</strong>
							<span className="palette-pool-counts tabular-nums">
								{' '}
								({playerPoolCount} / {oppositionPoolCount})
							</span>
						</span>
						<button
							type="button"
							className={cn('palette-chip-btn rounded-full shadow-2xs transition-colors', FOCUS_RING)}
							title="Switch target pool (Alt+P)"
							onClick={(e) => {
								e.stopPropagation();
								onTogglePoolSide?.();
							}}
						>
							Target {activePoolSide === 'opposition' ? 'Player' : 'Opposition'}
						</button>
					</div>
				)}

				<CommandList
					ref={listRef}
					label="Results"
					className={cn('palette-results max-h-none', filteredItems.length === 0 && 'hidden')}
				>
					{filteredItems.map((item, idx) => (
						<CommandItem
							key={item.id}
							value={item.id}
							className={cn(
								'palette-option items-start rounded-md transition-colors',
								idx === safeActiveIndex && 'is-active',
							)}
							onMouseEnter={() => setActiveIndex(idx)}
							onPointerDown={(e) => {
								shiftSelectRef.current = e.shiftKey;
							}}
							onSelect={() => handleOptionSelect(item)}
						>
							<span className="palette-option-icon inline-flex items-center justify-center text-primary">
								<PaletteIcon kind={item.icon} />
							</span>
							<span className="palette-option-body">
								<span className="palette-option-head">
									<span className="palette-option-title">{item.title}</span>
									{item.subtitle && <span className="palette-option-sub">{item.subtitle}</span>}
								</span>
								{item.description && <span className="palette-option-desc">{item.description}</span>}
								{item.tags.length > 0 && (
									<span className="palette-option-tags">
										{item.tags.map((tag) => (
											<span key={tag} className={cn(badgeVariants({ variant: 'muted' }), 'palette-tag rounded-sm')}>
												#{tag}
											</span>
										))}
									</span>
								)}
							</span>
							<span className="palette-option-meta">
								{item.notation ? (
									<span className="palette-badge-die tabular-nums shadow-2xs">{item.notation}</span>
								) : item.kindLabel ? (
									<span className={cn(badgeVariants({ variant: 'outline' }), 'palette-badge-kind rounded-sm')}>
										{item.kindLabel}
									</span>
								) : item.kind === 'character' ? (
									<span className={cn(badgeVariants({ variant: 'outline' }), 'palette-badge-kind rounded-sm')}>
										Sheet
									</span>
								) : item.kind === 'action' ? (
									<span className={cn(badgeVariants({ variant: 'outline' }), 'palette-badge-kind rounded-sm')}>
										Action
									</span>
								) : null}
							</span>
						</CommandItem>
					))}
				</CommandList>

				{filteredItems.length === 0 && (
					<div className="palette-empty text-muted-foreground" role="status">
						No matching traits, characters, or commands.
					</div>
				)}

				<div className="palette-footer border-t border-border bg-muted/40">
					{submode === 'play' && (
						<div className="palette-footer-actions">
							{activeItem && activeItem.dice.length > 0 && (
								<button
									type="button"
									className={cn('palette-action-btn rounded-md shadow-2xs transition-colors', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										stageItem(activeItem, false, false);
									}}
								>
									<Plus className="size-3.5" aria-hidden="true" />
									<span>Stage {activeItem.notation}</span>
								</button>
							)}
							{activeItem && activeItem.canHinder && (
								<button
									type="button"
									className={cn('palette-action-btn rounded-md shadow-2xs transition-colors', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										stageItem(activeItem, false, true);
									}}
								>
									<Dices className="size-3.5" aria-hidden="true" />
									<span>
										{activeItem.altRoll?.label || 'Alt'} d{activeItem.altRoll?.die || 4}
									</span>
								</button>
							)}
							{totalPoolCount > 0 && (
								<button
									type="button"
									className={cn(
										'palette-action-btn palette-action-primary rounded-md shadow-xs transition-colors',
										FOCUS_RING,
									)}
									onClick={(e) => {
										e.stopPropagation();
										onRollPool?.();
										onClose?.();
									}}
								>
									<Dices className="size-3.5" aria-hidden="true" />
									<span>Roll ({totalPoolCount})</span>
								</button>
							)}
						</div>
					)}
					<div className="palette-hints">
						<span>
							<kbd className="border-border bg-card text-foreground">↑↓</kbd> Move
						</span>
						<span>
							<kbd className="border-border bg-card text-foreground">Enter</kbd>{' '}
							{submode === 'play' ? 'Stage & Close' : 'Select'}
						</span>
						{submode === 'play' && (
							<span>
								<kbd className="border-border bg-card text-foreground">Shift+Enter</kbd> Stage
							</span>
						)}
						{submode === 'play' && (
							<span>
								<kbd className="border-border bg-card text-foreground">Ctrl+Enter</kbd> Roll
							</span>
						)}
					</div>
				</div>
			</Command>
		</ModalDialog>
	);
}

export default CommandPalette;
