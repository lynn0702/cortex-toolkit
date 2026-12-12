import { Check, ChevronRight, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { inferFontFamilyFromUrl, parseExternalFontUrl } from '@engine/font-url.ts';
import { SELF_HOSTED_FONTS, isSelfHostedFont } from '@engine/self-hosted-fonts.ts';
import { cn } from '@/lib/utils';

interface FontOption {
	family: string;
	tag: string;
	isCustomOption: boolean;
	externalUrl?: string;
}

const BUNDLED_SHEET_FONTS = SELF_HOSTED_FONTS;

const CURATED_GOOGLE_FONTS: ReadonlyArray<{ family: string; category: 'Sans' | 'Serif' | 'Slab' | 'Display' }> = [
	{ family: 'Cinzel', category: 'Display' },
	{ family: 'Cormorant Garamond', category: 'Serif' },
	{ family: 'Crimson Pro', category: 'Serif' },
	{ family: 'EB Garamond', category: 'Serif' },
	{ family: 'Exo 2', category: 'Sans' },
	{ family: 'Fira Sans', category: 'Sans' },
	{ family: 'Fraunces', category: 'Serif' },
	{ family: 'IM Fell English', category: 'Serif' },
	{ family: 'Inter', category: 'Sans' },
	{ family: 'Lato', category: 'Sans' },
	{ family: 'Libre Baskerville', category: 'Serif' },
	{ family: 'Lora', category: 'Serif' },
	{ family: 'Marcellus', category: 'Serif' },
	{ family: 'Merriweather', category: 'Serif' },
	{ family: 'Montserrat', category: 'Sans' },
	{ family: 'Oswald', category: 'Display' },
	{ family: 'Playfair Display', category: 'Serif' },
	{ family: 'Plus Jakarta Sans', category: 'Sans' },
	{ family: 'Rajdhani', category: 'Sans' },
	{ family: 'Raleway', category: 'Sans' },
	{ family: 'Roboto', category: 'Sans' },
	{ family: 'Roboto Condensed', category: 'Sans' },
	{ family: 'Roboto Slab', category: 'Slab' },
	{ family: 'Source Sans 3', category: 'Sans' },
	{ family: 'Source Serif 4', category: 'Serif' },
	{ family: 'Space Grotesk', category: 'Sans' },
	{ family: 'Spectral', category: 'Serif' },
	{ family: 'Teko', category: 'Display' },
	{ family: 'Work Sans', category: 'Sans' },
];

function ensureCatalogFontsLoaded() {
	if (typeof document === 'undefined') return;
	const id = 'gfont-curio-catalog';
	if (document.getElementById(id)) return;
	const remoteCatalog = CURATED_GOOGLE_FONTS.filter((f) => !isSelfHostedFont(f.family));
	if (remoteCatalog.length === 0) return;
	const params = remoteCatalog.map((f) => `family=${encodeURIComponent(f.family)}:wght@400;700`).join('&');
	const link = document.createElement('link');
	link.id = id;
	link.rel = 'stylesheet';
	link.href = `https://fonts.googleapis.com/css2?${params}&display=swap`;
	document.head.appendChild(link);
}

function isUrlLike(text: string): boolean {
	return /^(?:https?|data|javascript|blob|file):/i.test(text.trim());
}

function optionFontStack(opt: FontOption): string {
	if (opt.isCustomOption) {
		return `'Open Sans', sans-serif`;
	}
	return `'${opt.family.replace(/'/g, '')}', 'Open Sans', sans-serif`;
}

export interface FontPickerProps {
	value: string;
	defaultFont: string;
	inputId: string;
	name: string;
	label: string;
	customFonts?: string[];
	describedBy?: string;
	onChange?: (family: string) => void;
	onReset?: () => void;
	onAddExternalFont?: (payload: { name: string; url: string }) => void;
	onPrefillExternalUrl?: (url: string) => void;
	className?: string;
}

export function FontPicker({
	value,
	defaultFont,
	inputId,
	name,
	label,
	customFonts = [],
	describedBy = '',
	onChange,
	onReset,
	onAddExternalFont,
	onPrefillExternalUrl,
	className,
}: FontPickerProps) {
	const rootRef = useRef<HTMLDivElement | null>(null);
	const inputRef = useRef<HTMLInputElement | null>(null);
	const listboxRef = useRef<HTMLUListElement | null>(null);

	const effectiveModelValue = (value || defaultFont).trim() || defaultFont;
	const [isOpen, setIsOpen] = useState(false);
	const [isEditing, setIsEditing] = useState(false);
	const [draftQuery, setDraftQuery] = useState(() => value || defaultFont);
	const [hasTypedFilter, setHasTypedFilter] = useState(false);
	const [activeIndex, setActiveIndex] = useState(-1);

	const listboxId = `${inputId}-listbox`;
	const isDefaultSelected = effectiveModelValue.toLowerCase() === defaultFont.trim().toLowerCase();

	const allOptions = useMemo<FontOption[]>(() => {
		const seen = new Set<string>();
		const options: FontOption[] = [];

		const addOption = (family: string, tag: string) => {
			const trimmed = (family || '').trim();
			if (!trimmed) return;
			const key = trimmed.toLowerCase();
			if (seen.has(key)) return;
			seen.add(key);
			options.push({ family: trimmed, tag, isCustomOption: false });
		};

		for (const cf of customFonts) {
			addOption(cf, 'URL');
		}

		for (const bf of BUNDLED_SHEET_FONTS) {
			const tag = bf.toLowerCase() === defaultFont.trim().toLowerCase() ? 'Default' : 'Bundled';
			addOption(bf, tag);
		}

		const curatedKeys = new Set(CURATED_GOOGLE_FONTS.map((f) => f.family.toLowerCase()));
		if (
			effectiveModelValue &&
			!seen.has(effectiveModelValue.toLowerCase()) &&
			!curatedKeys.has(effectiveModelValue.toLowerCase())
		) {
			addOption(effectiveModelValue, 'Google');
		}

		for (const gf of CURATED_GOOGLE_FONTS) {
			addOption(gf.family, gf.category);
		}

		return options;
	}, [customFonts, defaultFont, effectiveModelValue]);

	const filteredOptions = useMemo<FontOption[]>(() => {
		if (!hasTypedFilter) {
			return allOptions;
		}
		const raw = draftQuery.trim();
		const q = raw.toLowerCase();
		if (!q) {
			return allOptions;
		}

		const parsedUrl = parseExternalFontUrl(raw);
		if (parsedUrl) {
			const inferred = inferFontFamilyFromUrl(parsedUrl.url);
			if (inferred) {
				return [
					{
						family: inferred,
						tag: `${parsedUrl.host} · ${parsedUrl.shortFormat}`,
						isCustomOption: true,
						externalUrl: parsedUrl.url,
					},
				];
			}
			return [
				{
					family: parsedUrl.host,
					tag: 'Set family below',
					isCustomOption: true,
					externalUrl: parsedUrl.url,
				},
			];
		}

		if (isUrlLike(raw)) {
			return [];
		}

		const matches = allOptions.filter(
			(opt) => opt.family.toLowerCase().includes(q) || opt.tag.toLowerCase().includes(q),
		);
		const exactMatch = allOptions.some((opt) => opt.family.toLowerCase() === q);
		if (!exactMatch) {
			matches.push({
				family: raw,
				tag: 'Google Font',
				isCustomOption: true,
			});
		}
		return matches;
	}, [allOptions, draftQuery, hasTypedFilter]);

	const activeOptionId =
		isOpen && activeIndex >= 0 && activeIndex < filteredOptions.length ? `${inputId}-opt-${activeIndex}` : '';

	const displayValue = isEditing ? draftQuery : effectiveModelValue;

	const activePreviewFamily = (() => {
		if (isOpen && activeIndex >= 0 && activeIndex < filteredOptions.length) {
			const opt = filteredOptions[activeIndex];
			if (opt && !opt.isCustomOption) {
				return opt.family;
			}
		}
		if (isEditing) {
			const q = draftQuery.trim().toLowerCase();
			if (q) {
				const match = allOptions.find((opt) => opt.family.toLowerCase() === q);
				if (match) return match.family;
			}
			return effectiveModelValue;
		}
		return effectiveModelValue;
	})();

	const activePreviewFontStack = `'${activePreviewFamily.replace(/'/g, '')}', 'Open Sans', sans-serif`;

	function isSelected(family: string): boolean {
		return effectiveModelValue.toLowerCase() === family.trim().toLowerCase();
	}

	useEffect(() => {
		if (!isOpen || activeIndex < 0) return;
		const el = listboxRef.current?.children.item(activeIndex) as HTMLElement | null;
		el?.scrollIntoView?.({ block: 'nearest' });
	}, [isOpen, activeIndex]);

	function openDropdown() {
		const wasOpen = isOpen;
		setIsOpen(true);
		ensureCatalogFontsLoaded();
		if (!wasOpen) {
			const selectedIdx = filteredOptions.findIndex((opt) => !opt.isCustomOption && isSelected(opt.family));
			setActiveIndex(selectedIdx >= 0 ? selectedIdx : filteredOptions.length > 0 ? 0 : -1);
		} else if (activeIndex >= filteredOptions.length) {
			setActiveIndex(filteredOptions.length > 0 ? 0 : -1);
		}
	}

	function closeDropdown() {
		setIsOpen(false);
		setActiveIndex(-1);
		setHasTypedFilter(false);
	}

	function resetToDefault() {
		setIsEditing(false);
		setDraftQuery(defaultFont);
		closeDropdown();
		onReset?.();
	}

	function selectFamily(family: string) {
		const trimmed = (family || '').trim();
		if (!trimmed) {
			resetToDefault();
			return;
		}
		setDraftQuery(trimmed);
		setIsEditing(false);
		closeDropdown();

		const isUploadedCustom = customFonts.some((cf) => cf.trim().toLowerCase() === trimmed.toLowerCase());
		if (!isUploadedCustom && typeof characterCurioFunctions !== 'undefined' && characterCurioFunctions.loadGoogleFont) {
			characterCurioFunctions.loadGoogleFont(trimmed);
		}
		onChange?.(trimmed);
	}

	function selectOption(opt: FontOption) {
		if (opt.externalUrl) {
			const inferred = inferFontFamilyFromUrl(opt.externalUrl);
			if (inferred) {
				setDraftQuery(inferred);
				setIsEditing(false);
				closeDropdown();
				onAddExternalFont?.({ name: inferred, url: opt.externalUrl });
				onChange?.(inferred);
			} else {
				setDraftQuery(effectiveModelValue);
				setIsEditing(false);
				closeDropdown();
				onPrefillExternalUrl?.(opt.externalUrl);
			}
			return;
		}
		selectFamily(opt.family);
	}

	function commitDraftText(raw: string) {
		const trimmed = (raw || '').trim();
		if (!trimmed) {
			resetToDefault();
			return;
		}
		const parsedUrl = parseExternalFontUrl(trimmed);
		if (parsedUrl) {
			selectOption({
				family: trimmed,
				tag: parsedUrl.host,
				isCustomOption: true,
				externalUrl: parsedUrl.url,
			});
			return;
		}
		if (isUrlLike(trimmed)) {
			setDraftQuery(effectiveModelValue);
			setIsEditing(false);
			closeDropdown();
			return;
		}
		selectFamily(trimmed);
	}

	function clearDraft() {
		setIsEditing(true);
		setDraftQuery('');
		setHasTypedFilter(true);
		if (!isOpen) {
			setIsOpen(true);
			ensureCatalogFontsLoaded();
		}
		setActiveIndex(allOptions.length > 0 ? 0 : -1);
		inputRef.current?.focus();
	}

	function handleInputFocus() {
		if (!isEditing) {
			setIsEditing(true);
			setDraftQuery(effectiveModelValue);
			setHasTypedFilter(false);
		}
		openDropdown();
	}

	function toggleDropdown() {
		if (isOpen) {
			setIsEditing(false);
			setDraftQuery(effectiveModelValue);
			closeDropdown();
			return;
		}
		inputRef.current?.focus();
		if (!isOpen) {
			handleInputFocus();
		}
	}

	function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
		const nextVal = e.target.value;
		setIsEditing(true);
		setDraftQuery(nextVal);
		setHasTypedFilter(true);
		if (!isOpen) {
			setIsOpen(true);
			ensureCatalogFontsLoaded();
		}
		setActiveIndex(nextVal.trim() ? 0 : allOptions.length > 0 ? 0 : -1);
	}

	function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
		if (e.nativeEvent.isComposing) return;

		if (e.key === 'ArrowDown') {
			e.preventDefault();
			if (!isOpen) {
				openDropdown();
				return;
			}
			const len = filteredOptions.length;
			if (len > 0) {
				setActiveIndex((prev) => (prev < 0 ? 0 : (prev + 1) % len));
			}
			return;
		}

		if (e.key === 'ArrowUp') {
			e.preventDefault();
			if (!isOpen) {
				openDropdown();
				return;
			}
			const len = filteredOptions.length;
			if (len > 0) {
				setActiveIndex((prev) => (prev < 0 ? len - 1 : (prev - 1 + len) % len));
			}
			return;
		}

		if (e.key === 'Enter') {
			e.preventDefault();
			if (isOpen && activeIndex >= 0 && activeIndex < filteredOptions.length) {
				selectOption(filteredOptions[activeIndex]);
				return;
			}
			commitDraftText(draftQuery);
			return;
		}

		if (e.key === 'Escape') {
			if (isOpen || isEditing) {
				e.preventDefault();
				e.stopPropagation();
				setIsEditing(false);
				setDraftQuery(effectiveModelValue);
				closeDropdown();
			}
		}
	}

	function handleBlur(e: FocusEvent<HTMLDivElement>) {
		const next = e.relatedTarget as Node | null;
		if (next && rootRef.current?.contains(next)) return;

		if (isEditing) {
			const trimmed = draftQuery.trim();
			if (!trimmed) {
				resetToDefault();
			} else if (trimmed !== effectiveModelValue) {
				commitDraftText(trimmed);
			} else {
				setIsEditing(false);
				closeDropdown();
			}
		} else {
			closeDropdown();
		}
	}

	return (
		<div ref={rootRef} className={cn('font-picker font-ui', className)} onBlur={handleBlur}>
			<div className={cn('font-picker-control', isOpen && 'is-open')}>
				<span className="font-picker-ag" aria-hidden="true" style={{ fontFamily: activePreviewFontStack }}>
					Ag
				</span>
				<input
					ref={inputRef}
					type="text"
					className="font-picker-input"
					id={inputId}
					name={name}
					role="combobox"
					aria-autocomplete="list"
					aria-expanded={isOpen ? 'true' : 'false'}
					aria-controls={listboxId}
					aria-activedescendant={activeOptionId || undefined}
					aria-describedby={describedBy || undefined}
					autoComplete="off"
					autoCorrect="off"
					autoCapitalize="none"
					spellCheck={false}
					enterKeyHint="done"
					placeholder={defaultFont}
					style={{ fontFamily: activePreviewFontStack }}
					value={displayValue}
					onFocus={handleInputFocus}
					onChange={handleInputChange}
					onKeyDown={handleKeyDown}
				/>
				{isEditing && draftQuery.length > 0 ? (
					<button
						type="button"
						className="font-picker-icon-btn font-picker-clear-btn"
						aria-label={`Clear ${label}`}
						onMouseDown={(e) => e.preventDefault()}
						onClick={(e) => {
							e.stopPropagation();
							clearDraft();
						}}
					>
						<X className="size-[1em]" aria-hidden="true" />
					</button>
				) : !isDefaultSelected ? (
					<button
						type="button"
						className="font-picker-icon-btn font-picker-reset-btn"
						title={`Reset to ${defaultFont}`}
						aria-label={`Reset ${label} to ${defaultFont}`}
						onMouseDown={(e) => e.preventDefault()}
						onClick={(e) => {
							e.stopPropagation();
							resetToDefault();
						}}
					>
						<Undo2 className="size-[1em]" aria-hidden="true" />
					</button>
				) : null}
				<button
					type="button"
					tabIndex={-1}
					className="font-picker-icon-btn font-picker-toggle-btn"
					aria-label={`${label} list`}
					aria-expanded={isOpen ? 'true' : 'false'}
					aria-controls={listboxId}
					onMouseDown={(e) => e.preventDefault()}
					onClick={(e) => {
						e.stopPropagation();
						toggleDropdown();
					}}
				>
					<ChevronRight className={cn('size-[1em] font-picker-chevron', isOpen && 'open')} aria-hidden="true" />
				</button>
			</div>
			<ul
				ref={listboxRef}
				id={listboxId}
				className="font-picker-listbox"
				role="listbox"
				aria-label={`${label} options`}
				hidden={!isOpen}
			>
				{filteredOptions.map((opt, idx) => {
					const selected = isSelected(opt.family) && !opt.isCustomOption;
					const active = idx === activeIndex;
					return (
						<li
							key={`${opt.family}${opt.isCustomOption ? '-custom' : ''}`}
							id={`${inputId}-opt-${idx}`}
							role="option"
							className={cn('font-picker-option', selected && 'is-selected', active && 'is-active')}
							aria-selected={selected ? 'true' : 'false'}
							onMouseEnter={() => setActiveIndex(idx)}
							onMouseDown={(e) => {
								e.preventDefault();
								selectOption(opt);
							}}
						>
							<span className="font-picker-opt-ag" aria-hidden="true" style={{ fontFamily: optionFontStack(opt) }}>
								Ag
							</span>
							<span className="font-picker-opt-name" style={{ fontFamily: optionFontStack(opt) }}>
								{opt.isCustomOption ? `Use "${opt.family}"` : opt.family}
							</span>
							<span className="font-picker-opt-tag">{opt.tag}</span>
							{selected && <Check className="size-[1em] font-picker-opt-check" aria-hidden="true" />}
						</li>
					);
				})}
			</ul>
		</div>
	);
}

export default FontPicker;
