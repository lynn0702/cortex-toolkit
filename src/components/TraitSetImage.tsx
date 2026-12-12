import { Image } from 'lucide-react';
import type { CSSProperties } from 'react';
import { getView } from '@engine/model.ts';
import { useTraitSet } from '@/hooks/useTraitSet.tsx';
import { TraitSetList } from './TraitSetList.tsx';
import { cn } from '@/lib/utils';

export function TraitSetImage() {
	const { traitSet, s, submode, selectElement, getImageSetContainerStyle, getImageSetGraphicStyle } = useTraitSet();

	if (getView(traitSet)?.style?.body !== 'image') {
		return null;
	}

	const view = getView(traitSet);
	const effectiveUrl = view?.imageConfig?.url || '';
	const effectiveAlignment = view?.imageConfig?.alignment || 'center';
	const alignmentClass =
		typeof effectiveAlignment === 'string' && /^(top|center|bottom)(-(left|center|right))?$/.test(effectiveAlignment)
			? `portrait-alignment-${effectiveAlignment}`
			: undefined;

	const effectiveCaption = view?.imageConfig?.caption ?? '';
	const isCaptionShown = Boolean(effectiveCaption);
	const effectiveLayout = view?.imageConfig?.layout || 'overlay';

	const p = view?.parts;
	const hasActiveParts = Boolean(p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).length > 0);
	const showTraitLayer =
		Boolean(traitSet?.traits?.length) || Number(view?.reservedSlots) > 0 || (hasActiveParts && submode === 'edit');

	function onSurfaceClick() {
		if (submode === 'edit') {
			selectElement(['traitSet', s]);
		}
	}

	return (
		<div className={cn('trait-image-body', `image-layout-${effectiveLayout}`)}>
			{effectiveLayout === 'below' && showTraitLayer && (
				<div className="image-set-traits">
					<TraitSetList />
				</div>
			)}
			<div
				className={cn(
					'image-set-container',
					Boolean(effectiveUrl) && 'has-image',
					effectiveLayout === 'overlay' && showTraitLayer && 'has-overlay-traits',
				)}
				style={getImageSetContainerStyle(traitSet) as CSSProperties}
			>
				<div
					className="image-set-surface"
					role={submode === 'edit' ? 'button' : undefined}
					tabIndex={submode === 'edit' ? 0 : undefined}
					aria-label={submode === 'edit' ? 'Edit image settings' : undefined}
					title={submode === 'edit' ? 'Click to edit image settings' : undefined}
					onClick={(e) => {
						e.stopPropagation();
						onSurfaceClick();
					}}
					onKeyDown={(e) => {
						if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
							e.preventDefault();
							onSurfaceClick();
						}
					}}
				>
					{effectiveUrl ? (
						<div
							className={cn('image-set-graphic', alignmentClass)}
							style={getImageSetGraphicStyle(traitSet) as CSSProperties}
						/>
					) : (
						<div className="image-set-placeholder">
							<Image className="size-[2.2rem]" aria-hidden="true" />
							<span>Click to add illustration or image</span>
						</div>
					)}
				</div>
				{effectiveLayout === 'overlay' && showTraitLayer && (
					<div className="image-set-overlay-traits">
						<TraitSetList />
					</div>
				)}
				{isCaptionShown && <div className="image-set-caption">{effectiveCaption}</div>}
			</div>
			{effectiveLayout === 'above' && showTraitLayer && (
				<div className="image-set-traits">
					<TraitSetList />
				</div>
			)}
		</div>
	);
}

export default TraitSetImage;
