import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ChangeEvent,
	type ComponentType,
	type DragEvent as ReactDragEvent,
	type FormEvent,
	type MouseEvent as ReactMouseEvent,
} from 'react';
import {
	AlertTriangle,
	ArrowRight,
	BookOpen,
	Bookmark,
	Check,
	ChevronDown,
	ChevronRight,
	Copy,
	Dices,
	Download,
	Eye,
	FolderOpen,
	HardDrive,
	LayoutGrid,
	Lightbulb,
	Link2,
	Loader2,
	Plus,
	Printer,
	RefreshCw,
	Rss,
	Search,
	Sparkles,
	Tag,
	Trash2,
	Upload,
	X,
} from 'lucide-react';
import type { CommunityCatalogEntry, CommunityCatalogFeed } from '@engine/community-catalog.ts';
import { characterCurioFunctions, type SetPresetEntry } from '@engine/functions.ts';
import {
	characterToSheetTemplate,
	getCuriosityGame,
	getCuriosityPortrait,
	getCuriosityThumbnailUrl,
	getIdentityText,
	getTemplateDescription,
	getTemplateGenre,
	getTemplateHeroImage,
	getTemplateListing,
	getTemplateSubtitle,
	getTemplateTitle,
	getTemplateVariant,
	getView,
	hasTemplateListing,
	isNameSet,
	type Character,
	type SheetTemplate,
	type TraitSet,
} from '@engine/model.ts';
import { DREAMER_ARCHITECT_SHOWCASE, SHOWCASE_TEMPLATES } from '@engine/showcase-templates.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/useToast.tsx';
import { cn } from '@/lib/utils';
import type { TraitSetMiniSlotProps } from './CharacterSheet.tsx';
import { ModalDialog } from './ModalDialog.tsx';
import { PortraitRing } from './PortraitRing.tsx';
import { PresetGalleryCard } from './PresetGalleryCard.tsx';
import { TraitSetFrame } from './TraitSetFrame.tsx';

declare const characterCurioLibraryTemplates: SheetTemplate[] | undefined;

export type ImportedCharacterRecord = Partial<Character> & Record<string, unknown>;
export type RosterFilterMode = 'all' | 'characters' | 'templates';
export type RosterGroupMode = 'none' | 'game' | 'tag';
export type LibraryCategory = 'all' | 'official' | 'reference' | 'saved' | 'community';

interface ImportBuffer {
	newCharacter: ImportedCharacterRecord;
	oldCharacterIndex: number;
	oldCharacter: Character | null;
}

export interface RosterProps {
	characters: Character[];
	openCharacterIDs?: string[];
	sheetTemplates?: SheetTemplate[];
	customPresets?: SetPresetEntry[];
	traitSetMiniComponent?: ComponentType<TraitSetMiniSlotProps>;
	onCreateFromLibrary?: (tmpl: SheetTemplate, asTemplate: boolean, openPrint: boolean) => void;
	onPreviewTemplate?: (tmpl: SheetTemplate) => void;
	onImportFromUrl?: (url: string) => Promise<boolean>;
	onCreateCharacter?: (isTemplate: boolean, templateId?: string | null) => void;
	onCreateFromTemplate?: (characterID: string) => void;
	onToggleTemplate?: (characterID: string) => void;
	onLoadCharacter?: (characterID: string) => void;
	onPlayCharacter?: (characterID: string) => void;
	onDuplicateCharacter?: (characterID: string) => void;
	onOpenGroup?: (characterIDs: string[], groupLabel?: string) => void;
	onUpdateCharacterTags?: (characterID: string, tags: string[]) => void;
	onExportCharacter?: (characterID: string) => void;
	onExportAllCharacters?: () => void;
	onDeleteCharacter?: (id: string) => void;
	onDeleteAllCharacters?: () => void;
	onImportSheetTemplate?: (char: SheetTemplate) => void;
	onImportSetPresets?: (presets: SetPresetEntry[]) => void;
	onDeleteSheetTemplate?: (id: string) => void;
	onImportCharacter?: (character: ImportedCharacterRecord) => void;
	onDeleteCustomPreset?: (id: string) => void;
	onOpenStorageHub?: (tab?: 'vault' | 'backup' | 'storage') => void;
	groupMode?: RosterGroupMode;
	onGroupModeChange?: (mode: RosterGroupMode) => void;
	communityFeeds?: CommunityCatalogFeed[];
	onUpdateCommunityFeeds?: (feeds: CommunityCatalogFeed[]) => void;
	onImportPortableSettings?: (settings: unknown) => void;
	vaultStatusLabel?: string | null;
	vaultNeedsAttention?: boolean;
}

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';
const EMPTY_EDITING: [] = [];

function safeImageUrl(url: unknown): string {
	return characterCurioFunctions.safeImageUrl(url);
}

function safeLinkUrl(url: unknown): string {
	return characterCurioFunctions.safeLinkUrl(url);
}

function cardHeroImage(tmpl: SheetTemplate): string {
	return getTemplateHeroImage(tmpl);
}

function cardRatingTraits(tmpl: SheetTemplate) {
	const listing = getTemplateListing(tmpl) || {};
	const entries: Array<[string, unknown]> = [
		['Setting', listing.setting],
		['Prep', listing.prep],
		['Complexity', listing.complexity],
	];
	const traits: Array<{ name: string; rating: { type: 'Die'; value: number[] } }> = [];
	for (const [label, raw] of entries) {
		const m = /^d(\d+)$/i.exec(String(raw || '').trim());
		if (m) {
			traits.push({
				name: label,
				rating: { type: 'Die', value: [Number(m[1])] },
			});
		}
	}
	return traits;
}

function cardHasRatings(tmpl: SheetTemplate): boolean {
	return cardRatingTraits(tmpl).length > 0;
}

function cardRingCharacter(
	tmpl: SheetTemplate,
): Record<string, unknown> & { traitSets: Array<Record<string, unknown>> } {
	const ratings = cardRatingTraits(tmpl);
	const charView = getView(tmpl?.character);
	const ringColor =
		typeof charView?.primaryColor === 'string' && charView.primaryColor.trim()
			? charView.primaryColor.trim()
			: 'primary';
	return {
		name: getTemplateTitle(tmpl),
		portrait: { url: cardHeroImage(tmpl) },
		view: charView?.diceConfig ? { diceConfig: charView.diceConfig } : {},
		traitSets: [
			{
				id: 'ratings',
				name: 'Ratings',
				view: {
					border: 'none',
					frame: {
						shape: 'circle',
						array: ratings.length ? 'arc' : 'none',
						span: [0, 360],
						...(ratings.length ? { traitsSpan: [45, 135] } : {}),
						stroke: '4px',
						color: ringColor,
					},
				},
				traits: ratings,
			},
		],
	};
}

function cardDescription(tmpl: SheetTemplate): string {
	return getTemplateDescription(tmpl);
}

function cardMetaBadges(tmpl: SheetTemplate): string[] {
	const badges: string[] = [];
	const charView = getView(tmpl?.character);
	const pages = Number(charView?.pageCount || (tmpl as Record<string, unknown>)?.pages || 0);
	if (pages > 0) {
		badges.push(pages === 1 ? '1 Page' : `${pages} Pages`);
	}
	if ((charView?.pageOrientation || charView?.orientation) === 'landscape') {
		badges.push('Landscape');
	}
	const variant = getTemplateVariant(tmpl);
	if (variant && variant !== 'Character File' && variant !== 'Showcase') {
		badges.push(variant);
	}
	return badges;
}

const templateTraitSetsCache = new WeakMap<SheetTemplate, TraitSet[]>();

function resolveTemplateTraitSets(tmpl: SheetTemplate | null | undefined): TraitSet[] {
	if (!tmpl || !tmpl.character) return [];
	if (Array.isArray(tmpl.character.traitSets) && tmpl.character.traitSets.length > 0) {
		return tmpl.character.traitSets;
	}
	const cached = templateTraitSetsCache.get(tmpl);
	if (cached) return cached;
	const resolved = characterCurioFunctions.findTemplateCharacter(tmpl);
	const sets = Array.isArray(resolved?.traitSets) ? resolved.traitSets : [];
	templateTraitSetsCache.set(tmpl, sets);
	return sets;
}

function cardTraitTags(tmpl: SheetTemplate): { visible: string[]; overflow: number } {
	const seen = new Set<string>();
	const names: string[] = [];
	for (const s of resolveTemplateTraitSets(tmpl)) {
		const rawName = String(s?.name || '').trim();
		if (!rawName) continue;
		if (isNameSet(s)) continue;
		if (seen.has(rawName)) continue;
		seen.add(rawName);
		names.push(rawName);
	}
	return {
		visible: names.slice(0, 8),
		overflow: Math.max(0, names.length - 8),
	};
}

function cardSchematicBlocks(tmpl: SheetTemplate): Array<'ring' | 'cut' | 'half' | 'full'> {
	const sets = resolveTemplateTraitSets(tmpl).filter((s) => Boolean(s?.name) && !isNameSet(s));
	return sets.slice(0, 6).map((s) => {
		const view = getView(s);
		const frame = typeof view?.frame === 'object' && view.frame !== null ? view.frame : null;
		const border = typeof view?.border === 'object' && view.border !== null ? view.border : null;
		if (frame?.shape === 'circle' || view?.frame === 'ring') return 'ring';
		if (border?.corner === 'cut') return 'cut';
		if (view?.place?.width === '50%') return 'half';
		return 'full';
	});
}

function isOfficialEntry(t: SheetTemplate): boolean {
	return !t?.userSaved && Boolean(safeLinkUrl(getTemplateListing(t)?.url));
}

function isReferenceEntry(t: SheetTemplate): boolean {
	return !t?.userSaved && !safeLinkUrl(getTemplateListing(t)?.url);
}

function renderDate(timestamp: string | number | Date | null | undefined): string {
	if (timestamp === undefined || timestamp === null) return '';
	return characterCurioFunctions.renderDate(timestamp);
}

function getRelativeDateLabel(
	date1: string | number | Date | null | undefined,
	date2: string | number | Date | null | undefined,
): string {
	const d1 = date1 !== undefined && date1 !== null ? new Date(date1).getTime() : 0;
	const d2 = date2 !== undefined && date2 !== null ? new Date(date2).getTime() : 0;
	if (d2 > d1) return 'newer';
	if (d2 < d1) return 'older';
	return 'same age';
}

export function resolveLibraryTemplates(
	characters: Character[],
	sheetTemplates: SheetTemplate[] = [],
): SheetTemplate[] {
	const customTemplates = sheetTemplates.filter((t) => Boolean(t?.userSaved));
	const base =
		typeof characterCurioLibraryTemplates !== 'undefined' && Array.isArray(characterCurioLibraryTemplates)
			? characterCurioLibraryTemplates
			: [];
	const dreamer = DREAMER_ARCHITECT_SHOWCASE as unknown as SheetTemplate;
	const showcases = SHOWCASE_TEMPLATES as unknown as SheetTemplate[];
	const knownIds = new Set<string>(
		[...customTemplates, dreamer, ...showcases, ...base].map((t) => String(t?.id || '')).filter(Boolean),
	);
	const rosterDemoTemplates: SheetTemplate[] = (characters || [])
		.filter((c) => {
			if (!c || typeof c !== 'object') return false;
			if (!c.isTemplate && !hasTemplateListing(getView(c)?.listing)) return false;
			const tplRef = c.sheet?.template as string | { id?: string } | undefined;
			const linkedId = typeof tplRef === 'string' ? tplRef : String(tplRef?.id || '');
			return !linkedId || !knownIds.has(linkedId);
		})
		.map((c) => ({ ...characterToSheetTemplate(c), userSaved: true }));
	const merged: SheetTemplate[] = [...customTemplates, ...rosterDemoTemplates, dreamer, ...showcases, ...base];
	const seen = new Set<string>();
	return merged.filter((t) => {
		const id = t?.id;
		if (!id || seen.has(id)) return false;
		seen.add(id);
		return true;
	});
}

