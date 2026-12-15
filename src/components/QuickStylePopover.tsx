import { ArrowRight, Check, Palette, X } from 'lucide-react';
import { useEffect, useRef, type CSSProperties } from 'react';
import { CURIO_PALETTE, expandHex6, isHexColor } from '@engine/color-palette.ts';
import { ensureView, getView, type Character } from '@engine/model.ts';
import {
	FONT_PAIRINGS,
	SHEET_STYLE_KITS,
	applyPrimaryWithAutoMatch,
	applyStyleKit,
	hasHarmonyOverrides,
	isStyleKitActive,
	rematchHarmonyFromPrimary,
} from '@engine/theme-harmony.ts';
import { cn } from '@/lib/utils';

const QUICK_PRIMARY_SWATCHES = CURIO_PALETTE.filter((s) => s.hex.toLowerCase() !== '#ffffff').slice(0, 8);

export interface QuickStylePopoverProps {
	popoverId: string;
	anchorName: string;
	character: Character;
	open: boolean;
	onChange: (nextCharacter: Character) => void;
	onOpenStudioTheme: () => void;
	onClose: () => void;
}

export function QuickStylePopover({
	popoverId,
	anchorName,
	character,
	open,
	onChange,
	onOpenStudioTheme,
	onClose,
}: QuickStylePopoverProps) {
	const popRef = useRef<HTMLDivElement | null>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	useEffect(() => {
		const el = popRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
		if (!el) return;
		if (open) {
			try {
				if (typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
					el.showPopover();
				}
			} catch {
				// Fallback handled by open styling when native Popover API is unavailable (e.g. jsdom)
			}
		} else {
			try {
				if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) {
					el.hidePopover();
				}
			} catch {
				// Ignore
			}
		}
	}, [open]);

	useEffect(() => {
		const el = popRef.current;
		if (!el) return;
		const onToggle = (event: Event) => {
			const toggleEv = event as Event & { newState?: string };
			if (toggleEv.newState === 'closed') {
				onCloseRef.current();
			}
		};
		el.addEventListener('toggle', onToggle);
		return () => el.removeEventListener('toggle', onToggle);
	}, []);

	const view = getView(character);
	const rawPrimary = isHexColor(view?.primaryColor) ? expandHex6(view?.primaryColor) : '#e11d48';
	const hasPrimarySet = isHexColor(view?.primaryColor);
	const hasOverrides = hasHarmonyOverrides(character);
	const currentFonts = view?.theme?.fonts;

	const popStyle = {
		'--quick-style-anchor': anchorName,
		positionAnchor: anchorName,
	} as CSSProperties;

	function applyFontPairing(heading: string, primary: string, secondary: string) {
		const nextChar = structuredClone(character);
		const v = ensureView(nextChar);
		if (!v.theme || typeof v.theme !== 'object') v.theme = {};
		v.theme.fonts = { heading, primary, secondary };
		onChange(nextChar);
	}

	return (
		<div
			ref={popRef}
			id={popoverId}
			popover="auto"
			data-open={open ? 'true' : undefined}
			className={cn(
				'quick-style-popover font-ui rounded-lg border border-border bg-popover text-popover-foreground shadow-xl',
				open && 'is-open-fallback',
			)}
			style={popStyle}
			aria-label="Quick sheet style"
			onMouseDown={(e) => e.stopPropagation()}
			onClick={(e) => e.stopPropagation()}
		>
			<div className="quick-style-popover-header">
				<span className="quick-style-popover-title">
					<Palette className="size-3.5 text-primary shrink-0" aria-hidden="true" />
					<span>Quick Style</span>
				</span>
				<button
					type="button"
					className="quick-style-close-btn"
					title="Close"
					aria-label="Close quick style"
					onClick={() => onClose()}
				>
					<X className="size-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="quick-style-section">
				<div className="quick-style-label">Style Kits</div>
				<div className="quick-style-kits" role="group" aria-label="Quick style kits">
					{SHEET_STYLE_KITS.map((kit) => {
						const active = isStyleKitActive(character, kit);
						return (
							<button
								key={kit.id}
								type="button"
								className={cn('quick-style-kit-btn', active && 'active')}
								aria-pressed={active}
								onClick={() => onChange(applyStyleKit(character, kit))}
							>
								<span className="sheet-palette-dots" aria-hidden="true">
									<span className="sheet-palette-dot" style={{ '--swatch-color': kit.primary } as CSSProperties} />
									<span className="sheet-palette-dot" style={{ '--swatch-color': kit.accent } as CSSProperties} />
									<span className="sheet-palette-dot" style={{ '--swatch-color': kit.secondary } as CSSProperties} />
								</span>
								<span className="quick-style-kit-name">{kit.name}</span>
								{active && <Check className="size-3 shrink-0" aria-hidden="true" />}
							</button>
						);
					})}
				</div>
			</div>

			<div className="quick-style-section">
				<div className="quick-style-label-row">
					<span className="quick-style-label">Primary Color</span>
					{hasOverrides && (
						<button
							type="button"
							className="quick-style-rematch-btn"
							onClick={() => onChange(rematchHarmonyFromPrimary(character))}
						>
							Re-match
						</button>
					)}
				</div>
				<div className="quick-style-swatches" role="group" aria-label="Primary color swatches">
					{QUICK_PRIMARY_SWATCHES.map((swatch) => {
						const active = hasPrimarySet && rawPrimary === expandHex6(swatch.hex);
						return (
							<button
								key={swatch.hex}
								type="button"
								className={cn('quick-style-swatch-btn', active && 'active')}
								title={swatch.name}
								aria-label={`Primary ${swatch.name}`}
								aria-pressed={active}
								style={{ '--swatch-color': swatch.hex } as CSSProperties}
								onClick={() => onChange(applyPrimaryWithAutoMatch(character, swatch.hex))}
							/>
						);
					})}
					<label className="quick-style-custom-color" title="Custom primary color">
						<span className="sr-only">Custom primary color</span>
						<input
							type="color"
							value={rawPrimary}
							aria-label="Custom primary color"
							onChange={(e) => onChange(applyPrimaryWithAutoMatch(character, e.target.value))}
						/>
					</label>
				</div>
			</div>

			<div className="quick-style-section">
				<div className="quick-style-label">Font Pairing</div>
				<div className="quick-style-pairings" role="group" aria-label="Font pairings">
					{FONT_PAIRINGS.map((pair) => {
						const active =
							currentFonts?.heading === pair.heading &&
							currentFonts?.primary === pair.primary &&
							currentFonts?.secondary === pair.secondary;
						return (
							<button
								key={pair.id}
								type="button"
								className={cn('quick-style-pairing-btn', active && 'active')}
								aria-pressed={active}
								onClick={() => applyFontPairing(pair.heading, pair.primary, pair.secondary)}
							>
								<span style={{ fontFamily: `'${pair.heading}', sans-serif` }}>{pair.label}</span>
							</button>
						);
					})}
				</div>
			</div>

			<div className="quick-style-footer">
				<button
					type="button"
					className="quick-style-studio-btn"
					onClick={() => {
						onClose();
						onOpenStudioTheme();
					}}
				>
					<span>More in Studio</span>
					<ArrowRight className="size-3.5" aria-hidden="true" />
				</button>
			</div>
		</div>
	);
}

export default QuickStylePopover;
