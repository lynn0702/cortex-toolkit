import { Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ImageLayoutMode } from '@engine/model.ts';
import { useTraitSetEditor } from '@/hooks/useTraitSetEditor.tsx';
import { cn } from '@/lib/utils';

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

const LAYER_OPTIONS: ReadonlyArray<{ id: ImageLayoutMode; label: string }> = [
	{ id: 'overlay', label: 'Background' },
	{ id: 'above', label: 'Above' },
	{ id: 'below', label: 'Below' },
];

export function TraitSetEditorImage() {
	const {
		styleBody,
		imageURL,
		setImageURL,
		imageFileInputRef,
		uploadError,
		imageAlignment,
		setImageAlignment,
		imageZoom,
		setImageZoom,
		imageCaption,
		setImageCaption,
		imageLayout,
		setImageLayout,
		noun,
		addTraitInEditor,
		uploadImageStart,
		uploadImageProcess,
		removeImage,
		traitSetID,
	} = useTraitSetEditor();

	const [urlDraft, setUrlDraft] = useState(imageURL);
	useEffect(() => {
		setUrlDraft(imageURL);
	}, [imageURL]);

	if (styleBody !== 'image') {
		return null;
	}

	function commitImageUrl(raw: string) {
		if (raw !== imageURL) {
			setImageURL(raw);
		}
	}

	return (
		<>
			<div className="editor-field">
				<div className="name-heading-row editor-row-between mb-xs">
					<label htmlFor={`trait-set-${traitSetID}-image-url`} className="m-0">
						Illustration
					</label>
				</div>

				{imageURL && (
					<div className="image-set-preview mb-sm">
						<img src={imageURL} alt={imageCaption || 'Illustration preview'} className="editor-watermark-preview-img" />
					</div>
				)}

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
							<Upload className="size-[1em]" aria-hidden="true" /> {imageURL ? 'Replace' : 'Upload'}
						</span>
					</button>
					{imageURL && (
						<button
							type="button"
							className="editor-button editor-btn-danger-mini"
							onClick={(e) => {
								e.preventDefault();
								removeImage();
							}}
							title="Remove image"
						>
							<span>
								<Trash2 className="size-[1em]" aria-hidden="true" /> Remove
							</span>
						</button>
					)}
				</div>

				<input
					type="file"
					id={`trait-set-${traitSetID}-image-file`}
					name="imageFile"
					ref={imageFileInputRef}
					className="sr-only"
					onChange={uploadImageProcess}
					accept="image/*"
					aria-label="Upload image file"
				/>

				{uploadError && <div className="editor-upload-error">{uploadError}</div>}

				<input
					type="text"
					id={`trait-set-${traitSetID}-image-url`}
					name="imageURL"
					value={urlDraft}
					onChange={(e) => setUrlDraft(e.target.value)}
					onBlur={(e) => commitImageUrl(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							commitImageUrl(e.currentTarget.value);
						}
					}}
					placeholder="Image URL"
					autoCorrect="off"
					autoCapitalize="none"
					spellCheck={false}
				/>
			</div>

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
									aria-pressed={imageAlignment === pos}
									className={cn(imageAlignment === pos && 'active')}
									onClick={(e) => {
										e.stopPropagation();
										setImageAlignment(pos);
									}}
								/>
							))}
						</div>
					</div>
					<div className="editor-focus-zoom-slider">
						<div className="editor-row-between">
							<label htmlFor={`trait-set-${traitSetID}-image-zoom`} className="m-0">
								Zoom
							</label>
							<span className="slider-val">{Math.round((imageZoom ?? 1) * 100)}%</span>
						</div>
						<input
							type="range"
							id={`trait-set-${traitSetID}-image-zoom`}
							name="imageZoom"
							aria-label="Image Zoom"
							min="0.5"
							max="2"
							step="0.05"
							value={imageZoom ?? 1}
							onChange={(e) => setImageZoom(Number(e.target.value))}
						/>
					</div>
				</div>
			</div>

			<div className="editor-field">
				<label htmlFor={`trait-set-${traitSetID}-image-caption`}>Caption</label>
				<input
					type="text"
					id={`trait-set-${traitSetID}-image-caption`}
					name="imageCaption"
					value={imageCaption}
					onChange={(e) => setImageCaption(e.target.value)}
					placeholder="Optional caption"
				/>
			</div>

			<div className="editor-field">
				<div className="editor-label">Layer</div>
				<div className="editor-button-group mb-sm">
					{LAYER_OPTIONS.map((opt) => (
						<button
							key={opt.id}
							type="button"
							className={cn('editor-group-btn', imageLayout === opt.id && 'active')}
							aria-pressed={imageLayout === opt.id}
							onClick={(e) => {
								e.stopPropagation();
								setImageLayout(opt.id);
							}}
						>
							{opt.label}
						</button>
					))}
				</div>
				<button
					type="button"
					className="editor-button w-full"
					onClick={(e) => {
						e.stopPropagation();
						addTraitInEditor();
					}}
				>
					<span>
						<Plus className="size-[1em]" aria-hidden="true" /> {noun && noun.length ? noun : 'Trait'}
					</span>
				</button>
			</div>
		</>
	);
}

export default TraitSetEditorImage;
