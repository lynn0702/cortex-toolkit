import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { TraitSet } from '@engine/model.ts';
import { resolveBorder, resolveFrame, buildBlockPath, buildPortraitFramePath } from '@engine/frame-geometry.ts';
import { resolveFrameColorPresentation } from '@engine/color-palette.ts';
import { cn } from '@/lib/utils';

export interface TraitSetFrameProps {
	traitSet: TraitSet | Record<string, unknown> | null | undefined;
	headerMode?: string;
	hasHeader?: boolean;
	mode?: 'auto' | 'border' | 'portrait';
	width?: number;
	height?: number;
	headerWidth?: number;
	headerHeight?: number;
	className?: string;
}

export function TraitSetFrame({
	traitSet,
	headerMode = 'top',
	hasHeader = true,
	mode = 'auto',
	width,
	height,
	headerWidth,
	headerHeight,
	className,
}: TraitSetFrameProps) {
	const svgElRef = useRef<SVGSVGElement | null>(null);
	const [w, setW] = useState(100);
	const [h, setH] = useState(100);
	const [observedHeaderW, setObservedHeaderW] = useState(30.4);
	const [observedHeaderH, setObservedHeaderH] = useState(24);

	const updateSize = useCallback(() => {
		const el = svgElRef.current;
		if (!el) return;
		const host = el.parentElement;
		if (host) {
			const nextW = host.offsetWidth || host.clientWidth;
			const nextH = host.offsetHeight || host.clientHeight;
			if (nextW > 0) setW(nextW);
			if (nextH > 0) setH(nextH);

			const headerEl = host.querySelector(':scope > .trait-set-header') as HTMLElement | null;
			if (headerEl) {
				const hw = headerEl.offsetWidth || headerEl.clientWidth;
				const hh = headerEl.offsetHeight || headerEl.clientHeight;
				if (hw > 0) setObservedHeaderW(hw);
				if (hh > 0) setObservedHeaderH(hh);
			}
		}
	}, []);

	useLayoutEffect(() => {
		updateSize();
	}, [updateSize, traitSet, headerMode, hasHeader, mode]);

	useEffect(() => {
		const host = svgElRef.current?.parentElement;
		if (!host || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(updateSize);
		observer.observe(host);
		return () => {
			observer.disconnect();
		};
	}, [updateSize]);

	const effectiveW = typeof width === 'number' && width > 0 ? width : w;
	const effectiveH = typeof height === 'number' && height > 0 ? height : h;
	const effectiveHeaderW = typeof headerWidth === 'number' && headerWidth > 0 ? headerWidth : observedHeaderW;
	const effectiveHeaderH = typeof headerHeight === 'number' && headerHeight > 0 ? headerHeight : observedHeaderH;

	const resolvedBorder = useMemo(() => resolveBorder(traitSet), [traitSet]);
	const resolvedFrame = useMemo(() => resolveFrame(traitSet), [traitSet]);

	const renderKind = useMemo<'block' | 'line' | 'portrait' | 'none'>(() => {
		const b = resolvedBorder;
		const f = resolvedFrame;
		if (mode === 'border') {
			if (b.shape === 'block') return 'block';
			if (b.shape === 'line') return 'line';
			return 'none';
		}
		if (mode === 'portrait') {
			return f && f.portraitShape !== 'none' ? 'portrait' : 'none';
		}
		if (b.shape === 'block' && b.explicit) return 'block';
		if (b.shape === 'line') return 'line';
		if (f && f.portraitShape !== 'none') return 'portrait';
		return 'none';
	}, [mode, resolvedBorder, resolvedFrame]);

	const shapeClass = useMemo(() => {
		if (renderKind === 'block') return 'frame-block-svg';
		if (renderKind === 'line') return 'frame-line-svg';
		if (renderKind === 'portrait' && resolvedFrame) {
			return `frame-radial-svg frame-${resolvedFrame.portraitShape}-svg`;
		}
		return '';
	}, [renderKind, resolvedFrame]);

	const activeColorPresentation = useMemo(() => {
		const rawColor =
			renderKind === 'block' || renderKind === 'line' ? resolvedBorder.color : resolvedFrame?.color || 'primary';
		return resolveFrameColorPresentation(rawColor);
	}, [renderKind, resolvedBorder.color, resolvedFrame?.color]);

	const frameColorClass = activeColorPresentation.className;

	useEffect(() => {
		if (renderKind !== 'none' && activeColorPresentation.unknownToken) {
			console.warn(
				`[TraitSetFrame] Unknown frame color token "${activeColorPresentation.unknownToken}", falling back to primary`,
			);
		}
	}, [renderKind, activeColorPresentation]);

	const frameStrokeStyle = useMemo<CSSProperties>(() => {
		const isBorder = renderKind === 'block' || renderKind === 'line';
		const strokeWidth = isBorder ? resolvedBorder.stroke : resolvedFrame?.stroke || '2px';
		const dash = isBorder ? resolvedBorder.dash : resolvedFrame?.dash;
		const styles: Record<string, string> = {
			'--frame-stroke-width': strokeWidth,
			'--frame-stroke-dash': dash || 'none',
		};
		if (activeColorPresentation.customColor) {
			styles['--frame-color'] = activeColorPresentation.customColor;
		}
		return styles as CSSProperties;
	}, [
		renderKind,
		resolvedBorder.stroke,
		resolvedBorder.dash,
		resolvedFrame?.stroke,
		resolvedFrame?.dash,
		activeColorPresentation.customColor,
	]);

	const viewBoxString = useMemo(() => {
		if (renderKind === 'line') return `0 0 ${effectiveW} 12`;
		if (renderKind === 'block') return `0 0 ${effectiveW} ${effectiveH}`;
		return '0 0 100 100';
	}, [renderKind, effectiveW, effectiveH]);

	const perimeterPath = useMemo(() => {
		if (renderKind === 'line') {
			return `M 0,6 L ${effectiveW},6`;
		}
		if (renderKind === 'block') {
			return buildBlockPath(resolvedBorder.corner, effectiveW, effectiveH);
		}
		if (renderKind === 'portrait' && resolvedFrame) {
			return buildPortraitFramePath(resolvedFrame.portraitShape, resolvedFrame.span);
		}
		return '';
	}, [renderKind, effectiveW, effectiveH, resolvedBorder.corner, resolvedFrame]);

	const perimeterStyle = useMemo<CSSProperties | undefined>(() => {
		if (renderKind === 'block') {
			return resolvedBorder.tint ? { fill: resolvedBorder.tint } : undefined;
		}
		return { fill: 'none' };
	}, [renderKind, resolvedBorder.tint]);

	const spinePath = useMemo(() => {
		if (renderKind !== 'block') return '';
		if (!hasHeader || headerMode === 'none') return '';
		const ew = effectiveW;
		const eh = effectiveH;
		if (headerMode === 'sidebar') {
			const hw = Math.max(8, Math.min(ew - 8, effectiveHeaderW));
			return `M ${hw},1 L ${hw},${eh - 1}`;
		}
		const hh = Math.max(8, Math.min(eh - 8, effectiveHeaderH));
		if (headerMode === 'bottom') {
			const y = eh - hh;
			return `M 1,${y} L ${ew - 1},${y}`;
		}
		return `M 1,${hh} L ${ew - 1},${hh}`;
	}, [renderKind, hasHeader, headerMode, effectiveW, effectiveH, effectiveHeaderW, effectiveHeaderH]);

	return (
		<svg
			ref={svgElRef}
			className={cn('trait-set-frame-svg', shapeClass, frameColorClass, className)}
			style={frameStrokeStyle}
			aria-hidden="true"
			focusable="false"
			viewBox={viewBoxString}
			preserveAspectRatio="none"
		>
			<path
				className="frame-perimeter-path"
				d={perimeterPath}
				style={perimeterStyle}
				vectorEffect="non-scaling-stroke"
			/>
			{spinePath && <path className="frame-spine-path" d={spinePath} fill="none" vectorEffect="non-scaling-stroke" />}
		</svg>
	);
}

export default TraitSetFrame;
