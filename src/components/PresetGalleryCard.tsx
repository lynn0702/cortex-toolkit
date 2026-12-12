import { Lightbulb, Pencil, Plus, Trash2 } from 'lucide-react';
import { getRating, getView, type DiceConfig, type TraitSet, type ViewBag } from '@engine/model.ts';
import { characterCurioFunctions } from '@engine/functions.ts';
import { cn } from '@/lib/utils';

export interface PresetGalleryCardPreset {
	id: string;
	label: string;
	blurb?: string;
	preset?: Partial<TraitSet> | Record<string, unknown>;
}

export interface PresetGalleryCardProps {
	preset: PresetGalleryCardPreset;
	diceConfig?: DiceConfig | null;
	editable?: boolean;
	editLabel?: string;
	deletable?: boolean;
	deleteLabel?: string;
	onAdd?: () => void;
	onEdit?: () => void;
	onDelete?: () => void;
	className?: string;
}

type PreviewKind = 'ring' | 'divider' | 'pips' | 'pool' | 'track' | 'notes' | 'curiosity' | 'subtraits' | 'traits';

function resolvePreviewKind(preset: PresetGalleryCardPreset): PreviewKind {
	const raw = preset?.preset;
	const v: ViewBag = getView(raw) || ((raw as { view?: ViewBag } | undefined)?.view ?? {});
	const frame = v?.frame && typeof v.frame === 'object' ? v.frame : null;
	const border = v?.border;
	const parts = v?.parts && typeof v.parts === 'object' ? v.parts : null;
	const rating = getRating(raw);
	const body = v?.style?.body;

	if (frame?.array === 'ring' || frame?.array === 'arc' || body === 'portrait-ring') return 'ring';
	if (border === 'line' || (border && typeof border === 'object' && border.shape === 'line')) return 'divider';
	if (body === 'pips' || rating?.type === 'Pip') return 'pips';
	if (
		raw?.pool === true ||
		rating?.type === 'Dice' ||
		(parts?.rating as { ratingType?: string } | undefined)?.ratingType === 'Dice'
	) {
		return 'pool';
	}
	if (parts?.track || body === 'die-track') return 'track';
	if (v?.notesMarkdown === true) return 'notes';
	if (body === 'curiosity' || (raw && 'ref' in raw)) return 'curiosity';
	if (body === 'subtrait-columns') return 'subtraits';
	return 'traits';
}

function renderDieValue(size: number, filled: boolean): string {
	return characterCurioFunctions.renderDieGeometrySVG(size, filled);
}

