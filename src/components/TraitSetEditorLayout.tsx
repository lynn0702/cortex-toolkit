import { useEffect, useState } from 'react';
import type { BorderShape } from '@engine/frame-geometry.ts';
import { useTraitSetEditor } from '@/hooks/useTraitSetEditor.tsx';
import { cn } from '@/lib/utils';
import { TraitSetEditorRowMini } from './TraitSetEditorRowMini.tsx';
import { ColorPicker } from './ColorPicker.tsx';

const CORNER_OPTIONS: ReadonlyArray<{ id: 'square' | 'round' | 'cut'; label: string }> = [
	{ id: 'square', label: 'Square' },
	{ id: 'round', label: 'Round' },
	{ id: 'cut', label: 'Cut' },
];

const WIDTH_OPTIONS = ['1px', '1.5px', '2px', '3px', '4px'] as const;

export function TraitSetEditorLayout() {
	const {
		traitSetID,
		isName,
		isPartsPreview,
		hasCustomParts,
		hasCustomBranch,
		resetParts,
		borderOptions,
		borderShape,
		setBorderShape,
		borderWidth,
		setBorderWidth,
		borderColor,
		setBorderColor,
		borderCorner,
		setBorderCorner,
		borderDash,
		setBorderDash,
		frameColorTokens,
		frameTint,
		setFrameTint,
	} = useTraitSetEditor();

	const [dashDraft, setDashDraft] = useState(borderDash);
	useEffect(() => {
		setDashDraft(borderDash);
	}, [borderDash]);

	const hasCustomBorderStyle = Boolean(
		borderCorner === 'cut' ||
		(borderWidth && borderWidth !== '2px') ||
		(borderColor && borderColor !== 'strong' && borderColor !== 'primary') ||
		Boolean(frameTint.trim()) ||
		Boolean(borderDash.trim()),
	);
	const [borderStyleOpen, setBorderStyleOpen] = useState(() => hasCustomBorderStyle);
	useEffect(() => {
		if (hasCustomBorderStyle) setBorderStyleOpen(true);
	}, [hasCustomBorderStyle]);

	if (isName) {
		return null;
	}

	return (
		<>
			<div className="editor-field">
				<div className="editor-row-between mb-sm">
					<div className="editor-label m-0">Section Layout</div>
					{(hasCustomParts || hasCustomBranch) && (
						<button
							type="button"
							className="editor-group-btn"
							onClick={(e) => {
								e.stopPropagation();
								resetParts();
							}}
							title="Restore default parts layout"
						>
							Reset
						</button>
					)}
				</div>
				{isPartsPreview && <div className="editor-field-hint">Drag cells to arrange; toggle parts below.</div>}
				<TraitSetEditorRowMini />
			</div>

			<div className="editor-field">
				<div className="editor-label">Border</div>
				<div className="editor-button-group">
					{borderOptions.map((opt) => (
						<button
							key={opt.id}
							type="button"
							className={cn('editor-group-btn', borderShape === opt.id && 'active')}
							aria-pressed={borderShape === opt.id}
							onClick={(e) => {
								e.stopPropagation();
								setBorderShape(opt.id as BorderShape);
							}}
						>
							{opt.label}
						</button>
					))}
				</div>
			</div>

			{borderShape !== 'none' && (
				<details
					className="editor-group editor-disclosure"
					open={borderStyleOpen}
					onToggle={(e) => setBorderStyleOpen(e.currentTarget.open)}
				>
					<summary className="editor-group-title">Border Style</summary>
					{borderShape === 'block' && (
						<div className="editor-field">
							<div className="editor-label">Corner</div>
							<div className="editor-button-group">
								{CORNER_OPTIONS.map((opt) => (
									<button
										key={opt.id}
										type="button"
										className={cn('editor-group-btn', borderCorner === opt.id && 'active')}
										aria-pressed={borderCorner === opt.id}
										onClick={(e) => {
											e.stopPropagation();
											setBorderCorner(opt.id);
										}}
									>
										{opt.label}
									</button>
								))}
							</div>
						</div>
					)}

					<div className="editor-field">
						<div className="editor-label">Width</div>
						<div className="editor-button-group">
							{WIDTH_OPTIONS.map((w) => (
								<button
									key={w}
									type="button"
									className={cn('editor-group-btn', borderWidth === w && 'active')}
									aria-pressed={borderWidth === w}
									onClick={(e) => {
										e.stopPropagation();
										setBorderWidth(w);
									}}
								>
									{w}
								</button>
							))}
						</div>
					</div>

					<div className="editor-field">
						<div className="editor-label">Color</div>
						<ColorPicker
							value={borderColor}
							inputId={`ts-${traitSetID}-border-color`}
							label="Border Color"
							tokens={frameColorTokens}
							onChange={(val) => setBorderColor(val)}
						/>
					</div>

					{borderShape === 'block' && (
						<div className="editor-field">
							<div className="editor-label">Fill</div>
							<ColorPicker
								value={frameTint}
								inputId={`ts-${traitSetID}-border-tint`}
								label="Border Fill"
								fallbackHex="#ffffff"
								allowClear
								clearLabel="Clear"
								onChange={(val) => setFrameTint(val)}
								onClear={() => setFrameTint('')}
							/>
						</div>
					)}

					<div className="editor-field">
						<label htmlFor={`ts-${traitSetID}-border-dash`}>Dash</label>
						<input
							id={`ts-${traitSetID}-border-dash`}
							type="text"
							value={dashDraft}
							placeholder="Solid"
							onChange={(e) => setDashDraft(e.target.value)}
							onBlur={(e) => {
								if (e.target.value !== borderDash) setBorderDash(e.target.value);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter') setBorderDash(e.currentTarget.value);
							}}
						/>
					</div>
				</details>
			)}
		</>
	);
}

export default TraitSetEditorLayout;
