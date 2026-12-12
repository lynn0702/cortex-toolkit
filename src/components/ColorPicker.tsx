import { Check } from 'lucide-react';
import { useState, type ChangeEvent, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import {
	CURIO_PALETTE,
	expandHex6,
	isHexColor,
	isLightHex,
	type ColorSwatch,
	type ColorTokenOption,
} from '@engine/color-palette.ts';
import { cn } from '@/lib/utils';

export interface ColorPickerProps {
	value: string;
	inputId: string;
	label?: string;
	tokens?: ColorTokenOption[];
	swatches?: ColorSwatch[];
	showSwatches?: boolean;
	allowCustom?: boolean;
	allowClear?: boolean;
	clearLabel?: string;
	fallbackHex?: string;
	compact?: boolean;
	onChange?: (value: string) => void;
	onClear?: () => void;
	className?: string;
}

export function ColorPicker({
	value,
	inputId,
	label = 'Color',
	tokens,
	swatches = CURIO_PALETTE,
	showSwatches = true,
	allowCustom = true,
	allowClear = false,
	clearLabel = 'Reset',
	fallbackHex = '#e11d48',
	compact = false,
	onChange,
	onClear,
	className,
}: ColorPickerProps) {
	const [hexDraft, setHexDraft] = useState(() => (isHexColor(value) ? value.trim() : ''));
	const [hexFocused, setHexFocused] = useState(false);

	const resolvedPickerHex = (() => {
		if (isHexColor(value)) {
			return expandHex6(value, fallbackHex);
		}
		const tok = tokens?.find((t) => t.id === value);
		if (tok && isHexColor(tok.previewColor)) {
			return expandHex6(tok.previewColor, fallbackHex);
		}
		return expandHex6(fallbackHex);
	})();

	const hexInputValue = hexFocused ? hexDraft : isHexColor(value) ? value.trim() : '';

	function isSwatchActive(hex: string): boolean {
		if (!isHexColor(value)) return false;
		return expandHex6(value) === expandHex6(hex);
	}

	function handlePickerInput(event: ChangeEvent<HTMLInputElement>) {
		const next = event.target.value;
		if (isHexColor(next)) {
			setHexDraft(next);
			onChange?.(next.toLowerCase());
		}
	}

	function handleHexFocus() {
		setHexFocused(true);
		setHexDraft(isHexColor(value) ? value.trim() : '');
	}

	function handleHexInput(event: ChangeEvent<HTMLInputElement>) {
		const raw = event.target.value;
		setHexDraft(raw);
		const trimmed = raw.trim();
		if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
			onChange?.(trimmed.toLowerCase());
		}
	}

	function commitHex(raw: string) {
		setHexFocused(false);
		const trimmed = raw.trim();
		if (!trimmed) {
			if (allowClear) onClear?.();
			setHexDraft('');
			return;
		}
		if (isHexColor(trimmed)) {
			const normalized = trimmed.length === 9 ? trimmed.toLowerCase() : expandHex6(trimmed, fallbackHex);
			setHexDraft(normalized);
			onChange?.(normalized);
			return;
		}
		setHexDraft(isHexColor(value) ? value.trim() : '');
	}

	function handleHexBlur(event: FocusEvent<HTMLInputElement>) {
		commitHex(event.currentTarget.value);
	}

	function handleHexKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.key === 'Enter') {
			event.preventDefault();
			commitHex(event.currentTarget.value);
		}
	}

	return (
		<div className={cn('color-picker font-ui', compact && 'color-picker-compact', className)}>
			{tokens && tokens.length > 0 && (
				<div className="color-token-chips" role="group" aria-label={`${label} presets`}>
					{tokens.map((tok) => {
						const active = value === tok.id;
						return (
							<button
								key={tok.id}
								type="button"
								className={cn('color-token-chip', active && 'active')}
								aria-pressed={active}
								onClick={(e) => {
									e.stopPropagation();
									onChange?.(tok.id);
								}}
							>
								<span className="color-swatch-dot" style={{ '--swatch-color': tok.previewColor } as CSSProperties} />
								<span className="color-token-label">{tok.label}</span>
								{active && <Check className="size-[1em] color-token-check" aria-hidden="true" />}
							</button>
						);
					})}
				</div>
			)}

			{showSwatches && swatches.length > 0 && (
				<div className="color-swatch-grid" role="group" aria-label={`${label} palette`}>
					{swatches.map((s) => {
						const active = isSwatchActive(s.hex);
						return (
							<button
								key={s.hex}
								type="button"
								className={cn('color-swatch-chip', active && 'active', isLightHex(s.hex) && 'is-light')}
								style={{ '--swatch-color': s.hex } as CSSProperties}
								title={`${s.name} (${s.hex})`}
								aria-label={`${s.name} (${s.hex})`}
								aria-pressed={active}
								onClick={(e) => {
									e.stopPropagation();
									onChange?.(s.hex);
								}}
							>
								{active && <Check className="size-[1em]" aria-hidden="true" />}
							</button>
						);
					})}
				</div>
			)}

			{allowCustom && (
				<div className="color-custom-row">
					<input
						type="color"
						id={`${inputId}-picker`}
						name={`${inputId}Picker`}
						aria-label={`${label} spectrum picker`}
						value={resolvedPickerHex}
						onChange={handlePickerInput}
						className="editor-color-swatch-input"
					/>
					<input
						type="text"
						id={`${inputId}-hex`}
						name={`${inputId}Hex`}
						aria-label={`${label} hex value`}
						value={hexInputValue}
						pattern="^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$"
						placeholder={resolvedPickerHex}
						spellCheck={false}
						autoComplete="off"
						onFocus={handleHexFocus}
						onChange={handleHexInput}
						onBlur={handleHexBlur}
						onKeyDown={handleHexKeyDown}
						className="editor-hex-input"
					/>
					{allowClear && (
						<button
							type="button"
							className="editor-tab-btn editor-border-subtle color-clear-btn"
							disabled={!value}
							onClick={(e) => {
								e.stopPropagation();
								onClear?.();
							}}
						>
							{clearLabel}
						</button>
					)}
				</div>
			)}
		</div>
	);
}

export default ColorPicker;
