import { lazy, Suspense, useId, useState, type ChangeEvent, type CSSProperties } from 'react';
import { Check, Palette, Plus, Settings, Trash2 } from 'lucide-react';
import { DIE_LADDER, ensureView, getView, type Character, type TraitSet } from '@engine/model.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { isSelfHostedFont } from '@engine/self-hosted-fonts.ts';
import { cn } from '@/lib/utils';
import { FontPicker } from './FontPicker.tsx';

const QuickStylePopover = lazy(() => import('./QuickStylePopover.tsx'));

export type InlineStyleRole = 'sheet-name' | 'set-header' | 'trait-name' | 'description';

export interface InlineStyleBarProps {
	character: Character;
	traitSet?: TraitSet | null;
	role: InlineStyleRole;
	subjectLabel?: string;
	showParts?: boolean;
	partsOpen?: boolean;
	showMore?: boolean;
	showDelete?: boolean;
	showDone?: boolean;
	onChange?: (nextCharacter: Character, nextTraitSet?: TraitSet) => void;
	onClose?: () => void;
	onOpenMore?: () => void;
	onOpenFonts?: () => void;
	onOpenColors?: () => void;
	onToggleParts?: () => void;
	onDelete?: () => void;
	onInsertMarkdown?: (token: 'bold' | 'italic' | 'link') => void;
	className?: string;
}

const SET_LAYOUT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
	{ value: 'default', label: 'Default' },
	{ value: 'two-columns-compact', label: '2-Col Compact' },
	{ value: 'two-columns-detailed', label: '2-Col Detailed' },
	{ value: 'pill-grid', label: 'Pill Grid' },
	{ value: 'list', label: 'List' },
	{ value: 'die-rows', label: 'Die Rows' },
	{ value: 'pips', label: 'Pips' },
	{ value: 'curiosity', label: 'Curiosity' },
];