export function PresetGalleryCard({
	preset,
	diceConfig: _diceConfig,
	editable = false,
	editLabel,
	deletable = false,
	deleteLabel,
	onAdd,
	onEdit,
	onDelete,
	className,
}: PresetGalleryCardProps) {
	const previewKind = resolvePreviewKind(preset);

	return (
		<div
			className={cn(
				'preset-gallery-card font-ui rounded-xl border border-border bg-card text-card-foreground shadow-2xs transition-all hover:border-ring/60 hover:shadow-sm',
				className,
			)}
		>
			<div className="preset-card-preview border-border bg-muted/40" data-preview-kind={previewKind} aria-hidden="true">
				{previewKind === 'ring' ? (
					<svg className="preset-preview-ring-svg" viewBox="0 0 64 44" width="64" height="44">
						<circle cx="32" cy="22" r="14" className="preview-ring-circle" />
						<circle cx="32" cy="6" r="3" className="preview-ring-node" />
						<circle cx="46" cy="14" r="3" className="preview-ring-node" />
						<circle cx="46" cy="30" r="3" className="preview-ring-node" />
						<circle cx="32" cy="38" r="3" className="preview-ring-node" />
						<circle cx="18" cy="30" r="3" className="preview-ring-node" />
						<circle cx="18" cy="14" r="3" className="preview-ring-node" />
					</svg>
				) : previewKind === 'divider' ? (
					<>
						<div className="preview-bar w-lg muted" />
						<div className="preview-divider-rule" />
						<div className="preview-bar w-md muted" />
					</>
				) : previewKind === 'pips' ? (
					<>
						<div className="preview-bar w-md" />
						<div className="preview-pip-row">
							<span className="preview-pip filled" />
							<span className="preview-pip filled" />
							<span className="preview-pip" />
							<span className="preview-pip" />
							<span className="preview-pip" />
						</div>
					</>
				) : previewKind === 'pool' ? (
					<>
						<div className="preview-bar w-md" />
						<div className="preview-die-row">
							<span className="preview-die-chip" dangerouslySetInnerHTML={{ __html: renderDieValue(8, true) }} />
							<span className="preview-die-chip" dangerouslySetInnerHTML={{ __html: renderDieValue(8, true) }} />
							<span className="preview-die-chip" dangerouslySetInnerHTML={{ __html: renderDieValue(6, true) }} />
						</div>
					</>
				) : previewKind === 'track' ? (
					<>
						<div className="preview-line-row">
							<div className="preview-bar w-lg" />
							<span className="preview-die-chip" dangerouslySetInnerHTML={{ __html: renderDieValue(8, true) }} />
						</div>
						<div className="preview-die-row">
							<span className="preview-die-chip muted" dangerouslySetInnerHTML={{ __html: renderDieValue(4, false) }} />
							<span className="preview-die-chip" dangerouslySetInnerHTML={{ __html: renderDieValue(6, true) }} />
							<span className="preview-die-chip muted" dangerouslySetInnerHTML={{ __html: renderDieValue(8, false) }} />
							<span
								className="preview-die-chip muted"
								dangerouslySetInnerHTML={{ __html: renderDieValue(10, false) }}
							/>
							<span
								className="preview-die-chip muted"
								dangerouslySetInnerHTML={{ __html: renderDieValue(12, false) }}
							/>
						</div>
					</>
				) : previewKind === 'notes' ? (
					<>
						<div className="preview-bar w-full" />
						<div className="preview-bar w-lg muted" />
						<div className="preview-bar w-md muted" />
					</>
				) : previewKind === 'curiosity' ? (
					<>
						<div className="preview-line-row">
							<span className="preview-badge-icon">
								<Lightbulb className="size-3.5" aria-hidden="true" />
							</span>
							<div className="preview-bar w-lg" />
						</div>
						<div className="preview-bar w-md muted" />
					</>
				) : previewKind === 'subtraits' ? (
					<div className="preview-split-row">
						<div className="preview-bar w-md" />
						<div className="preview-branch-col">
							<div className="preview-bar w-full muted" />
							<div className="preview-bar w-lg muted" />
						</div>
					</div>
				) : (
					<>
						<div className="preview-line-row">
							<div className="preview-bar w-lg" />
							<span className="preview-die-chip" dangerouslySetInnerHTML={{ __html: renderDieValue(8, true) }} />
						</div>
						<div className="preview-line-row">
							<div className="preview-bar w-md muted" />
							<span className="preview-die-chip muted" dangerouslySetInnerHTML={{ __html: renderDieValue(6, true) }} />
						</div>
					</>
				)}
			</div>
			{preset.blurb && <p className="preset-gallery-blurb text-muted-foreground">{preset.blurb}</p>}
			<button
				type="button"
				className="btn-preset-add preset-card-action rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				onClick={(e) => {
					e.stopPropagation();
					onAdd?.();
				}}
			>
				<Plus className="size-3.5 shrink-0" aria-hidden="true" />
				<span className="preset-gallery-name">{preset.label}</span>
			</button>
			{(editable || deletable) && (
				<div className="preset-card-overlay-actions">
					{editable && (
						<button
							type="button"
							className="btn-preset-edit rounded-md border border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							title={editLabel || 'Edit saved preset'}
							aria-label={editLabel || `Edit ${preset.label}`}
							onClick={(e) => {
								e.stopPropagation();
								onEdit?.();
							}}
						>
							<Pencil className="size-3.5" aria-hidden="true" />
						</button>
					)}
					{deletable && (
						<button
							type="button"
							className="btn-preset-delete rounded-md border border-border bg-card text-destructive shadow-2xs transition-colors hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							title={deleteLabel || 'Delete saved preset'}
							aria-label={deleteLabel || `Delete ${preset.label}`}
							onClick={(e) => {
								e.stopPropagation();
								onDelete?.();
							}}
						>
							<Trash2 className="size-3.5" aria-hidden="true" />
						</button>
					)}
				</div>
			)}
		</div>
	);
}

export default PresetGalleryCard;