export function Roster({
	characters,
	openCharacterIDs = [],
	sheetTemplates = [],
	customPresets,
	traitSetMiniComponent: TraitSetMiniComp,
	onCreateFromLibrary,
	onPreviewTemplate,
	onImportFromUrl,
	onCreateCharacter,
	onCreateFromTemplate,
	onToggleTemplate,
	onLoadCharacter,
	onPlayCharacter,
	onDuplicateCharacter,
	onOpenGroup,
	onUpdateCharacterTags,
	onExportCharacter,
	onExportAllCharacters,
	onDeleteCharacter,
	onDeleteAllCharacters,
	onImportSheetTemplate,
	onImportSetPresets,
	onDeleteSheetTemplate,
	onImportCharacter,
	onDeleteCustomPreset,
	onOpenStorageHub,
	groupMode: controlledGroupMode,
	onGroupModeChange,
	communityFeeds: controlledCommunityFeeds,
	onUpdateCommunityFeeds,
	onImportPortableSettings,
	vaultStatusLabel,
	vaultNeedsAttention,
}: RosterProps) {
	const { showToast } = useToast();

	const [filterMode, setFilterMode] = useState<RosterFilterMode>('all');
	const [internalGroupMode, setInternalGroupMode] = useState<RosterGroupMode>('none');
	const groupMode = controlledGroupMode ?? internalGroupMode;
	const updateGroupMode = (next: RosterGroupMode) => {
		setInternalGroupMode(next);
		onGroupModeChange?.(next);
	};
	const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
	const [editingTagsCharId, setEditingTagsCharId] = useState<string | null>(null);
	const [tagDraft, setTagDraft] = useState('');
	const [rosterSearch, setRosterSearch] = useState('');
	const [selectedTemplateId, setSelectedTemplateId] = useState('');

	const [showImportConfirm, setShowImportConfirm] = useState(false);
	const [importBuffer, setImportBuffer] = useState<ImportBuffer | null>(null);
	const [importError, setImportError] = useState('');

	const [libraryLoading, setLibraryLoading] = useState(false);
	const [libraryError, setLibraryError] = useState('');
	const [libraryBundleEpoch, setLibraryBundleEpoch] = useState(0);

	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
	const [characterToDelete, setCharacterToDelete] = useState<Character | null>(null);
	const [showLibrary, setShowLibrary] = useState(false);
	const [showTraitSetMini, setShowTraitSetMini] = useState(false);
	const [editingCustomPreset, setEditingCustomPreset] = useState<SetPresetEntry | null>(null);
	const [librarySearch, setLibrarySearch] = useState('');
	const [libraryCategory, setLibraryCategory] = useState<LibraryCategory>('all');
	const [isDragOver, setIsDragOver] = useState(false);

	const [showUrlImport, setShowUrlImport] = useState(false);
	const [urlImportDraft, setUrlImportDraft] = useState('');
	const [urlImportBusy, setUrlImportBusy] = useState(false);
	const [urlImportError, setUrlImportError] = useState('');
	const [showFeedsPanel, setShowFeedsPanel] = useState(false);
	const [feedUrlDraft, setFeedUrlDraft] = useState('');
	const [feedBusy, setFeedBusy] = useState(false);
	const [feedError, setFeedError] = useState('');
	const [internalCommunityFeeds, setInternalCommunityFeeds] = useState<CommunityCatalogFeed[]>([]);
	const communityFeeds = controlledCommunityFeeds ?? internalCommunityFeeds;
	const updateCommunityFeeds = (next: CommunityCatalogFeed[]) => {
		setInternalCommunityFeeds(next);
		onUpdateCommunityFeeds?.(next);
	};
	const [loadingCommunityKey, setLoadingCommunityKey] = useState<string | null>(null);

	const [internalCustomPresets, setInternalCustomPresets] = useState<SetPresetEntry[]>(() =>
		characterCurioFunctions.getCustomSetPresets(),
	);

	const effectiveCustomPresets = customPresets !== undefined ? customPresets : internalCustomPresets;

	const inputFileRef = useRef<HTMLInputElement | null>(null);
	const importQueueRef = useRef<ImportedCharacterRecord[]>([]);
	const importBufferRef = useRef<ImportBuffer | null>(null);
	const importTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const libraryLoadingRef = useRef(false);

	const charactersRef = useRef(characters);
	charactersRef.current = characters;
	const onImportCharacterRef = useRef(onImportCharacter);
	onImportCharacterRef.current = onImportCharacter;

	useEffect(() => {
		setInternalCustomPresets(characterCurioFunctions.getCustomSetPresets());
		const unsubscribe = characterCurioFunctions.onCustomSetPresetsChange((next) => {
			setInternalCustomPresets(next);
		});
		return () => {
			unsubscribe();
			if (importTimerRef.current !== null) {
				clearTimeout(importTimerRef.current);
				importTimerRef.current = null;
			}
		};
	}, []);

	const loadLibraryTemplates = useCallback(() => {
		if (typeof characterCurioLibraryTemplates !== 'undefined' || libraryLoadingRef.current) return;
		if (typeof document === 'undefined') return;
		const existing = document.querySelector('script[data-curio-library-bundle]');
		if (existing) return;

		libraryLoadingRef.current = true;
		setLibraryLoading(true);
		setLibraryError('');

		const script = document.createElement('script');
		script.setAttribute('data-curio-library-bundle', 'true');
		// `?v=` is rewritten to the content hash of js/templates.bundle.js by
		// scripts/version-assets.js during `npm run build`.
		script.src = 'js/templates.bundle.js?v=33';
		script.onload = () => {
			libraryLoadingRef.current = false;
			setLibraryLoading(false);
			setLibraryBundleEpoch((epoch) => epoch + 1);
		};
		script.onerror = () => {
			libraryLoadingRef.current = false;
			setLibraryLoading(false);
			setLibraryError('Could not load the Library. Check your connection and try again.');
		};
		document.head.appendChild(script);
	}, []);

	useEffect(() => {
		if (typeof characterCurioLibraryTemplates === 'undefined') {
			loadLibraryTemplates();
		}
	}, [loadLibraryTemplates]);

	const starterShowcases = useMemo<SheetTemplate[]>(
		() => [DREAMER_ARCHITECT_SHOWCASE, ...SHOWCASE_TEMPLATES] as unknown as SheetTemplate[],
		[],
	);

	const templateSheets = useMemo(() => characters.filter((c) => Boolean(c.isTemplate)), [characters]);

	const charactersSorted = useMemo(() => {
		const ts = (d: unknown) => (typeof d === 'string' || typeof d === 'number' ? new Date(d).getTime() || 0 : 0);
		return [...characters].sort((a, b) => {
			const aDate = Math.max(ts(a.dateCreated), ts(a.dateModified), ts(a.dateTouched));
			const bDate = Math.max(ts(b.dateCreated), ts(b.dateModified), ts(b.dateTouched));
			return bDate - aDate;
		});
	}, [characters]);

	const matchingCharacters = useMemo(() => {
		const q = rosterSearch.toLowerCase().trim();
		if (!q) return charactersSorted;
		return charactersSorted.filter((c) => {
			const name = (c.name || '').toLowerCase();
			const game = getCuriosityGame(c).toLowerCase();
			const type = String((c as Record<string, unknown>).type || getView(c)?.type || '').toLowerCase();
			return (
				name.includes(q) ||
				game.includes(q) ||
				type.includes(q) ||
				characterCurioFunctions.characterMatchesTagQuery(c, q)
			);
		});
	}, [charactersSorted, rosterSearch]);

	const allCount = matchingCharacters.length;
	const characterCount = useMemo(() => matchingCharacters.filter((c) => !c.isTemplate).length, [matchingCharacters]);
	const templateCount = useMemo(
		() => matchingCharacters.filter((c) => Boolean(c.isTemplate)).length,
		[matchingCharacters],
	);

	const charactersFiltered = useMemo(() => {
		if (filterMode === 'templates') return matchingCharacters.filter((c) => Boolean(c.isTemplate));
		if (filterMode === 'characters') return matchingCharacters.filter((c) => !c.isTemplate);
		return matchingCharacters;
	}, [matchingCharacters, filterMode]);

	const allRosterTags = useMemo(() => {
		const map = new Map<string, string>();
		for (const c of characters) {
			if (!Array.isArray(c.tags)) continue;
			for (const raw of c.tags) {
				const t = String(raw || '').trim();
				if (!t) continue;
				const key = t.toLowerCase();
				if (!map.has(key)) map.set(key, t);
			}
		}
		return [...map.values()].sort((a, b) => a.localeCompare(b));
	}, [characters]);

	const groupedCharacters = useMemo(() => {
		if (groupMode === 'none') return [];
		const buckets = new Map<string, { key: string; label: string; isFallback: boolean; items: Character[] }>();
		const pushTo = (key: string, label: string, isFallback: boolean, ch: Character) => {
			let b = buckets.get(key);
			if (!b) {
				b = { key, label, isFallback, items: [] };
				buckets.set(key, b);
			}
			b.items.push(ch);
		};
		for (const ch of charactersFiltered) {
			if (groupMode === 'game') {
				const game = getCuriosityGame(ch).trim();
				if (game) {
					pushTo(`game:${game.toLowerCase()}`, game, false, ch);
				} else {
					pushTo('game:__none__', 'No Game', true, ch);
				}
			} else {
				const rawTags = Array.isArray(ch.tags)
					? ch.tags.map((t) => String(t || '').trim()).filter((t) => t.length > 0)
					: [];
				const seenForChar = new Set<string>();
				for (const t of rawTags) {
					const low = t.toLowerCase();
					if (seenForChar.has(low)) continue;
					seenForChar.add(low);
					const canonical = buckets.get(`tag:${low}`)?.label || t;
					pushTo(`tag:${low}`, canonical, false, ch);
				}
				if (seenForChar.size === 0) {
					pushTo('tag:__untagged__', 'Untagged', true, ch);
				}
			}
		}
		return [...buckets.values()].sort((a, b) => {
			if (a.isFallback !== b.isFallback) return a.isFallback ? 1 : -1;
			return a.label.localeCompare(b.label);
		});
	}, [charactersFiltered, groupMode]);

	function toggleGroupCollapse(groupKey: string) {
		setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
	}

	function toggleTagEditor(charId: string) {
		setEditingTagsCharId((prev) => (prev === charId ? null : charId));
		setTagDraft('');
	}

	function addTagsToCharacter(character: Character, rawInput: string) {
		if (!onUpdateCharacterTags) return;
		const existing = Array.isArray(character.tags) ? character.tags : [];
		const additions = rawInput
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean);
		if (additions.length === 0) return;
		const seen = new Set<string>();
		const merged: string[] = [];
		for (const tag of [...existing, ...additions]) {
			const normalized = tag.trim();
			if (!normalized) continue;
			const key = normalized.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			merged.push(normalized);
		}
		onUpdateCharacterTags(character.id, merged);
		setTagDraft('');
	}

	function removeTagFromCharacter(character: Character, tagToRemove: string) {
		if (!onUpdateCharacterTags) return;
		const existing = Array.isArray(character.tags) ? character.tags : [];
		const low = tagToRemove.trim().toLowerCase();
		onUpdateCharacterTags(
			character.id,
			existing.filter(
				(t) =>
					String(t || '')
						.trim()
						.toLowerCase() !== low,
			),
		);
	}

	const customTemplates = useMemo<SheetTemplate[]>(
		() => (sheetTemplates || []).filter((t) => Boolean(t?.userSaved)),
		[sheetTemplates],
	);

	const libraryTemplates = useMemo<SheetTemplate[]>(() => {
		void libraryBundleEpoch;
		return resolveLibraryTemplates(characters, sheetTemplates);
	}, [characters, sheetTemplates, libraryBundleEpoch]);

	const isSavedSheetTemplate = useCallback(
		(tmpl: SheetTemplate): boolean => {
			return Boolean(tmpl?.userSaved && customTemplates.some((ct) => ct?.id === tmpl?.id));
		},
		[customTemplates],
	);

	const communityEntries = useMemo<CommunityCatalogEntry[]>(
		() => communityFeeds.flatMap((feed) => feed.entries),
		[communityFeeds],
	);

	const libraryCategoryCounts = useMemo(() => {
		const all = libraryTemplates;
		return {
			all: all.length + communityEntries.length,
			official: all.filter(isOfficialEntry).length,
			reference: all.filter(isReferenceEntry).length,
			saved: all.filter((t) => Boolean(t?.userSaved)).length,
			community: communityEntries.length,
		};
	}, [communityEntries.length, libraryTemplates]);

	const effectiveLibraryCategory: LibraryCategory =
		libraryCategory === 'saved' && libraryCategoryCounts.saved === 0
			? 'all'
			: libraryCategory === 'community' && libraryCategoryCounts.community === 0
				? 'all'
				: libraryCategory;

	const libraryTemplatesFiltered = useMemo(() => {
		if (effectiveLibraryCategory === 'community') return [];
		let list = libraryTemplates;
		if (effectiveLibraryCategory === 'official') {
			list = list.filter(isOfficialEntry);
		} else if (effectiveLibraryCategory === 'reference') {
			list = list.filter(isReferenceEntry);
		} else if (effectiveLibraryCategory === 'saved') {
			list = list.filter((t) => Boolean(t?.userSaved));
		}
		if (librarySearch && librarySearch.trim().length) {
			const q = librarySearch.toLowerCase().trim();
			list = list.filter(
				(t) =>
					getTemplateTitle(t).toLowerCase().includes(q) ||
					String(t?.id || '')
						.toLowerCase()
						.includes(q) ||
					getTemplateSubtitle(t).toLowerCase().includes(q) ||
					getTemplateGenre(t).toLowerCase().includes(q) ||
					getTemplateVariant(t).toLowerCase().includes(q) ||
					getTemplateDescription(t).toLowerCase().includes(q) ||
					getCuriosityGame(t?.character).toLowerCase().includes(q) ||
					resolveTemplateTraitSets(t).some((s) =>
						String(s?.name || '')
							.toLowerCase()
							.includes(q),
					),
			);
		}
		return list;
	}, [libraryTemplates, effectiveLibraryCategory, librarySearch]);

	const communityEntriesFiltered = useMemo(() => {
		if (effectiveLibraryCategory !== 'all' && effectiveLibraryCategory !== 'community') return [];
		let list = communityEntries;
		if (librarySearch && librarySearch.trim().length) {
			const q = librarySearch.toLowerCase().trim();
			list = list.filter(
				(e) =>
					e.title.toLowerCase().includes(q) ||
					(e.subtitle || '').toLowerCase().includes(q) ||
					(e.genre || '').toLowerCase().includes(q) ||
					(e.author || '').toLowerCase().includes(q) ||
					(e.description || '').toLowerCase().includes(q) ||
					e.feedTitle.toLowerCase().includes(q) ||
					(e.tags || []).some((t) => t.toLowerCase().includes(q)) ||
					(e.traitSetNames || []).some((s) => s.toLowerCase().includes(q)),
			);
		}
		return list;
	}, [communityEntries, effectiveLibraryCategory, librarySearch]);

	const totalLibraryVisible = libraryTemplatesFiltered.length + communityEntriesFiltered.length;
	const totalLibraryAvailable = libraryTemplates.length + communityEntries.length;

	function resetLibraryFilters() {
		setLibrarySearch('');
		setLibraryCategory('all');
	}

	function openLibrary() {
		setShowLibrary(true);
		loadLibraryTemplates();
	}

	function useLibrary(tmpl: SheetTemplate, asTemplate = false, openPrint = false) {
		setShowLibrary(false);
		onCreateFromLibrary?.(tmpl, asTemplate, openPrint);
	}

	async function handleUrlImportSubmit(e: FormEvent) {
		e.preventDefault();
		const trimmed = urlImportDraft.trim();
		if (!trimmed) {
			setUrlImportError('Enter a template or curiosity URL.');
			return;
		}
		setUrlImportBusy(true);
		setUrlImportError('');
		try {
			const mod = await import('@engine/community-catalog.ts');
			const normalized = mod.normalizeExternalCurioUrl(trimmed);
			if (!normalized) {
				throw new Error('External import links must use HTTPS.');
			}
			if (onImportFromUrl) {
				const ok = await onImportFromUrl(normalized);
				if (ok) {
					setUrlImportDraft('');
					setShowUrlImport(false);
					setShowLibrary(false);
				}
			} else {
				const parsed = await mod.fetchCommunityTemplate(normalized);
				setUrlImportDraft('');
				setShowUrlImport(false);
				setShowLibrary(false);
				onPreviewTemplate?.(parsed.template);
			}
		} catch (err) {
			setUrlImportError(err instanceof Error ? err.message : 'Could not load external file.');
		} finally {
			setUrlImportBusy(false);
		}
	}

	async function handleAddFeedSubmit(e: FormEvent) {
		e.preventDefault();
		const trimmed = feedUrlDraft.trim();
		if (!trimmed) {
			setFeedError('Enter a catalog URL.');
			return;
		}
		setFeedBusy(true);
		setFeedError('');
		try {
			const mod = await import('@engine/community-catalog.ts');
			const { feed, feeds } = await mod.subscribeCommunityFeed(trimmed, communityFeeds);
			updateCommunityFeeds(feeds);
			setFeedUrlDraft('');
			setLibraryCategory('community');
			showToast(`Added feed: ${feed.title}`);
		} catch (err) {
			setFeedError(err instanceof Error ? err.message : 'Could not load catalog.');
		} finally {
			setFeedBusy(false);
		}
	}

	async function handleRefreshFeed(feedId: string) {
		setFeedBusy(true);
		setFeedError('');
		try {
			const mod = await import('@engine/community-catalog.ts');
			const { feed, feeds } = await mod.refreshCommunityFeed(feedId, communityFeeds);
			updateCommunityFeeds(feeds);
			if (feed?.lastError) {
				setFeedError(feed.lastError);
			} else if (feed) {
				showToast(`Refreshed feed: ${feed.title}`);
			}
		} finally {
			setFeedBusy(false);
		}
	}

	async function handleRemoveFeed(feedId: string) {
		const mod = await import('@engine/community-catalog.ts');
		updateCommunityFeeds(mod.removeCommunityFeed(feedId, communityFeeds));
		showToast('Removed feed');
	}

	async function handleCopyLaunchLink(tmplId: string, remoteUrl?: string) {
		const mod = await import('@engine/community-catalog.ts');
		const url = mod.buildTemplateLaunchUrl(tmplId, remoteUrl);
		try {
			if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
				await navigator.clipboard.writeText(url);
				showToast('Launch link copied');
				return;
			}
		} catch {
			// fall through to info toast
		}
		showToast(url);
	}

	async function handleCommunityEntryAction(entry: CommunityCatalogEntry, action: 'preview' | 'character' | 'save') {
		const busyKey = `${entry.feedId}:${entry.id}:${action}`;
		setLoadingCommunityKey(busyKey);
		try {
			const mod = await import('@engine/community-catalog.ts');
			const parsed = await mod.fetchCommunityTemplate(entry.url);
			const tmpl: SheetTemplate = {
				...parsed.template,
				id: parsed.template.id || entry.id,
				character: {
					...parsed.template.character,
					description: getTemplateDescription(parsed.template) || entry.description,
					view: {
						...parsed.template.character?.view,
						listing: {
							...getTemplateListing(parsed.template),
							title: getTemplateTitle(parsed.template) || entry.title,
							subtitle: getTemplateSubtitle(parsed.template) || entry.subtitle,
							genre: getTemplateGenre(parsed.template) || entry.genre,
						},
					},
				},
			};
			if (action === 'preview') {
				setShowLibrary(false);
				onPreviewTemplate?.(tmpl);
			} else if (action === 'character') {
				useLibrary(tmpl, false, false);
			} else {
				onImportSheetTemplate?.(tmpl);
			}
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Could not load community template.', { tone: 'error' });
		} finally {
			setLoadingCommunityKey(null);
		}
	}

	function createCharacter() {
		if (selectedTemplateId && selectedTemplateId.startsWith('library:')) {
			const id = selectedTemplateId.slice('library:'.length);
			const tmpl = libraryTemplates.find((t) => t.id === id);
			if (tmpl) {
				useLibrary(tmpl, false, false);
				return;
			}
		}
		onCreateCharacter?.(false, selectedTemplateId || null);
	}

	function promptDeleteCharacter(character: Character) {
		setCharacterToDelete(character);
		setShowDeleteConfirm(true);
	}

	function cancelDeleteCharacter() {
		setCharacterToDelete(null);
		setShowDeleteConfirm(false);
	}

	function confirmDeleteCharacter() {
		if (characterToDelete) {
			onDeleteCharacter?.(characterToDelete.id);
		}
		setCharacterToDelete(null);
		setShowDeleteConfirm(false);
	}

	function resetRosterFilters() {
		setRosterSearch('');
		setFilterMode('all');
	}

	function importStart() {
		inputFileRef.current?.click();
	}

	const deliverImportedCharacter = useCallback((character: ImportedCharacterRecord) => {
		const dateProperties: Array<'dateCreated' | 'dateModified'> = ['dateCreated', 'dateModified'];
		for (const property of dateProperties) {
			const val = character[property];
			if (typeof val === 'number') {
				character[property] = new Date(val).toISOString();
			}
		}
		onImportCharacterRef.current?.(character);
	}, []);

	const importNextQueueItem = useCallback(() => {
		if (!importQueueRef.current.length || importBufferRef.current !== null) return;

		const newCharacter = importQueueRef.current.shift();
		if (!newCharacter) return;

		const c = charactersRef.current.findIndex((existingCharacter) => existingCharacter.id === newCharacter.id);

		const nextBuffer: ImportBuffer = {
			newCharacter,
			oldCharacterIndex: c,
			oldCharacter: c !== -1 ? charactersRef.current[c] : null,
		};

		if (c !== -1) {
			importBufferRef.current = nextBuffer;
			setImportBuffer(nextBuffer);
			setShowImportConfirm(true);
		} else {
			deliverImportedCharacter(newCharacter);
			if (inputFileRef.current) inputFileRef.current.value = '';
			if (importTimerRef.current !== null) clearTimeout(importTimerRef.current);
			importTimerRef.current = setTimeout(() => {
				importTimerRef.current = null;
				importNextQueueItem();
			}, 0);
		}
	}, [deliverImportedCharacter]);

	function scheduleNextImport() {
		if (importTimerRef.current !== null) clearTimeout(importTimerRef.current);
		importTimerRef.current = setTimeout(() => {
			importTimerRef.current = null;
			importNextQueueItem();
		}, 0);
	}

	function importCancel() {
		setShowImportConfirm(false);
		importBufferRef.current = null;
		setImportBuffer(null);
		if (inputFileRef.current) inputFileRef.current.value = '';
		scheduleNextImport();
	}

	function importConfirm() {
		const currentBuffer = importBufferRef.current;
		if (!currentBuffer) return;
		const character = currentBuffer.newCharacter;

		setShowImportConfirm(false);
		importBufferRef.current = null;
		setImportBuffer(null);
		if (inputFileRef.current) inputFileRef.current.value = '';

		deliverImportedCharacter(character);

		scheduleNextImport();
	}

	function processImportFiles(files: FileList | null | undefined) {
		if (!files || !files.length) return;

		setImportError('');

		for (let i = 0; i < files.length; i++) {
			const file = files[i];

			if (file.size > 25 * 1024 * 1024) {
				setImportError(`“${file.name}” is larger than 25 MB and was skipped.`);
				continue;
			}

			const reader = new FileReader();
			reader.onload = () => {
				try {
					const data = JSON.parse(reader.result as string);
					if (
						data &&
						!Array.isArray(data) &&
						data.format === 'character-curio-set' &&
						data.traitSet &&
						typeof data.traitSet === 'object'
					) {
						onImportSetPresets?.([data as SetPresetEntry]);
						return;
					}
					let presetsAdded = 0;
					if (data && !Array.isArray(data) && Array.isArray(data.presets) && data.presets.length > 0) {
						onImportSetPresets?.(data.presets as SetPresetEntry[]);
						presetsAdded = data.presets.length;
					}
					let settingsAdded = false;
					if (data && !Array.isArray(data) && data.settings && typeof data.settings === 'object') {
						onImportPortableSettings?.(data.settings);
						settingsAdded = true;
					}
					let candidates: unknown[] = [];
					if (Array.isArray(data)) {
						candidates = data;
					} else if (data && data.characters && Array.isArray(data.characters)) {
						candidates = data.characters;
					} else if (
						data &&
						typeof data === 'object' &&
						(data.id ||
							typeof data.name === 'string' ||
							Array.isArray(data.traitSets) ||
							(data.sets && typeof data.sets === 'object' && !Array.isArray(data.sets)))
					) {
						candidates = [data];
					} else if (data && data.data && typeof data.data === 'object') {
						// Upstream envelope (e.g. { version: 2, data: {...} }): pass the
						// whole envelope through - sanitizeImportedCharacter unwraps it
						// and mints a fresh UUID when the payload has no id, so this
						// imports as new.
						candidates = Array.isArray(data.data) ? data.data : [data];
					}
					if (!candidates.length && presetsAdded === 0 && !settingsAdded) {
						setImportError(`No characters found in “${file.name}”.`);
					}
					let added = 0;
					let templatesAdded = 0;
					let invalidSkipped = 0;
					candidates.forEach((char) => {
						if (!characterCurioFunctions.isValidCurrentCharacter(char)) {
							invalidSkipped++;
							return;
						}
						if (characterCurioFunctions.isSheetTemplateFile(char)) {
							onImportSheetTemplate?.(char as unknown as SheetTemplate);
							templatesAdded++;
							return;
						}
						const clean = characterCurioFunctions.sanitizeImportedCharacter(char);
						if (clean) {
							importQueueRef.current.push(clean);
							added++;
						}
					});
					const nonTemplateCandidates = candidates.filter((c) => !characterCurioFunctions.isSheetTemplateFile(c));
					if (added < nonTemplateCandidates.length) {
						const skippedCount = nonTemplateCandidates.length - added;
						setImportError(
							`Skipped ${skippedCount} invalid entr${skippedCount === 1 ? 'y' : 'ies'} in “${file.name}”.`,
						);
					}
					if (invalidSkipped && added === 0 && templatesAdded === 0 && presetsAdded === 0 && !settingsAdded) {
						setImportError(characterCurioFunctions.INVALID_FILE_MESSAGE);
					}
					importNextQueueItem();
				} catch {
					setImportError(`Could not read “${file.name}” as a character file.`);
				}
			};
			reader.onerror = () => {
				setImportError('Could not read the selected file.');
			};
			reader.readAsText(file);
		}
	}

	function importGetUploads(event: ChangeEvent<HTMLInputElement>) {
		processImportFiles(event.target.files);
	}

	function onRosterDragOver(event: ReactDragEvent<HTMLElement>) {
		if (!event.dataTransfer?.types?.includes('Files')) return;
		event.preventDefault();
		setIsDragOver(true);
	}

	function onRosterDragLeave(event: ReactDragEvent<HTMLElement>) {
		const current = event.currentTarget;
		const related = event.relatedTarget as Node | null;
		if (current && related && current.contains(related)) return;
		setIsDragOver(false);
	}

	function onRosterDrop(event: ReactDragEvent<HTMLElement>) {
		setIsDragOver(false);
		if (!event.dataTransfer?.files?.length) return;
		event.preventDefault();
		processImportFiles(event.dataTransfer.files);
	}

	function openSetBuilder(preset: SetPresetEntry | null = null) {
		setEditingCustomPreset(preset);
		setShowTraitSetMini(true);
	}

	function removeCustomPreset(id: string) {
		if (onDeleteCustomPreset) {
			onDeleteCustomPreset(id);
			return;
		}
		const removed = characterCurioFunctions.getCustomSetPresets().find((p) => p.id === id);
		const next = characterCurioFunctions.deleteCustomSetPreset(id);
		setInternalCustomPresets(next);
		if (removed) {
			showToast(`Removed preset "${removed.label}"`, {
				actionLabel: 'Undo',
				onAction: () => {
					characterCurioFunctions.upsertCustomSetPresets([removed]);
				},
			});
		}
	}

	function handleApplyMiniSet(_updatedSet: TraitSet) {
		setShowTraitSetMini(false);
		setEditingCustomPreset(null);
	}

	return (
		<section
			className={cn('roster font-ui', isDragOver && 'is-drag-over')}
			onDragOver={onRosterDragOver}
			onDragLeave={onRosterDragLeave}
			onDrop={onRosterDrop}
		>
			<div className="roster-inner">
				<h1 className="sr-only">Character Roster</h1>

				{/* COMMAND BAR: CREATE / LIBRARY / UTILITIES */}
				<Card className="roster-button-container shadow-xs">
					<div className="roster-button-container-inner">
						<div className="roster-primary-actions">
							<Button
								variant="default"
								className={cn(
									'roster-button roster-button-library h-auto min-h-10 px-4 py-2 text-xs font-bold tracking-wider uppercase shadow-xs',
									FOCUS_RING,
								)}
								onClick={(e: ReactMouseEvent<HTMLButtonElement>) => {
									e.stopPropagation();
									openLibrary();
								}}
							>
								<span>
									<BookOpen className="size-4" aria-hidden="true" /> Library
								</span>
							</Button>

							<Button
								variant="interactive"
								className={cn(
									'roster-button roster-button-new h-auto min-h-10 px-4 py-2 text-xs font-bold tracking-wider uppercase shadow-xs',
									FOCUS_RING,
								)}
								onClick={(e: ReactMouseEvent<HTMLButtonElement>) => {
									e.stopPropagation();
									createCharacter();
								}}
							>
								<span>
									<Lightbulb className="size-4" aria-hidden="true" /> New Curiosity
								</span>
							</Button>

							<label className="roster-template-picker border-border bg-card text-foreground transition-colors hover:border-ring/50">
								<span className="picker-label">Template</span>
								<select
									id="roster-template-picker"
									name="selectedTemplateId"
									value={selectedTemplateId}
									onChange={(e) => setSelectedTemplateId(e.target.value)}
									className={cn('picker-select', FOCUS_RING)}
									aria-label="Template"
								>
									<option value="">None</option>
									{templateSheets.length > 0 && (
										<optgroup label="Saved Templates">
											{templateSheets.map((tmpl) => (
												<option key={tmpl.id} value={tmpl.id}>
													{tmpl.name || 'Unnamed Template'}
												</option>
											))}
										</optgroup>
									)}
									<optgroup label="Library Templates">
										{libraryTemplates.map((tmpl) => (
											<option key={tmpl.id} value={`library:${tmpl.id}`}>
												{getTemplateTitle(tmpl)}
											</option>
										))}
									</optgroup>
								</select>
							</label>
						</div>

						<div className="roster-utility-actions">
							<Button
								variant="outline"
								className={cn(
									'roster-button roster-button-import h-auto min-h-10 px-4 py-2 text-xs font-bold tracking-wider uppercase',
									FOCUS_RING,
								)}
								onClick={(e) => {
									e.stopPropagation();
									importStart();
								}}
							>
								<span>
									<Upload className="size-4" aria-hidden="true" /> Import
								</span>
							</Button>

							<Button
								variant="outline"
								className={cn(
									'roster-button roster-button-card-builder h-auto min-h-10 px-4 py-2 text-xs font-bold tracking-wider uppercase',
									FOCUS_RING,
								)}
								onClick={(e) => {
									e.stopPropagation();
									openSetBuilder(null);
								}}
							>
								<span>
									<LayoutGrid className="size-4" aria-hidden="true" /> Set Builder
								</span>
							</Button>

							{(onOpenStorageHub ||
								onExportAllCharacters ||
								characters.length > 0 ||
								(effectiveCustomPresets && effectiveCustomPresets.length > 0)) && (
								<Button
									variant="outline"
									className={cn(
										'roster-button roster-button-storage h-auto min-h-10 px-4 py-2 text-xs font-bold tracking-wider uppercase',
										FOCUS_RING,
									)}
									onClick={(e) => {
										e.stopPropagation();
										if (onOpenStorageHub) onOpenStorageHub();
										else onExportAllCharacters?.();
									}}
								>
									<span>
										<HardDrive className="size-4" aria-hidden="true" /> Data &amp; Storage
										{vaultStatusLabel && (
											<span className={cn('roster-storage-badge', vaultNeedsAttention && 'is-overdue')}>
												{vaultStatusLabel}
											</span>
										)}
									</span>
								</Button>
							)}
						</div>

						{importError && (
							<div className="roster-import-error" role="alert">
								{importError}
							</div>
						)}
					</div>
				</Card>

				{/* SEARCH & FILTER CONTROLS */}
				{characters.length > 0 && (
					<div className="roster-controls-bar">
						<div role="search" className="roster-search">
							<div className="roster-search-input">
								<Search className="roster-search-icon size-4" aria-hidden="true" />
								<input
									type="text"
									id="roster-search"
									name="rosterSearch"
									value={rosterSearch}
									onChange={(e) => setRosterSearch(e.target.value)}
									placeholder="Search curiosities, games, or tags..."
									aria-label="Search characters"
									autoCorrect="off"
									autoCapitalize="none"
									spellCheck={false}
									className={cn('transition-colors', FOCUS_RING)}
								/>
								{rosterSearch && (
									<Button
										variant="ghost"
										size="icon-xs"
										className={cn('roster-search-clear rounded-full', FOCUS_RING)}
										aria-label="Clear search"
										onClick={() => setRosterSearch('')}
									>
										<X className="size-3.5" aria-hidden="true" />
									</Button>
								)}
							</div>
						</div>

						<div className="roster-bar-rows">
							<div className="roster-filter-tabs" role="group" aria-label="Filter sheets">
								<Button
									variant={filterMode === 'all' ? 'default' : 'outline'}
									size="sm"
									className={cn(
										filterMode === 'all' &&
											'active text-primary-foreground [&_.tab-count]:text-primary-foreground [&_.tab-count]:opacity-100',
										'h-auto rounded-full px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide',
										FOCUS_RING,
									)}
									aria-pressed={filterMode === 'all'}
									onClick={() => setFilterMode('all')}
								>
									All <span className="tab-count">({allCount})</span>
								</Button>
								<Button
									variant={filterMode === 'characters' ? 'default' : 'outline'}
									size="sm"
									className={cn(
										filterMode === 'characters' &&
											'active text-primary-foreground [&_.tab-count]:text-primary-foreground [&_.tab-count]:opacity-100',
										'h-auto rounded-full px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide',
										FOCUS_RING,
									)}
									aria-pressed={filterMode === 'characters'}
									onClick={() => setFilterMode('characters')}
								>
									Curiosities <span className="tab-count">({characterCount})</span>
								</Button>
								<Button
									variant={filterMode === 'templates' ? 'default' : 'outline'}
									size="sm"
									className={cn(
										filterMode === 'templates' &&
											'active text-primary-foreground [&_.tab-count]:text-primary-foreground [&_.tab-count]:opacity-100',
										'h-auto rounded-full px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide',
										FOCUS_RING,
									)}
									aria-pressed={filterMode === 'templates'}
									onClick={() => setFilterMode('templates')}
								>
									Templates <span className="tab-count">({templateCount})</span>
								</Button>
							</div>

							<div className="roster-group-tabs" role="group" aria-label="Group sheets">
								<span className="roster-group-tabs-label">Group</span>
								{(['none', 'game', 'tag'] as const).map((gm) => (
									<Button
										key={gm}
										variant={groupMode === gm ? 'default' : 'outline'}
										size="sm"
										className={cn(
											groupMode === gm && 'active text-primary-foreground',
											'h-auto rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-wide',
											FOCUS_RING,
										)}
										aria-pressed={groupMode === gm}
										onClick={() => updateGroupMode(gm)}
									>
										{gm === 'none' ? 'None' : gm === 'game' ? 'Game' : 'Tag'}
									</Button>
								))}
							</div>
						</div>
					</div>
				)}

				{/* EMPTY ROSTER ONBOARDING & STARTER SHOWCASES */}
				{characters.length === 0 ? (
					<section className="roster-onboarding" aria-label="Featured templates">
						<div className="roster-onboarding-header">
							<div>
								<h2 className="roster-onboarding-title">Featured Templates</h2>
								<p className="roster-onboarding-sub">
									No saved sheets yet. Pick a template, start blank, or import JSON.
								</p>
							</div>
							<Button
								variant="outline"
								size="sm"
								className={cn('roster-onboarding-browse h-auto rounded-full text-xs font-bold uppercase', FOCUS_RING)}
								onClick={openLibrary}
							>
								<span>All ({libraryTemplates.length})</span>
								<ArrowRight className="size-3.5" aria-hidden="true" />
							</Button>
						</div>

						<div className="roster-starter-grid">
							{starterShowcases.map((tmpl) => {
								const heroUrl = cardHeroImage(tmpl);
								const safeHero = heroUrl ? safeImageUrl(heroUrl) : '';
								const genre = getTemplateGenre(tmpl);
								const subtitle = getTemplateSubtitle(tmpl);
								const desc = cardDescription(tmpl);
								return (
									<article
										className="roster-starter-card border-border bg-card text-card-foreground shadow-xs transition-all hover:border-primary/40 hover:shadow-md"
										key={String(tmpl.id)}
									>
										<div className="roster-starter-top">
											{heroUrl ? (
												<img
													className="roster-starter-thumb"
													src={safeHero}
													alt=""
													width={64}
													height={64}
													loading="lazy"
													decoding="async"
												/>
											) : (
												<div className="roster-starter-schematic" aria-hidden="true">
													{cardSchematicBlocks(tmpl)
														.slice(0, 4)
														.map((kind, idx) => (
															<span key={idx} className={cn('starter-schematic-block', `is-${kind}`)} />
														))}
												</div>
											)}

											<div className="roster-starter-meta">
												{genre && (
													<Badge variant="interactive" className="roster-starter-genre rounded-md">
														{genre}
													</Badge>
												)}
												<h3 className="roster-starter-title">{getTemplateTitle(tmpl)}</h3>
												{subtitle && <div className="roster-starter-subtitle">{subtitle}</div>}
											</div>
										</div>

										{desc && <p className="roster-starter-desc">{desc}</p>}

										<footer className="roster-starter-actions">
											{tmpl.character && (
												<Button
													variant="outline"
													className={cn(
														'roster-starter-btn secondary h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide',
														FOCUS_RING,
													)}
													onClick={() => onPreviewTemplate?.(tmpl)}
												>
													<Eye className="size-3.5" aria-hidden="true" />
													<span>Preview</span>
												</Button>
											)}
											<Button
												variant="default"
												className={cn(
													'roster-starter-btn primary h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide shadow-xs',
													FOCUS_RING,
												)}
												onClick={() => useLibrary(tmpl, false, false)}
											>
												<Plus className="size-3.5" aria-hidden="true" />
												<span>Use</span>
											</Button>
										</footer>
									</article>
								);
							})}
						</div>
					</section>
				) : charactersFiltered.length === 0 ? (
					<Card className="roster-empty shadow-xs">
						<Search className="size-6 text-muted-foreground" aria-hidden="true" />
						<p>No matching sheets.</p>
						<Button
							variant="outline"
							size="sm"
							className={cn('roster-empty-reset h-auto rounded-full text-xs font-bold uppercase', FOCUS_RING)}
							onClick={resetRosterFilters}
						>
							Reset
						</Button>
					</Card>
				) : null}

				{/* CHARACTER LIST / GROUPED SECTIONS */}
				{charactersFiltered.length > 0 &&
					(() => {
						const renderRosterCard = (character: Character, keyPrefix = '') => {
							const game = getCuriosityGame(character);
							const thumbUrl = getCuriosityThumbnailUrl(character);
							const safeThumb = thumbUrl ? safeImageUrl(thumbUrl) : '';
							const alignment = getView(getCuriosityPortrait(character))?.alignment || 'center';
							const displayTitle = character.name || game || 'Unnamed';
							const description = getIdentityText(character, 'description');
							const charTags = Array.isArray(character.tags) ? character.tags : [];
							const isEditingTags = editingTagsCharId === character.id;
							const tagSuggestions = isEditingTags
								? allRosterTags
										.filter((rt) => !charTags.some((ct) => ct.toLowerCase() === rt.toLowerCase()))
										.slice(0, 5)
								: [];

							return (
								<li
									className="roster-item border-border bg-card text-card-foreground shadow-xs transition-all hover:border-primary/40 hover:shadow-md"
									key={`${keyPrefix}${character.id}`}
								>
									<div className="roster-item-media">
										<button
											type="button"
											className={cn('roster-item-portrait', `alignment-${alignment}`, FOCUS_RING)}
											aria-label={`Open ${displayTitle}`}
											onClick={(e) => {
												e.stopPropagation();
												onLoadCharacter?.(character.id);
											}}
										>
											{thumbUrl ? (
												<img src={safeThumb} alt="" width={160} height={160} loading="lazy" decoding="async" />
											) : (
												<span className="roster-item-portrait-placeholder">
													<Lightbulb className="size-8" aria-hidden="true" />
												</span>
											)}
										</button>
									</div>

									<div className="roster-item-header">
										<div className="roster-item-title-row">
											<h2 className="roster-item-name">
												<button
													type="button"
													className={cn('roster-item-name-btn', !character.name && 'is-unnamed', FOCUS_RING)}
													onClick={(e) => {
														e.stopPropagation();
														onLoadCharacter?.(character.id);
													}}
												>
													{displayTitle}
												</button>
											</h2>
											{character.isTemplate && (
												<Badge
													variant="default"
													className="roster-badge-template rounded-sm px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider"
												>
													<Bookmark className="size-3 fill-current" aria-hidden="true" /> Template
												</Badge>
											)}
											{openCharacterIDs.includes(character.id) && (
												<Badge
													variant="interactive"
													className="roster-badge-active rounded-sm px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider"
												>
													Active
												</Badge>
											)}
										</div>

										{game && character.name && game !== character.name && (
											<div className="roster-item-game">{game}</div>
										)}

										<div className="roster-date">
											<span className="roster-date-label">Updated </span>
											<span>{renderDate(character.dateModified)}</span>
										</div>
									</div>

									<div className="roster-item-body">
										{description && <div className="roster-description">{description}</div>}

										{(charTags.length > 0 || Boolean(onUpdateCharacterTags)) && (
											<div className="roster-tags">
												{charTags.map((tag, tIdx) => (
													<span className="roster-tag-chip-wrap" key={`${character.id}-tag-${tIdx}`}>
														<Button
															variant="outline"
															size="xs"
															className={cn(
																'roster-tag-chip h-auto rounded-full px-2 py-0.5 text-xs font-semibold',
																FOCUS_RING,
															)}
															onClick={(e) => {
																e.stopPropagation();
																setRosterSearch(tag);
															}}
															title={`Filter by tag ${tag}`}
														>
															<Tag className="size-3" aria-hidden="true" />
															<span>{tag}</span>
														</Button>
														{isEditingTags && onUpdateCharacterTags && (
															<button
																type="button"
																className={cn('roster-tag-remove-btn', FOCUS_RING)}
																aria-label={`Remove tag ${tag} from ${displayTitle}`}
																onClick={(e) => {
																	e.stopPropagation();
																	removeTagFromCharacter(character, tag);
																}}
															>
																<X className="size-3" aria-hidden="true" />
															</button>
														)}
													</span>
												))}
												{onUpdateCharacterTags && (
													<button
														type="button"
														className={cn('roster-tag-add-toggle', isEditingTags && 'is-open', FOCUS_RING)}
														aria-expanded={isEditingTags}
														aria-label={
															isEditingTags ? `Done editing tags for ${displayTitle}` : `Tag editor for ${displayTitle}`
														}
														onClick={(e) => {
															e.stopPropagation();
															toggleTagEditor(character.id);
														}}
													>
														<Plus className="size-3" aria-hidden="true" />
														<span>{isEditingTags ? 'Done' : 'Tag'}</span>
													</button>
												)}
											</div>
										)}

										{isEditingTags && onUpdateCharacterTags && (
											<form
												className="roster-tag-editor"
												onClick={(e) => e.stopPropagation()}
												onSubmit={(e) => {
													e.preventDefault();
													addTagsToCharacter(character, tagDraft);
												}}
											>
												<div className="roster-tag-editor-row">
													<input
														type="text"
														className={cn('roster-tag-input', FOCUS_RING)}
														value={tagDraft}
														onChange={(e) => setTagDraft(e.target.value)}
														onKeyDown={(e) => {
															if (e.key === 'Escape') {
																e.stopPropagation();
																setEditingTagsCharId(null);
																setTagDraft('');
															}
														}}
														placeholder="Add tag..."
														aria-label={`Add tag to ${displayTitle}`}
														autoFocus
													/>
													<Button type="submit" size="xs" className={cn('h-8 px-2.5 text-xs font-bold', FOCUS_RING)}>
														Add
													</Button>
												</div>
												{tagSuggestions.length > 0 && (
													<div className="roster-tag-suggestions">
														{tagSuggestions.map((sug) => (
															<button
																key={sug}
																type="button"
																className={cn('roster-tag-suggestion-btn', FOCUS_RING)}
																onClick={() => addTagsToCharacter(character, sug)}
															>
																<Plus className="size-3" aria-hidden="true" />
																<span>{sug}</span>
															</button>
														))}
													</div>
												)}
											</form>
										)}

										<div className="roster-item-button-container">
											<div className="roster-item-actions-primary">
												{character.isTemplate && (
													<Button
														variant="interactive"
														size="sm"
														className={cn(
															'roster-item-button roster-button-use-template h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide shadow-xs',
															FOCUS_RING,
														)}
														onClick={(e) => {
															e.stopPropagation();
															onCreateFromTemplate?.(character.id);
														}}
														title="Create a new character from this template"
													>
														<span>
															<Sparkles className="size-3.5" aria-hidden="true" /> Use
														</span>
													</Button>
												)}

												{!character.isTemplate && (
													<Button
														variant="interactive"
														size="sm"
														className={cn(
															'roster-item-button roster-button-play h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide shadow-xs',
															FOCUS_RING,
														)}
														onClick={(e) => {
															e.stopPropagation();
															onPlayCharacter?.(character.id);
														}}
													>
														<span>
															<Dices className="size-3.5" aria-hidden="true" /> Play
														</span>
													</Button>
												)}

												<Button
													variant="interactive"
													size="sm"
													className={cn(
														'roster-item-button roster-button-open h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide shadow-xs',
														FOCUS_RING,
													)}
													onClick={(e) => {
														e.stopPropagation();
														onLoadCharacter?.(character.id);
													}}
												>
													<span>
														<Eye className="size-3.5" aria-hidden="true" /> Open
													</span>
												</Button>
											</div>

											<div className="roster-item-actions-utility">
												<Button
													variant="outline"
													size="sm"
													className={cn(
														'roster-item-button is-utility roster-button-duplicate h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide',
														FOCUS_RING,
													)}
													onClick={(e) => {
														e.stopPropagation();
														onDuplicateCharacter?.(character.id);
													}}
												>
													<span>
														<Copy className="size-3.5" aria-hidden="true" /> Duplicate
													</span>
												</Button>

												<Button
													variant="outline"
													size="sm"
													className={cn(
														'roster-item-button is-utility roster-button-toggle-template h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide',
														FOCUS_RING,
													)}
													onClick={(e) => {
														e.stopPropagation();
														onToggleTemplate?.(character.id);
													}}
													title={character.isTemplate ? 'Convert to regular character' : 'Save as template'}
												>
													<span>
														<Bookmark
															className={cn('size-3.5', character.isTemplate && 'fill-current')}
															aria-hidden="true"
														/>{' '}
														{character.isTemplate ? 'Template' : 'Set Template'}
													</span>
												</Button>

												<Button
													variant="outline"
													size="sm"
													className={cn(
														'roster-item-button is-utility roster-button-export h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide',
														FOCUS_RING,
													)}
													onClick={(e) => {
														e.stopPropagation();
														onExportCharacter?.(character.id);
													}}
												>
													<span>
														<Download className="size-3.5" aria-hidden="true" /> Export
													</span>
												</Button>

												<Button
													variant="outline"
													size="sm"
													className={cn(
														'roster-item-button is-utility roster-button-delete h-auto min-h-9.5 text-xs font-bold uppercase tracking-wide text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive',
														FOCUS_RING,
													)}
													onClick={(e) => {
														e.stopPropagation();
														promptDeleteCharacter(character);
													}}
												>
													<span>
														<Trash2 className="size-3.5" aria-hidden="true" /> Delete
													</span>
												</Button>
											</div>
										</div>
									</div>
								</li>
							);
						};

						if (groupMode !== 'none') {
							return (
								<div className="roster-groups">
									{groupedCharacters.map((group) => {
										const isCollapsed = Boolean(collapsedGroups[group.key]);
										const playableIds = group.items.filter((c) => !c.isTemplate).map((c) => c.id);
										return (
											<section key={group.key} className="roster-group" aria-label={group.label}>
												<div className="roster-group-header">
													<button
														type="button"
														className={cn('roster-group-toggle', FOCUS_RING)}
														aria-expanded={!isCollapsed}
														onClick={() => toggleGroupCollapse(group.key)}
													>
														{isCollapsed ? (
															<ChevronRight className="size-4" aria-hidden="true" />
														) : (
															<ChevronDown className="size-4" aria-hidden="true" />
														)}
														<h2 className="roster-group-title">{group.label}</h2>
														<span className="roster-group-count">({group.items.length})</span>
													</button>
													{playableIds.length > 0 && onOpenGroup && (
														<Button
															variant="interactive"
															size="sm"
															className={cn(
																'roster-group-open-btn h-auto min-h-9 rounded-full px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide',
																FOCUS_RING,
															)}
															aria-label={`Open ${group.label} in session`}
															onClick={() => onOpenGroup(playableIds, group.label)}
														>
															<FolderOpen className="size-3.5" aria-hidden="true" />
															<span>Open Group</span>
														</Button>
													)}
												</div>
												{!isCollapsed && (
													<ul className="roster-list">
														{group.items.map((c) => renderRosterCard(c, `${group.key}-`))}
													</ul>
												)}
											</section>
										);
									})}
								</div>
							);
						}

						return <ul className="roster-list">{charactersFiltered.map((c) => renderRosterCard(c))}</ul>;
					})()}

				{/* CUSTOM SET PRESETS GALLERY */}
				{effectiveCustomPresets && effectiveCustomPresets.length > 0 && (
					<>
						<Separator decorative className="my-1 opacity-75" />
						<Card className="p-4 shadow-xs">
							<section className="roster-onboarding roster-presets" aria-label="Saved set presets">
								<div className="roster-onboarding-header">
									<div>
										<h2 className="roster-onboarding-title">Saved Set Presets</h2>
										<p className="roster-onboarding-sub">Custom trait sets ready for any sheet.</p>
									</div>
									<Button
										variant="outline"
										size="sm"
										className={cn(
											'roster-onboarding-browse h-auto rounded-full text-xs font-bold uppercase',
											FOCUS_RING,
										)}
										onClick={() => openSetBuilder(null)}
									>
										<LayoutGrid className="size-3.5" aria-hidden="true" />
										<span>Set Builder</span>
									</Button>
								</div>

								<div className="preset-gallery-grid">
									{effectiveCustomPresets.map((preset) => (
										<PresetGalleryCard
											key={`roster-preset-${preset.id}`}
											preset={preset}
											editable={Boolean(TraitSetMiniComp)}
											editLabel="Edit saved preset"
											deletable
											deleteLabel="Delete saved preset"
											onAdd={() => openSetBuilder(preset)}
											onEdit={() => openSetBuilder(preset)}
											onDelete={() => removeCustomPreset(preset.id)}
										/>
									))}
								</div>
							</section>
						</Card>
					</>
				)}

				{/* FILE INPUT */}
				<input
					className="roster-input"
					id="roster-import-file"
					name="importFile"
					type="file"
					ref={inputFileRef}
					onChange={importGetUploads}
					multiple
					accept=".json,.curio.json,.character.curio.json,.template.curio.json,.bundle.curio.json,application/json"
					aria-label="Import character files"
				/>
			</div>

			{/* IMPORT REPLACE CONFIRMATION MODAL */}
			{showImportConfirm && (
				<ModalDialog
					open={showImportConfirm}
					label="Replace existing character"
					dialogClass="modal-confirm"
					onClose={importCancel}
				>
					<button
						type="button"
						className={cn(
							'modal-close inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
							FOCUS_RING,
						)}
						aria-label="Close"
						onClick={(e) => {
							e.preventDefault();
							importCancel();
						}}
					>
						<X className="size-5" aria-hidden="true" />
					</button>
					<div className="modal-inner">
						<p>A character with this ID already exists. Do you want to replace it?</p>

						<div className="modal-import-details">
							<div>
								<p>
									<span className="modal-import-prefix">Replace this…</span>
									<br />
									{importBuffer?.oldCharacter?.name}
									<br />
									<span className="modal-import-date">{renderDate(importBuffer?.oldCharacter?.dateModified)}</span>
								</p>
							</div>
							<div>
								<p>
									<span className="modal-import-prefix">…with this?</span>
									<br />
									{importBuffer?.newCharacter?.name}
									<br />
									<span className="modal-import-date">
										{renderDate(importBuffer?.newCharacter?.dateModified)}{' '}
										<span className="modal-import-date-suffix">
											(
											{getRelativeDateLabel(
												importBuffer?.oldCharacter?.dateModified,
												importBuffer?.newCharacter?.dateModified,
											)}
											)
										</span>
									</span>
								</p>
							</div>
						</div>

						<Separator decorative className="my-3 opacity-70" />

						<div className="modal-button-container">
							<div className="modal-button-container-inner">
								<Button
									variant="default"
									className={cn('modal-button modal-button-primary modal-button-yes', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										importConfirm();
									}}
								>
									<span>
										<Check className="size-4" aria-hidden="true" /> Import
									</span>
								</Button>
								<Button
									variant="outline"
									className={cn('modal-button modal-button-no', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										importCancel();
									}}
								>
									<span>
										<X className="size-4" aria-hidden="true" /> Cancel
									</span>
								</Button>
							</div>
						</div>
					</div>
				</ModalDialog>
			)}

			{/* DELETE CHARACTER CONFIRMATION MODAL */}
			{showDeleteConfirm && characterToDelete && (
				<ModalDialog
					open={showDeleteConfirm}
					label="Delete character"
					dialogClass="modal-confirm"
					onClose={cancelDeleteCharacter}
				>
					<button
						type="button"
						className={cn(
							'modal-close inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
							FOCUS_RING,
						)}
						aria-label="Close"
						onClick={(e) => {
							e.preventDefault();
							cancelDeleteCharacter();
						}}
					>
						<X className="size-5" aria-hidden="true" />
					</button>
					<div className="modal-inner">
						<p>
							Are you sure you want to delete{' '}
							<strong>
								{characterToDelete.name && characterToDelete.name.length ? characterToDelete.name : 'this character'}
							</strong>
							?
						</p>
						<p className="modal-warning-text inline-flex items-center justify-center gap-1.5">
							<AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
							<span>This action cannot be undone.</span>
						</p>
						<Separator decorative className="my-3 opacity-70" />
						<div className="modal-button-container">
							<div className="modal-button-container-inner">
								<Button
									variant="destructive"
									className={cn('modal-button modal-button-primary modal-button-delete', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										confirmDeleteCharacter();
									}}
								>
									<span>
										<Trash2 className="size-4" aria-hidden="true" /> Delete
									</span>
								</Button>
								<Button
									variant="outline"
									className={cn('modal-button modal-button-no', FOCUS_RING)}
									onClick={(e) => {
										e.stopPropagation();
										cancelDeleteCharacter();
									}}
								>
									<span>
										<X className="size-4" aria-hidden="true" /> Cancel
									</span>
								</Button>
							</div>
						</div>
					</div>
				</ModalDialog>
			)}

			{/* LIBRARY MODAL */}
			{showLibrary && (
				<ModalDialog
					open={showLibrary}
					label="Template library"
					dialogClass="modal-library"
					onClose={() => setShowLibrary(false)}
				>
					<button
						type="button"
						className={cn(
							'modal-close inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
							FOCUS_RING,
						)}
						aria-label="Close"
						onClick={(e) => {
							e.preventDefault();
							setShowLibrary(false);
						}}
					>
						<X className="size-5" aria-hidden="true" />
					</button>
					<div className="modal-inner">
						<header className="library-header">
							<div className="library-title-row">
								<div className="library-title-left">
									<h2>
										<BookOpen className="size-5 text-primary" aria-hidden="true" />
										<span>Library</span>
									</h2>
									<Badge variant="muted" className="library-count" aria-label="Visible templates">
										{totalLibraryVisible}
										{totalLibraryVisible !== totalLibraryAvailable && ` / ${totalLibraryAvailable}`}
									</Badge>
								</div>
								<div className="library-title-actions">
									<Button
										variant={showUrlImport ? 'secondary' : 'outline'}
										size="sm"
										className={cn('btn-library subtle h-auto text-xs font-bold', FOCUS_RING)}
										aria-expanded={showUrlImport}
										onClick={() => {
											setShowUrlImport((prev) => !prev);
											setShowFeedsPanel(false);
											setUrlImportError('');
										}}
									>
										<Link2 className="size-3.5" aria-hidden="true" />
										<span>From URL</span>
									</Button>
									<Button
										variant={showFeedsPanel ? 'secondary' : 'outline'}
										size="sm"
										className={cn('btn-library subtle h-auto text-xs font-bold', FOCUS_RING)}
										aria-expanded={showFeedsPanel}
										onClick={() => {
											setShowFeedsPanel((prev) => !prev);
											setShowUrlImport(false);
											setFeedError('');
										}}
									>
										<Rss className="size-3.5" aria-hidden="true" />
										<span>Feeds</span>
										{communityFeeds.length > 0 && <span className="library-filter-count">{communityFeeds.length}</span>}
									</Button>
								</div>
							</div>

							{showUrlImport && (
								<div className="library-drawer-panel" role="region" aria-label="Import from URL">
									<form className="library-drawer-form" onSubmit={(e) => void handleUrlImportSubmit(e)}>
										<input
											type="url"
											value={urlImportDraft}
											onChange={(e) => {
												setUrlImportDraft(e.target.value);
												if (urlImportError) setUrlImportError('');
											}}
											placeholder="https://.../template.curio.json"
											aria-label="Template or curiosity URL"
											className={cn('library-drawer-input', FOCUS_RING)}
											disabled={urlImportBusy}
										/>
										<Button
											type="submit"
											variant="default"
											size="sm"
											className={cn('btn-library primary h-auto text-xs font-bold', FOCUS_RING)}
											disabled={urlImportBusy}
										>
											{urlImportBusy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
											<span>{urlImportBusy ? 'Loading' : 'Load'}</span>
										</Button>
									</form>
									{urlImportError && <div className="roster-import-error">{urlImportError}</div>}
								</div>
							)}

							{showFeedsPanel && (
								<div className="library-drawer-panel" role="region" aria-label="Community feeds">
									<form className="library-drawer-form" onSubmit={(e) => void handleAddFeedSubmit(e)}>
										<input
											type="url"
											value={feedUrlDraft}
											onChange={(e) => {
												setFeedUrlDraft(e.target.value);
												if (feedError) setFeedError('');
											}}
											placeholder="https://.../catalog.json"
											aria-label="Catalog feed URL"
											className={cn('library-drawer-input', FOCUS_RING)}
											disabled={feedBusy}
										/>
										<Button
											type="submit"
											variant="default"
											size="sm"
											className={cn('btn-library primary h-auto text-xs font-bold', FOCUS_RING)}
											disabled={feedBusy}
										>
											{feedBusy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
											<span>{feedBusy ? 'Adding' : 'Add'}</span>
										</Button>
									</form>
									{feedError && <div className="roster-import-error">{feedError}</div>}
									{communityFeeds.length === 0 ? (
										<p className="library-feed-empty">
											No feeds yet. Add a catalog.json URL to browse community templates.
										</p>
									) : (
										<ul className="library-feed-list">
											{communityFeeds.map((feed) => (
												<li className="library-feed-row" key={feed.id}>
													<div className="library-feed-meta">
														<div className="library-feed-title-line">
															<span>{feed.title}</span>
															<Badge variant="muted" className="badge-meta rounded-md">
																{feed.entries.length}
															</Badge>
															{feed.lastError && (
																<Badge variant="outline" className="badge-meta rounded-md text-destructive">
																	Offline cache
																</Badge>
															)}
														</div>
														<span className="library-feed-url" title={feed.url}>
															{feed.url}
														</span>
														{feed.lastError && <span className="library-feed-error">{feed.lastError}</span>}
													</div>
													<div className="library-feed-actions">
														<Button
															type="button"
															variant="ghost"
															size="sm"
															className={cn('btn-library subtle h-auto text-xs font-bold', FOCUS_RING)}
															aria-label={`Refresh ${feed.title}`}
															disabled={feedBusy}
															onClick={() => void handleRefreshFeed(feed.id)}
														>
															<RefreshCw className="size-3.5" aria-hidden="true" />
															<span>Refresh</span>
														</Button>
														<Button
															type="button"
															variant="ghost"
															size="sm"
															className={cn(
																'btn-library subtle danger h-auto text-xs font-bold text-destructive hover:text-destructive',
																FOCUS_RING,
															)}
															aria-label={`Remove ${feed.title}`}
															disabled={feedBusy}
															onClick={() => void handleRemoveFeed(feed.id)}
														>
															<Trash2 className="size-3.5" aria-hidden="true" />
															<span>Remove</span>
														</Button>
													</div>
												</li>
											))}
										</ul>
									)}
								</div>
							)}

							<div role="search" className="library-controls">
								<div className="library-search-input">
									<Search className="library-search-icon size-4" aria-hidden="true" />
									<input
										type="text"
										id="library-search"
										name="librarySearch"
										value={librarySearch}
										onChange={(e) => setLibrarySearch(e.target.value)}
										placeholder="Search name, genre, or trait sets..."
										aria-label="Search templates"
										autoCorrect="off"
										autoCapitalize="none"
										spellCheck={false}
										className={cn('transition-colors', FOCUS_RING)}
									/>
									{librarySearch && (
										<Button
											variant="ghost"
											size="icon-xs"
											className={cn('library-search-clear', FOCUS_RING)}
											aria-label="Clear search"
											onClick={() => setLibrarySearch('')}
										>
											<X className="size-3.5" aria-hidden="true" />
										</Button>
									)}
								</div>

								<div className="library-filter-pills" role="group" aria-label="Filter templates">
									<Button
										variant={effectiveLibraryCategory === 'all' ? 'default' : 'outline'}
										size="sm"
										className={cn(
											'library-filter-pill h-auto rounded-full px-3 py-1 text-xs font-bold',
											effectiveLibraryCategory === 'all' &&
												'active text-primary-foreground [&_.library-filter-count]:text-primary-foreground [&_.library-filter-count]:opacity-100',
											FOCUS_RING,
										)}
										aria-pressed={effectiveLibraryCategory === 'all'}
										onClick={() => setLibraryCategory('all')}
									>
										All <span className="library-filter-count">{libraryCategoryCounts.all}</span>
									</Button>
									<Button
										variant={effectiveLibraryCategory === 'official' ? 'default' : 'outline'}
										size="sm"
										className={cn(
											'library-filter-pill h-auto rounded-full px-3 py-1 text-xs font-bold',
											effectiveLibraryCategory === 'official' &&
												'active text-primary-foreground [&_.library-filter-count]:text-primary-foreground [&_.library-filter-count]:opacity-100',
											FOCUS_RING,
										)}
										aria-pressed={effectiveLibraryCategory === 'official'}
										onClick={() => setLibraryCategory('official')}
									>
										Official <span className="library-filter-count">{libraryCategoryCounts.official}</span>
									</Button>
									<Button
										variant={effectiveLibraryCategory === 'reference' ? 'default' : 'outline'}
										size="sm"
										className={cn(
											'library-filter-pill h-auto rounded-full px-3 py-1 text-xs font-bold',
											effectiveLibraryCategory === 'reference' &&
												'active text-primary-foreground [&_.library-filter-count]:text-primary-foreground [&_.library-filter-count]:opacity-100',
											FOCUS_RING,
										)}
										aria-pressed={effectiveLibraryCategory === 'reference'}
										onClick={() => setLibraryCategory('reference')}
									>
										Reference <span className="library-filter-count">{libraryCategoryCounts.reference}</span>
									</Button>
									{libraryCategoryCounts.saved > 0 && (
										<Button
											variant={effectiveLibraryCategory === 'saved' ? 'default' : 'outline'}
											size="sm"
											className={cn(
												'library-filter-pill h-auto rounded-full px-3 py-1 text-xs font-bold',
												effectiveLibraryCategory === 'saved' &&
													'active text-primary-foreground [&_.library-filter-count]:text-primary-foreground [&_.library-filter-count]:opacity-100',
												FOCUS_RING,
											)}
											aria-pressed={effectiveLibraryCategory === 'saved'}
											onClick={() => setLibraryCategory('saved')}
										>
											Saved <span className="library-filter-count">{libraryCategoryCounts.saved}</span>
										</Button>
									)}
									{libraryCategoryCounts.community > 0 && (
										<Button
											variant={effectiveLibraryCategory === 'community' ? 'default' : 'outline'}
											size="sm"
											className={cn(
												'library-filter-pill h-auto rounded-full px-3 py-1 text-xs font-bold',
												effectiveLibraryCategory === 'community' &&
													'active text-primary-foreground [&_.library-filter-count]:text-primary-foreground [&_.library-filter-count]:opacity-100',
												FOCUS_RING,
											)}
											aria-pressed={effectiveLibraryCategory === 'community'}
											onClick={() => setLibraryCategory('community')}
										>
											Community <span className="library-filter-count">{libraryCategoryCounts.community}</span>
										</Button>
									)}
								</div>
							</div>
						</header>

						<div className="library-body">
							{libraryLoading && (
								<div className="library-loading">
									<Loader2 className="size-5 animate-spin" aria-hidden="true" />
									<span>Loading Library…</span>
								</div>
							)}
							{libraryError && <div className="roster-import-error">{libraryError}</div>}
							{!libraryLoading && !libraryError && totalLibraryVisible === 0 && (
								<div className="library-empty">
									<Search className="size-6 text-muted-foreground" aria-hidden="true" />
									<p>No matching templates.</p>
									<Button
										variant="outline"
										size="sm"
										className={cn('btn-library secondary h-auto', FOCUS_RING)}
										onClick={resetLibraryFilters}
									>
										Reset
									</Button>
								</div>
							)}
							{totalLibraryVisible > 0 && (
								<div className="library-grid">
									{libraryTemplatesFiltered.map((tmpl) => {
										const genre = getTemplateGenre(tmpl);
										const metaBadges = cardMetaBadges(tmpl);
										const listingUrl = safeLinkUrl(getTemplateListing(tmpl)?.url);
										const title = getTemplateTitle(tmpl);
										const subtitle = getTemplateSubtitle(tmpl);
										const heroImage = cardHeroImage(tmpl);
										const safeHero = heroImage ? safeImageUrl(heroImage) : '';
										const hasRatings = cardHasRatings(tmpl);
										const ringChar = heroImage ? cardRingCharacter(tmpl) : null;
										const traitTags = cardTraitTags(tmpl);
										const desc = cardDescription(tmpl);
										const isLandscape =
											(getView(tmpl.character)?.pageOrientation || getView(tmpl.character)?.orientation) ===
											'landscape';

										return (
											<article
												className="library-card border-border bg-card text-card-foreground shadow-xs transition-all hover:border-primary/40 hover:shadow-md"
												key={tmpl.id}
											>
												<header className="library-card-header">
													{(genre || tmpl.userSaved || metaBadges.length > 0) && (
														<div className="library-card-badges">
															{(genre || tmpl.userSaved) && (
																<Badge variant="interactive" className="badge-genre rounded-md">
																	{genre || 'Saved'}
																</Badge>
															)}
															{metaBadges.map((badge) => (
																<Badge variant="muted" className="badge-meta rounded-md" key={badge}>
																	{badge}
																</Badge>
															))}
														</div>
													)}
													<h3 className="library-card-title">
														{listingUrl ? (
															<a href={listingUrl} target="_blank" rel="noopener noreferrer" className={FOCUS_RING}>
																{title}
															</a>
														) : (
															title
														)}
													</h3>
													{subtitle && <div className="library-card-subtitle">{subtitle}</div>}
												</header>

												{heroImage && ringChar ? (
													<div className={cn('library-card-hero', !hasRatings && 'is-portrait-only')}>
														<div className="portrait portrait-shape-circle">
															<div className="portrait-inner">
																<div
																	className="portrait-circle portrait-alignment-top-center"
																	style={{ backgroundImage: `url(${safeHero})` }}
																/>
																<TraitSetFrame mode="portrait" traitSet={ringChar.traitSets[0]} />
															</div>
															{hasRatings && (
																<PortraitRing character={ringChar} editing={EMPTY_EDITING} ringTraitID={0} />
															)}
														</div>
													</div>
												) : (
													<div className="library-card-schematic" aria-hidden="true">
														<div className={cn('schematic-page', isLandscape && 'is-landscape')}>
															{cardSchematicBlocks(tmpl).map((kind, idx) => (
																<span key={idx} className={cn('schematic-block', `schematic-${kind}`)} />
															))}
														</div>
														<span className="schematic-caption">
															{traitTags.visible.length + traitTags.overflow} trait sets
														</span>
													</div>
												)}

												{desc && <p className="library-card-desc">{desc}</p>}

												<footer className="library-card-footer">
													{traitTags.visible.length > 0 && (
														<div className="library-card-traits">
															{traitTags.visible.map((name) => (
																<Badge variant="outline" className="trait-tag rounded-md" key={name}>
																	{name}
																</Badge>
															))}
															{traitTags.overflow > 0 && (
																<Badge variant="muted" className="trait-tag trait-tag-more rounded-md">
																	+{traitTags.overflow}
																</Badge>
															)}
														</div>
													)}
													<div className="library-card-actions">
														<div className="library-actions-primary">
															{tmpl.character && (
																<Button
																	variant="secondary"
																	size="sm"
																	className={cn(
																		'btn-library secondary h-auto min-h-9 flex-1 text-xs font-bold',
																		FOCUS_RING,
																	)}
																	onClick={() => onPreviewTemplate?.(tmpl)}
																	title="Preview sheet"
																>
																	<Eye className="size-3.5" aria-hidden="true" />
																	<span>Preview</span>
																</Button>
															)}
															<Button
																variant="default"
																size="sm"
																className={cn(
																	'btn-library primary h-auto min-h-9 flex-1 text-xs font-bold',
																	FOCUS_RING,
																)}
																onClick={() => useLibrary(tmpl, false, false)}
																title="Create character"
															>
																<Plus className="size-3.5" aria-hidden="true" />
																<span>Character</span>
															</Button>
														</div>
														<div className="library-actions-utility">
															<Button
																variant="ghost"
																size="sm"
																className={cn('btn-library subtle h-auto min-h-9 flex-1 text-xs font-bold', FOCUS_RING)}
																onClick={() => useLibrary(tmpl, true, false)}
																title="Save template"
															>
																<Bookmark className="size-3.5" aria-hidden="true" />
																<span>Template</span>
															</Button>
															<Button
																variant="ghost"
																size="sm"
																className={cn(
																	'btn-library subtle print h-auto min-h-9 flex-1 text-xs font-bold',
																	FOCUS_RING,
																)}
																onClick={() => useLibrary(tmpl, false, true)}
																title="Print sheet"
															>
																<Printer className="size-3.5" aria-hidden="true" />
																<span>Print</span>
															</Button>
															{!tmpl.userSaved && (
																<Button
																	variant="ghost"
																	size="sm"
																	className={cn(
																		'btn-library subtle h-auto min-h-9 flex-1 text-xs font-bold',
																		FOCUS_RING,
																	)}
																	onClick={() => void handleCopyLaunchLink(tmpl.id)}
																	title="Copy launch link"
																>
																	<Link2 className="size-3.5" aria-hidden="true" />
																	<span>Link</span>
																</Button>
															)}
															{isSavedSheetTemplate(tmpl) && (
																<Button
																	variant="ghost"
																	size="sm"
																	className={cn(
																		'btn-library subtle danger h-auto min-h-9 flex-1 text-xs font-bold text-destructive hover:text-destructive',
																		FOCUS_RING,
																	)}
																	onClick={() => onDeleteSheetTemplate?.(tmpl.id)}
																	title="Remove template"
																>
																	<Trash2 className="size-3.5" aria-hidden="true" />
																	<span>Remove</span>
																</Button>
															)}
														</div>
													</div>
												</footer>
											</article>
										);
									})}
									{communityEntriesFiltered.map((entry) => {
										const safeHero = entry.heroImage ? safeImageUrl(entry.heroImage) : '';
										const safeSource = entry.sourceUrl ? safeLinkUrl(entry.sourceUrl) : '';
										const chips = entry.traitSetNames?.length ? entry.traitSetNames : entry.tags || [];
										const previewBusy = loadingCommunityKey === `${entry.feedId}:${entry.id}:preview`;
										const charBusy = loadingCommunityKey === `${entry.feedId}:${entry.id}:character`;
										const saveBusy = loadingCommunityKey === `${entry.feedId}:${entry.id}:save`;
										const anyBusy = Boolean(loadingCommunityKey);

										return (
											<article
												className="library-card border-border bg-card text-card-foreground shadow-xs transition-all hover:border-primary/40 hover:shadow-md"
												key={`${entry.feedId}:${entry.id}`}
											>
												<header className="library-card-header">
													<div className="library-card-badges">
														<Badge variant="interactive" className="badge-genre rounded-md">
															{entry.feedTitle}
														</Badge>
														{entry.genre && (
															<Badge variant="muted" className="badge-meta rounded-md">
																{entry.genre}
															</Badge>
														)}
													</div>
													<h3 className="library-card-title">
														{safeSource ? (
															<a href={safeSource} target="_blank" rel="noopener noreferrer" className={FOCUS_RING}>
																{entry.title}
															</a>
														) : (
															entry.title
														)}
													</h3>
													{entry.subtitle && <div className="library-card-subtitle">{entry.subtitle}</div>}
													{entry.author && <div className="library-card-author">By {entry.author}</div>}
												</header>

												{safeHero ? (
													<div className="library-card-hero is-portrait-only">
														<div className="portrait portrait-shape-circle">
															<div className="portrait-inner">
																<div
																	className="portrait-circle portrait-alignment-top-center"
																	style={{ backgroundImage: `url(${safeHero})` }}
																/>
															</div>
														</div>
													</div>
												) : (
													<div className="library-card-schematic" aria-hidden="true">
														<div className="schematic-page">
															<span className="schematic-block schematic-name" />
															<span className="schematic-block schematic-list" />
															<span className="schematic-block schematic-list" />
														</div>
														<span className="schematic-caption">
															{chips.length ? `${chips.length} trait sets` : 'Community template'}
														</span>
													</div>
												)}

												{entry.description && <p className="library-card-desc">{entry.description}</p>}

												<footer className="library-card-footer">
													{chips.length > 0 && (
														<div className="library-card-traits">
															{chips.slice(0, 6).map((label) => (
																<Badge variant="outline" className="trait-tag rounded-md" key={label}>
																	{label}
																</Badge>
															))}
															{chips.length > 6 && (
																<Badge variant="muted" className="trait-tag trait-tag-more rounded-md">
																	+{chips.length - 6}
																</Badge>
															)}
														</div>
													)}
													<div className="library-card-actions">
														<div className="library-actions-primary">
															<Button
																variant="secondary"
																size="sm"
																className={cn(
																	'btn-library secondary h-auto min-h-9 flex-1 text-xs font-bold',
																	FOCUS_RING,
																)}
																disabled={anyBusy}
																onClick={() => void handleCommunityEntryAction(entry, 'preview')}
															>
																{previewBusy ? (
																	<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
																) : (
																	<Eye className="size-3.5" aria-hidden="true" />
																)}
																<span>Preview</span>
															</Button>
															<Button
																variant="default"
																size="sm"
																className={cn(
																	'btn-library primary h-auto min-h-9 flex-1 text-xs font-bold',
																	FOCUS_RING,
																)}
																disabled={anyBusy}
																onClick={() => void handleCommunityEntryAction(entry, 'character')}
															>
																{charBusy ? (
																	<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
																) : (
																	<Plus className="size-3.5" aria-hidden="true" />
																)}
																<span>Character</span>
															</Button>
														</div>
														<div className="library-actions-utility">
															<Button
																variant="ghost"
																size="sm"
																className={cn('btn-library subtle h-auto min-h-9 flex-1 text-xs font-bold', FOCUS_RING)}
																disabled={anyBusy}
																onClick={() => void handleCommunityEntryAction(entry, 'save')}
															>
																{saveBusy ? (
																	<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
																) : (
																	<Bookmark className="size-3.5" aria-hidden="true" />
																)}
																<span>Save</span>
															</Button>
															<Button
																variant="ghost"
																size="sm"
																className={cn('btn-library subtle h-auto min-h-9 flex-1 text-xs font-bold', FOCUS_RING)}
																onClick={() => void handleCopyLaunchLink(entry.id, entry.url)}
																title="Copy launch link"
															>
																<Link2 className="size-3.5" aria-hidden="true" />
																<span>Link</span>
															</Button>
														</div>
													</div>
												</footer>
											</article>
										);
									})}
								</div>
							)}
						</div>
					</div>
				</ModalDialog>
			)}

			{showTraitSetMini && TraitSetMiniComp && (
				<TraitSetMiniComp
					editingPreset={editingCustomPreset}
					onClose={() => {
						setShowTraitSetMini(false);
						setEditingCustomPreset(null);
					}}
					onSaved={() => {
						setInternalCustomPresets(characterCurioFunctions.getCustomSetPresets());
					}}
					onApplyToSet={handleApplyMiniSet}
				/>
			)}
		</section>
	);
}

export default Roster;