export function InlineStyleBar({
	character,
	traitSet = null,
	role,
	subjectLabel = '',
	showParts = false,
	partsOpen = false,
	showMore = true,
	showDelete = false,
	showDone = true,
	onChange,
	onClose,
	onOpenMore,
	onOpenColors,
	onToggleParts,
	onDelete,
	onInsertMarkdown,
	className,
}: InlineStyleBarProps) {
	const fontSlot: 'heading' | 'primary' | 'secondary' =
		role === 'sheet-name' || role === 'set-header' ? 'heading' : role === 'description' ? 'primary' : 'secondary';

	const defaultFont =
		fontSlot === 'heading' ? 'Josefin Sans' : fontSlot === 'primary' ? 'Open Sans' : 'Alegreya Sans SC';

	const fontSlotLabel = fontSlot === 'heading' ? 'Heading font' : fontSlot === 'primary' ? 'Body font' : 'Trait font';

	const currentFont = (() => {
		const fonts = getView(character)?.theme?.fonts;
		const val = fonts?.[fontSlot];
		return typeof val === 'string' && val.trim() ? val.trim() : '';
	})();

	const customFontNames: string[] = (() => {
		const custom = getView(character)?.customFonts;
		if (!Array.isArray(custom)) return [];
		return custom.map((entry) => entry?.name?.trim()).filter((name): name is string => Boolean(name));
	})();

	const fontPickerId = `inline-style-font-${role}`;
	const reactId = useId();
	const safeIdToken = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
	const quickStylePopoverId = `quick-style-popover-${role}-${safeIdToken}`;
	const quickStyleAnchorName = `--qsp-${role}-${safeIdToken}`;
	const [quickStyleOpen, setQuickStyleOpen] = useState(false);
	const [hasOpenedQuickStyle, setHasOpenedQuickStyle] = useState(false);

	function commitCharacter(mutator: (nextChar: Character) => void) {
		const nextChar = structuredClone(character);
		mutator(nextChar);
		onChange?.(nextChar);
	}

	function commitTraitSet(mutator: (nextSet: TraitSet) => void) {
		if (!traitSet) return;
		const nextChar = structuredClone(character);
		let idx = Array.isArray(character.traitSets) ? character.traitSets.indexOf(traitSet) : -1;
		if (idx === -1 && traitSet.id && Array.isArray(nextChar.traitSets)) {
			idx = nextChar.traitSets.findIndex((s) => s?.id === traitSet.id);
		}
		if (idx !== -1 && nextChar.traitSets?.[idx]) {
			mutator(nextChar.traitSets[idx]);
			onChange?.(nextChar, nextChar.traitSets[idx]);
		} else {
			const nextSet = structuredClone(traitSet);
			mutator(nextSet);
			onChange?.(nextChar, nextSet);
		}
	}

	function setFont(value: string) {
		const trimmed = value.trim();
		if (
			trimmed &&
			!isSelfHostedFont(trimmed) &&
			!customFontNames.some((n) => n.toLowerCase() === trimmed.toLowerCase())
		) {
			characterCurioFunctions.loadGoogleFont(trimmed);
		}
		commitCharacter((nextChar) => {
			const v = ensureView(nextChar);
			if (!v.theme || typeof v.theme !== 'object') v.theme = {};
			if (!v.theme.fonts || typeof v.theme.fonts !== 'object') v.theme.fonts = {};
			if (trimmed) {
				v.theme.fonts[fontSlot] = trimmed;
			} else {
				delete v.theme.fonts[fontSlot];
			}
		});
	}

	function resetFont() {
		setFont('');
	}

	const transformSlot: 'headingTransform' | 'traitTransform' | null =
		role === 'sheet-name' ? 'headingTransform' : role === 'trait-name' ? 'traitTransform' : null;

	const isUppercase = transformSlot ? getView(character)?.theme?.[transformSlot] === 'uppercase' : false;

	function setCase(next: 'none' | 'uppercase') {
		const slot = transformSlot;
		if (!slot) return;
		commitCharacter((nextChar) => {
			const v = ensureView(nextChar);
			if (!v.theme || typeof v.theme !== 'object') v.theme = {};
			if (next === 'uppercase') {
				v.theme[slot] = 'uppercase';
			} else {
				delete v.theme[slot];
			}
		});
	}

	const setLayout = getView(traitSet)?.style?.body || 'default';

	function handleSetLayoutChange(event: ChangeEvent<HTMLSelectElement>) {
		const val = event.target.value;
		commitTraitSet((nextSet) => {
			const v = ensureView(nextSet);
			if (!v.style || typeof v.style !== 'object') v.style = {};
			v.style.body = val;
		});
	}

	const setRatingRange: number[] = traitSet ? characterCurioFunctions.getTraitSetRatings(traitSet) : [...DIE_LADDER];
	const setHasOut = Boolean(getView(traitSet)?.outIndicator);

	function toggleSetRangeDie(size: number) {
		let next = [...setRatingRange];
		if (next.includes(size)) {
			if (next.length > 1) next = next.filter((d) => d !== size);
		} else {
			next.push(size);
			next.sort((a, b) => a - b);
		}
		commitTraitSet((nextSet) => {
			ensureView(nextSet).ratingLadder = next;
		});
	}

	function toggleSetOut() {
		const nextOut = !setHasOut;
		commitTraitSet((nextSet) => {
			ensureView(nextSet).outIndicator = nextOut;
		});
	}

	const setBorderShape: 'block' | 'line' | 'none' = (() => {
		const raw = getView(traitSet)?.border;
		const shape =
			typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? (raw as { shape?: string }).shape : undefined;
		return shape === 'line' || shape === 'none' ? shape : 'block';
	})();

	function cycleSetBorder() {
		const order: ReadonlyArray<'block' | 'line' | 'none'> = ['block', 'line', 'none'];
		const next = order[(order.indexOf(setBorderShape) + 1) % order.length];
		commitTraitSet((nextSet) => {
			ensureView(nextSet).border = next;
		});
	}

	function getDieDisplayValue(size: number, filled: boolean): string {
		return characterCurioFunctions.renderDieconSVG(size, filled, '', getView(character)?.diceConfig);
	}

	const toolbarLabel =
		role === 'set-header'
			? `${subjectLabel || 'Set'} layout and range`
			: role === 'sheet-name'
				? `${subjectLabel || 'Sheet'} style`
				: `${subjectLabel || role} text style`;

	return (
		<div
			className={cn(
				'inline-style-bar font-ui max-w-full min-w-0 rounded-lg border border-border bg-popover text-popover-foreground shadow-lg',
				className,
			)}
			role="toolbar"
			aria-label={toolbarLabel}
			onMouseDown={(e) => e.stopPropagation()}
			onClick={(e) => e.stopPropagation()}
		>
			{role === 'set-header' && traitSet ? (
				<div className="inline-style-bar-group min-w-0 max-w-full">
					<select
						className="inline-style-font-select inline-style-layout-select max-w-full rounded-md border border-input bg-card text-foreground focus-visible:ring-2 focus-visible:ring-ring"
						aria-label="Set layout"
						title="Set layout"
						value={setLayout}
						onChange={handleSetLayoutChange}
					>
						{SET_LAYOUT_OPTIONS.map((opt) => (
							<option key={opt.value} value={opt.value}>
								{opt.label}
							</option>
						))}
					</select>

					{setLayout !== 'list' && setLayout !== 'pips' && setLayout !== 'curiosity' && (
						<div className="inline-set-range-group" role="group" aria-label="Set rating range">
							{DIE_LADDER.map((size) => {
								const active = setRatingRange.includes(size);
								return (
									<button
										key={`set-range-${size}`}
										type="button"
										className={cn(
											'inline-set-range-die rounded-md border-border bg-card transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring',
											active && 'active',
										)}
										aria-pressed={active}
										aria-label={`Toggle d${size} in set range`}
										title={`d${size}`}
										onClick={() => toggleSetRangeDie(size)}
									>
										<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(size, active) }} />
									</button>
								);
							})}
							<button
								type="button"
								className={cn(
									'inline-style-chip inline-set-range-out rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-ring',
									setHasOut
										? 'active border-[var(--color-interactive)] bg-[color-mix(in_oklab,var(--color-interactive)_72%,black)] text-white'
										: 'border-border bg-card text-foreground hover:bg-accent',
								)}
								aria-pressed={setHasOut}
								title="Include OUT step"
								onClick={toggleSetOut}
							>
								OUT
							</button>
						</div>
					)}

					<button
						type="button"
						className="inline-style-chip rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
						title="Cycle set border"
						aria-label={`Set border: ${setBorderShape}`}
						onClick={cycleSetBorder}
					>
						Border: {setBorderShape}
					</button>
				</div>
			) : (
				<div className="inline-style-bar-group min-w-0 max-w-full">
					<FontPicker
						value={currentFont}
						defaultFont={defaultFont}
						inputId={fontPickerId}
						name={fontPickerId}
						label={fontSlotLabel}
						customFonts={customFontNames}
						onChange={setFont}
						onReset={resetFont}
					/>

					{transformSlot && (
						<div
							className="inline-style-case-group rounded-md border-border bg-card"
							role="group"
							aria-label="Text casing"
						>
							<button
								type="button"
								className={cn(
									'inline-style-chip transition-colors focus-visible:ring-2 focus-visible:ring-ring',
									!isUppercase
										? 'active bg-[color-mix(in_oklab,var(--color-interactive)_72%,black)] text-white'
										: 'text-foreground hover:bg-accent',
								)}
								aria-pressed={!isUppercase}
								title="Normal case"
								onClick={() => setCase('none')}
							>
								Aa
							</button>
							<button
								type="button"
								className={cn(
									'inline-style-chip transition-colors focus-visible:ring-2 focus-visible:ring-ring',
									isUppercase
										? 'active bg-[color-mix(in_oklab,var(--color-interactive)_72%,black)] text-white'
										: 'text-foreground hover:bg-accent',
								)}
								aria-pressed={isUppercase}
								title="All caps"
								onClick={() => setCase('uppercase')}
							>
								AA
							</button>
						</div>
					)}

					{role === 'sheet-name' && (
						<>
							<button
								type="button"
								className={cn(
									'inline-style-chip inline-style-color-btn rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
									quickStyleOpen && 'active',
								)}
								style={{ anchorName: quickStyleAnchorName } as unknown as CSSProperties}
								title="Sheet colors & palette"
								aria-label="Sheet colors and palette"
								aria-expanded={quickStyleOpen}
								onClick={() => {
									setHasOpenedQuickStyle(true);
									setQuickStyleOpen((prev) => !prev);
								}}
							>
								<Palette className="size-3.5 text-primary shrink-0" aria-hidden="true" />
								<span>Colors</span>
							</button>
							{(hasOpenedQuickStyle || quickStyleOpen) && (
								<Suspense fallback={null}>
									<QuickStylePopover
										popoverId={quickStylePopoverId}
										anchorName={quickStyleAnchorName}
										character={character}
										open={quickStyleOpen}
										onChange={(nextChar) => onChange?.(nextChar)}
										onOpenStudioTheme={() => {
											setQuickStyleOpen(false);
											onOpenColors?.();
										}}
										onClose={() => setQuickStyleOpen(false)}
									/>
								</Suspense>
							)}
						</>
					)}

					{role === 'description' && (
						<>
							<button
								type="button"
								className="inline-style-chip rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
								title="Bold"
								aria-label="Insert bold"
								onClick={() => onInsertMarkdown?.('bold')}
							>
								<strong>B</strong>
							</button>
							<button
								type="button"
								className="inline-style-chip rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
								title="Italic"
								aria-label="Insert italic"
								onClick={() => onInsertMarkdown?.('italic')}
							>
								<em>I</em>
							</button>
							<button
								type="button"
								className="inline-style-chip rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
								title="Link curiosity"
								aria-label="Insert curiosity link"
								onClick={() => onInsertMarkdown?.('link')}
							>
								[[ ]]
							</button>
						</>
					)}
				</div>
			)}

			<div className="inline-style-bar-actions">
				{showParts && (
					<button
						type="button"
						className={cn(
							'inline-style-chip rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-ring',
							partsOpen
								? 'active border-[var(--color-interactive)] bg-[color-mix(in_oklab,var(--color-interactive)_72%,black)] text-white'
								: 'border-border bg-card text-foreground hover:bg-accent',
						)}
						aria-expanded={partsOpen}
						title="Add or toggle parts"
						onClick={() => onToggleParts?.()}
					>
						<Plus className="size-3.5 shrink-0" aria-hidden="true" />
						<span>Part</span>
					</button>
				)}
				{showMore && (
					<button
						type="button"
						className="btn-inline-rating-icon rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
						title="More settings"
						aria-label="More settings"
						onClick={() => onOpenMore?.()}
					>
						<Settings className="size-3.5" aria-hidden="true" />
					</button>
				)}
				{showDelete && (
					<button
						type="button"
						className="btn-inline-rating-icon btn-inline-rating-delete rounded-md border-border bg-card text-destructive transition-colors hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
						title={`Delete ${subjectLabel || 'item'}`}
						aria-label={`Delete ${subjectLabel || 'item'}`}
						onClick={() => onDelete?.()}
					>
						<Trash2 className="size-3.5" aria-hidden="true" />
					</button>
				)}
				{showDone && (
					<button
						type="button"
						className="btn-inline-rating-icon btn-inline-rating-done rounded-md border-border bg-card text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
						title="Done"
						aria-label="Done"
						onClick={() => onClose?.()}
					>
						<Check className="size-3.5" aria-hidden="true" />
					</button>
				)}
			</div>
		</div>
	);
}

export default InlineStyleBar;
