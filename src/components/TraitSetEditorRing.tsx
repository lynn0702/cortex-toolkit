import { Trash2, Undo2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PortraitFrameShape, TraitArrayMode } from '@engine/frame-geometry.ts';
import { useTraitSetEditor } from '@/hooks/useTraitSetEditor.tsx';
import { cn } from '@/lib/utils';
import { ColorPicker } from './ColorPicker.tsx';

const ALIGNMENT_POSITIONS = [
	'top-left',
	'top-center',
	'top-right',
	'center-left',
	'center',
	'center-right',
	'bottom-left',
	'bottom-center',
	'bottom-right',
] as const;

const FRAME_WIDTH_OPTIONS = ['1px', '1.5px', '2px', '3px', '4px'] as const;
const RING_DIE_SIZES = [4, 6, 8, 10, 12] as const;

export function TraitSetEditorRing() {
	const {
		isName,
		styleBody,
		traitSetID,
		portraitFrameOptions,
		portraitFrameShape,
		setPortraitFrameShape,
		hasPortraitOrArray,
		frameImageUrl,
		setFrameImageUrl,
		frameImageAlignment,
		setFrameImageAlignment,
		frameImageZoom,
		setFrameImageZoom,
		imageFileInputRef,
		uploadError,
		uploadImageStart,
		uploadPortraitImageProcess,
		frameWidth,
		setFrameWidth,
		frameColor,
		frameColorTokens,
		setFrameColor,
		frameDash,
		setFrameDash,
		frameSize,
		setFrameSize,
		framePosition,
		setFramePosition,
		traitArrayOptions,
		traitArrayMode,
		setTraitArrayMode,
		arcStrokeMode,
		setArcStrokeMode,
		ringAngle,
		setRingAngle,
		ringAngleLabel,
		ringSpread,
		setRingSpread,
		ringDistance,
		setRingDistance,
		scaleAngle,
		setScaleAngle,
		scaleAngleLabel,
		scaleDistance,
		setScaleDistance,
		ringScaleX,
		setRingScaleX,
		ringScaleY,
		setRingScaleY,
		resetRingPlacement,
		scaleDieValue,
		setScaleDieValue,
		getDieDisplayValue,
	} = useTraitSetEditor();

	const [dashDraft, setDashDraft] = useState(frameDash);
	useEffect(() => {
		setDashDraft(frameDash);
	}, [frameDash]);

	if (isName || styleBody === 'image' || styleBody === 'pips') {
		return null;
	}

	return (
		<>
			<div className="editor-field">
				<div className="editor-label">Portrait Frame</div>
				<div className="editor-button-group">
					{portraitFrameOptions.map((opt) => (
						<button
							key={opt.id}
							type="button"
							className={cn('editor-group-btn', portraitFrameShape === opt.id && 'active')}
							aria-pressed={portraitFrameShape === opt.id}
							onClick={(e) => {
								e.stopPropagation();
								setPortraitFrameShape(opt.id as PortraitFrameShape);
							}}
						>
							{opt.label}
						</button>
					))}
				</div>
			</div>

			<div className="editor-field">
				<label htmlFor={`ts-${traitSetID}-portrait-url`}>Portrait</label>
				<div className="editor-row-inline mb-sm">
					<button
						type="button"
						className="editor-button flex-1"
						onClick={(e) => {
							e.preventDefault();
							uploadImageStart();
						}}
					>
						<span>
							<Upload className="size-[1em]" aria-hidden="true" /> {frameImageUrl ? 'Replace' : 'Upload'}
						</span>
					</button>
					{frameImageUrl && (
						<button
							type="button"
							className="editor-button editor-btn-danger-mini"
							onClick={(e) => {
								e.preventDefault();
								setFrameImageUrl('');
							}}
							title="Remove portrait"
						>
							<span>
								<Trash2 className="size-[1em]" aria-hidden="true" /> Remove
							</span>
						</button>
					)}
				</div>
				<input
					type="file"
					id={`ts-${traitSetID}-portrait-file`}
					name="portraitFile"
					ref={imageFileInputRef}
					className="sr-only"
					onChange={uploadPortraitImageProcess}
					accept="image/*"
					aria-label="Upload portrait image"
				/>
				{uploadError && <div className="editor-upload-error">{uploadError}</div>}
				<input
					type="text"
					id={`ts-${traitSetID}-portrait-url`}
					name="portraitUrl"
					value={frameImageUrl}
					onChange={(e) => setFrameImageUrl(e.target.value)}
					placeholder="Portrait URL"
					autoCorrect="off"
					autoCapitalize="none"
					spellCheck={false}
				/>
			</div>

			{hasPortraitOrArray && (
				<>
					{frameImageUrl && (
						<div className="editor-field">
							<div className="editor-focus-zoom-row">
								<div>
									<div className="editor-label">Focus</div>
									<div className="editor-portrait-alignment">
										{ALIGNMENT_POSITIONS.map((pos) => (
											<button
												key={pos}
												type="button"
												aria-label={`Align ${pos.replace('-', ' ')}`}
												aria-pressed={frameImageAlignment === pos}
												className={cn(frameImageAlignment === pos && 'active')}
												onClick={(e) => {
													e.stopPropagation();
													setFrameImageAlignment(pos);
												}}
											/>
										))}
									</div>
								</div>
								<div className="editor-focus-zoom-slider">
									<div className="editor-row-between">
										<label htmlFor={`ts-${traitSetID}-portrait-zoom`} className="m-0">
											Zoom
										</label>
										<span className="slider-val">{Math.round((frameImageZoom ?? 1) * 100)}%</span>
									</div>
									<input
										type="range"
										id={`ts-${traitSetID}-portrait-zoom`}
										name="portraitZoom"
										min="0.5"
										max="2"
										step="0.05"
										value={frameImageZoom ?? 1}
										onChange={(e) => setFrameImageZoom(Number(e.target.value))}
										aria-label="Portrait Zoom"
									/>
								</div>
							</div>
						</div>
					)}

					{!(portraitFrameShape === 'none' && !frameImageUrl && traitArrayMode === 'arc') && (
						<>
							<div className="editor-field">
								<div className="editor-row-between">
									<div className="editor-label m-0">Portrait Size</div>
									<div className="editor-row-actions">
										<span className="slider-val">{frameSize ? `${frameSize}px` : 'Auto'}</span>
										{frameSize !== null && (
											<button
												type="button"
												className="editor-group-btn"
												onClick={(e) => {
													e.stopPropagation();
													setFrameSize(null);
												}}
												aria-label="Reset portrait size"
											>
												Auto
											</button>
										)}
									</div>
								</div>
								<input
									type="range"
									min="120"
									max="360"
									step="10"
									value={frameSize ?? 240}
									onChange={(e) => setFrameSize(Number(e.target.value))}
									aria-label="Portrait Size"
								/>
							</div>

							<div className="editor-field">
								<div className="editor-label">Portrait Position</div>
								<div className="editor-button-group">
									{(['left', 'center', 'right'] as const).map((pos) => (
										<button
											key={pos}
											type="button"
											className={cn('editor-group-btn', framePosition === pos && 'active')}
											aria-pressed={framePosition === pos}
											onClick={(e) => {
												e.stopPropagation();
												setFramePosition(pos);
											}}
										>
											{pos === 'left' ? 'Left' : pos === 'center' ? 'Center' : 'Right'}
										</button>
									))}
								</div>
							</div>
						</>
					)}
				</>
			)}

			{(portraitFrameShape !== 'none' || traitArrayMode === 'arc') && (
				<>
					<div className="editor-field">
						<div className="editor-label">Frame Width</div>
						<div className="editor-button-group">
							{FRAME_WIDTH_OPTIONS.map((w) => (
								<button
									key={w}
									type="button"
									className={cn('editor-group-btn', frameWidth === w && 'active')}
									aria-pressed={frameWidth === w}
									onClick={(e) => {
										e.stopPropagation();
										setFrameWidth(w);
									}}
								>
									{w}
								</button>
							))}
						</div>
					</div>

					<div className="editor-field">
						<div className="editor-label">Frame Color</div>
						<ColorPicker
							value={frameColor}
							inputId={`ts-${traitSetID}-portrait-color`}
							label="Portrait Frame Color"
							tokens={frameColorTokens}
							onChange={(val) => setFrameColor(val)}
						/>
					</div>

					<div className="editor-field">
						<label htmlFor={`ts-${traitSetID}-portrait-dash`}>Frame Dash</label>
						<input
							id={`ts-${traitSetID}-portrait-dash`}
							type="text"
							value={dashDraft}
							placeholder="Solid"
							onChange={(e) => setDashDraft(e.target.value)}
							onBlur={(e) => {
								if (e.target.value !== frameDash) setFrameDash(e.target.value);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter') setFrameDash(e.currentTarget.value);
							}}
						/>
					</div>
				</>
			)}

			<div className="editor-field">
				<div className="editor-label">Trait Array</div>
				<div className="editor-button-group">
					{traitArrayOptions.map((opt) => (
						<button
							key={opt.id}
							type="button"
							className={cn('editor-group-btn', traitArrayMode === opt.id && 'active')}
							aria-pressed={traitArrayMode === opt.id}
							onClick={(e) => {
								e.stopPropagation();
								setTraitArrayMode(opt.id as TraitArrayMode);
							}}
						>
							{opt.label}
						</button>
					))}
				</div>
			</div>

			{traitArrayMode !== 'none' && (
				<>
					{traitArrayMode === 'arc' && portraitFrameShape === 'circle' && (
						<div className="editor-field">
							<div className="editor-label">Ring Stroke</div>
							<div className="editor-button-group">
								<button
									type="button"
									className={cn('editor-group-btn', arcStrokeMode === 'full' && 'active')}
									aria-pressed={arcStrokeMode === 'full'}
									onClick={(e) => {
										e.stopPropagation();
										setArcStrokeMode('full');
									}}
								>
									Full
								</button>
								<button
									type="button"
									className={cn('editor-group-btn', arcStrokeMode === 'arc' && 'active')}
									aria-pressed={arcStrokeMode === 'arc'}
									onClick={(e) => {
										e.stopPropagation();
										setArcStrokeMode('arc');
									}}
								>
									Arc
								</button>
							</div>
						</div>
					)}

					<div className="editor-field">
						<div className="ring-sliders">
							<div className="slider-row">
								<div className="slider-header">
									<span>Arc Position</span>
									<span className="slider-val">{ringAngleLabel}</span>
								</div>
								<div className="ring-presets">
									<button
										type="button"
										className={cn('btn-preset', ringAngle === 0 && 'active')}
										aria-pressed={ringAngle === 0}
										onClick={(e) => {
											e.stopPropagation();
											setRingAngle(0);
										}}
									>
										Bottom
									</button>
									<button
										type="button"
										className={cn('btn-preset', ringAngle === 90 && 'active')}
										aria-pressed={ringAngle === 90}
										onClick={(e) => {
											e.stopPropagation();
											setRingAngle(90);
										}}
									>
										Left
									</button>
									<button
										type="button"
										className={cn('btn-preset', ringAngle === -90 && 'active')}
										aria-pressed={ringAngle === -90}
										onClick={(e) => {
											e.stopPropagation();
											setRingAngle(-90);
										}}
									>
										Right
									</button>
									<button
										type="button"
										className={cn('btn-preset', Math.abs(ringAngle) === 180 && 'active')}
										aria-pressed={Math.abs(ringAngle) === 180}
										onClick={(e) => {
											e.stopPropagation();
											setRingAngle(180);
										}}
									>
										Top
									</button>
								</div>
								<input
									type="range"
									id={`trait-set-${traitSetID}-ring-angle`}
									name="ringAngle"
									aria-label="Arc Position"
									min="-180"
									max="180"
									step="5"
									value={ringAngle}
									onChange={(e) => setRingAngle(Number(e.target.value))}
								/>
							</div>

							<div className="editor-grid-2">
								<div className="slider-row">
									<div className="slider-header">
										<span>Arc Spread</span>
										<span className="slider-val">{ringSpread}%</span>
									</div>
									<input
										type="range"
										id={`trait-set-${traitSetID}-ring-spread`}
										name="ringSpread"
										aria-label="Arc Spread"
										min="40"
										max="160"
										step="5"
										value={ringSpread}
										onChange={(e) => setRingSpread(Number(e.target.value))}
									/>
								</div>

								<div className="slider-row">
									<div className="slider-header">
										<span>Arc Distance</span>
										<span className="slider-val">{ringDistance > 0 ? `+${ringDistance}` : ringDistance} mm</span>
									</div>
									<input
										type="range"
										id={`trait-set-${traitSetID}-ring-distance`}
										name="ringDistance"
										aria-label="Arc Distance"
										min="-15"
										max="25"
										step="1"
										value={ringDistance}
										onChange={(e) => setRingDistance(Number(e.target.value))}
									/>
								</div>
							</div>
						</div>
					</div>

					<div className="editor-field">
						<div className="editor-label">Ring Die</div>
						<div className="rating-scale-container">
							<div className="rating-scale-chips">
								<button
									type="button"
									className={cn('rating-scale-chip set-rating-die-none', scaleDieValue === 0 && 'active')}
									aria-pressed={scaleDieValue === 0}
									aria-label="Clear Ring Die"
									onClick={(e) => {
										e.stopPropagation();
										setScaleDieValue(0);
									}}
								>
									<span className="chip-label">None</span>
								</button>
								{RING_DIE_SIZES.map((s) => (
									<button
										key={`scale-opt-${s}`}
										type="button"
										className={cn('rating-scale-chip', scaleDieValue === s && 'active')}
										aria-pressed={scaleDieValue === s}
										aria-label={`Set Ring Die d${s}`}
										title={`d${s}`}
										onClick={(e) => {
											e.stopPropagation();
											setScaleDieValue(s);
										}}
									>
										<span dangerouslySetInnerHTML={{ __html: getDieDisplayValue(s, scaleDieValue === s) }} />
									</button>
								))}
							</div>
						</div>
					</div>

					<div className="editor-field">
						<div className="ring-sliders">
							<div className="slider-row">
								<div className="slider-header">
									<span>Ring Die Angle</span>
									<span className="slider-val">{scaleAngleLabel}</span>
								</div>
								<div className="ring-presets">
									<button
										type="button"
										className={cn('btn-preset', scaleAngle === 0 && 'active')}
										aria-pressed={scaleAngle === 0}
										onClick={(e) => {
											e.stopPropagation();
											setScaleAngle(0);
										}}
									>
										Bottom
									</button>
									<button
										type="button"
										className={cn('btn-preset', scaleAngle === 90 && 'active')}
										aria-pressed={scaleAngle === 90}
										onClick={(e) => {
											e.stopPropagation();
											setScaleAngle(90);
										}}
									>
										Left
									</button>
									<button
										type="button"
										className={cn('btn-preset', scaleAngle === -90 && 'active')}
										aria-pressed={scaleAngle === -90}
										onClick={(e) => {
											e.stopPropagation();
											setScaleAngle(-90);
										}}
									>
										Right
									</button>
									<button
										type="button"
										className={cn('btn-preset', Math.abs(scaleAngle) === 180 && 'active')}
										aria-pressed={Math.abs(scaleAngle) === 180}
										onClick={(e) => {
											e.stopPropagation();
											setScaleAngle(180);
										}}
									>
										Top
									</button>
								</div>
								<input
									type="range"
									id={`trait-set-${traitSetID}-scale-angle`}
									name="scaleAngle"
									aria-label="Scale Die Angle"
									min="-180"
									max="180"
									step="5"
									value={scaleAngle}
									onChange={(e) => setScaleAngle(Number(e.target.value))}
								/>
							</div>

							<div className="slider-row">
								<div className="slider-header">
									<span>Scale Die Distance</span>
									<span className="slider-val">{scaleDistance > 0 ? `+${scaleDistance}` : scaleDistance} mm</span>
								</div>
								<input
									type="range"
									id={`trait-set-${traitSetID}-scale-distance`}
									name="scaleDistance"
									aria-label="Scale Die Distance"
									min="-15"
									max="25"
									step="1"
									value={scaleDistance}
									onChange={(e) => setScaleDistance(Number(e.target.value))}
								/>
							</div>

							<div className="editor-grid-2">
								<div className="slider-row">
									<div className="slider-header">
										<span>Offset X</span>
										<span className="slider-val">{ringScaleX > 0 ? `+${ringScaleX}` : ringScaleX} mm</span>
									</div>
									<input
										type="range"
										id={`trait-set-${traitSetID}-ring-scale-x`}
										name="ringScaleX"
										aria-label="Scale Die Offset X"
										min="-40"
										max="40"
										step="1"
										value={ringScaleX}
										onChange={(e) => setRingScaleX(Number(e.target.value))}
									/>
								</div>

								<div className="slider-row">
									<div className="slider-header">
										<span>Offset Y</span>
										<span className="slider-val">{ringScaleY > 0 ? `+${ringScaleY}` : ringScaleY} mm</span>
									</div>
									<input
										type="range"
										id={`trait-set-${traitSetID}-ring-scale-y`}
										name="ringScaleY"
										aria-label="Scale Die Offset Y"
										min="-40"
										max="40"
										step="1"
										value={ringScaleY}
										onChange={(e) => setRingScaleY(Number(e.target.value))}
									/>
								</div>
							</div>

							<div className="slider-actions">
								<button
									type="button"
									className="btn-reset-ring"
									onClick={(e) => {
										e.stopPropagation();
										resetRingPlacement();
									}}
								>
									<Undo2 className="size-[1em]" aria-hidden="true" /> Reset to Defaults
								</button>
							</div>
						</div>
					</div>
				</>
			)}
		</>
	);
}

export default TraitSetEditorRing;
