import { HardDrive, HelpCircle, Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface AppFooterProps {
	mode: string;
	year: number;
	showPlotPoints?: boolean;
	plotPoints?: number;
	plotPointsLabel?: string;
	sheetZoom?: number;
	onChangeSheetZoom?: (zoom: number) => void;
	onNavigate?: (mode: string, submode: string | null) => void;
	onAdjustPlotPoints?: (delta: number) => void;
	onOpenStorageHub?: () => void;
	vaultBadgeText?: string | null;
	vaultConnected?: boolean;
}

const FOOTER_ZOOM_STEPS = [0.8, 0.9, 1, 1.1] as const;

export function AppFooter({
	mode,
	year: _year,
	showPlotPoints,
	plotPoints,
	plotPointsLabel,
	sheetZoom = 1,
	onChangeSheetZoom,
	onNavigate,
	onAdjustPlotPoints,
	onOpenStorageHub,
	vaultBadgeText,
	vaultConnected,
}: AppFooterProps) {
	const currentPP = plotPoints ?? 0;
	const zoomIdx = Math.max(
		0,
		FOOTER_ZOOM_STEPS.findIndex((lvl) => Math.abs(lvl - sheetZoom) < 0.01),
	);
	const canZoomOut = zoomIdx > 0;
	const canZoomIn = zoomIdx < FOOTER_ZOOM_STEPS.length - 1;

	return (
		<footer
			className={cn('footer font-ui border-t border-border/80 transition-colors', `footer-mode-${mode || 'roster'}`)}
		>
			<div className="footer-inner">
				<div className="footer-left">
					{showPlotPoints && (
						<div
							className="character-pp-badge footer-pp-badge inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-foreground shadow-xs transition-colors"
							onClick={(e) => e.stopPropagation()}
						>
							<span className="pp-badge-label text-trim text-xs font-extrabold tracking-wider uppercase">
								{plotPointsLabel || 'PP'}
							</span>
							<button
								type="button"
								className={cn(
									'btn-pp-step inline-flex size-6 items-center justify-center rounded-full border border-border bg-muted text-foreground transition-colors hover:bg-primary hover:text-primary-foreground hover:border-primary disabled:opacity-35',
									FOCUS_RING,
								)}
								disabled={currentPP <= 0}
								title="Spend Plot Point"
								aria-label="Spend Plot Point"
								onClick={(e) => {
									e.stopPropagation();
									onAdjustPlotPoints?.(-1);
								}}
							>
								<Minus className="size-3.5" aria-hidden="true" />
							</button>
							<span className="pp-count min-w-5 text-center text-sm font-extrabold tabular-nums text-foreground">
								{currentPP}
							</span>
							<button
								type="button"
								className={cn(
									'btn-pp-step inline-flex size-6 items-center justify-center rounded-full border border-border bg-muted text-foreground transition-colors hover:bg-primary hover:text-primary-foreground hover:border-primary',
									FOCUS_RING,
								)}
								title="Gain Plot Point"
								aria-label="Gain Plot Point"
								onClick={(e) => {
									e.stopPropagation();
									onAdjustPlotPoints?.(1);
								}}
							>
								<Plus className="size-3.5" aria-hidden="true" />
							</button>
						</div>
					)}
					<div className="footer-colophon">
						<a
							href="#/about"
							className={cn('rounded-md transition-opacity hover:opacity-85', FOCUS_RING)}
							onClick={(e) => {
								e.preventDefault();
								onNavigate?.('about', null);
							}}
						>
							<img src="images/favicon.ico" alt="Character Curio" width={32} height={32} decoding="async" />
						</a>
					</div>
				</div>

				<nav className="footer-nav" aria-label="App navigation">
					<ul>
						{onChangeSheetZoom && (
							<li className="footer-zoom-item">
								<div className="footer-zoom-control" role="group" aria-label="Sheet zoom">
									<button
										type="button"
										className={cn('footer-zoom-btn', FOCUS_RING)}
										disabled={!canZoomOut}
										title="Zoom out"
										aria-label="Zoom out"
										onClick={(e) => {
											e.stopPropagation();
											if (canZoomOut) onChangeSheetZoom(FOOTER_ZOOM_STEPS[zoomIdx - 1]);
										}}
									>
										<Minus className="size-3" aria-hidden="true" />
									</button>
									<button
										type="button"
										className={cn('footer-zoom-readout', FOCUS_RING)}
										title="Reset zoom to 100%"
										aria-label={`Sheet zoom ${Math.round(sheetZoom * 100)}%, reset to 100%`}
										onClick={(e) => {
											e.stopPropagation();
											onChangeSheetZoom(1);
										}}
									>
										{Math.round(sheetZoom * 100)}%
									</button>
									<button
										type="button"
										className={cn('footer-zoom-btn', FOCUS_RING)}
										disabled={!canZoomIn}
										title="Zoom in"
										aria-label="Zoom in"
										onClick={(e) => {
											e.stopPropagation();
											if (canZoomIn) onChangeSheetZoom(FOOTER_ZOOM_STEPS[zoomIdx + 1]);
										}}
									>
										<Plus className="size-3" aria-hidden="true" />
									</button>
								</div>
							</li>
						)}
						{onOpenStorageHub && (
							<li>
								<button
									type="button"
									className={cn('footer-storage-btn transition-colors', FOCUS_RING)}
									data-connected={vaultConnected ? 'true' : undefined}
									title="Data & Storage"
									aria-label={vaultBadgeText ? `Storage: ${vaultBadgeText}` : 'Storage'}
									onClick={(e) => {
										e.stopPropagation();
										onOpenStorageHub();
									}}
								>
									<HardDrive className="size-3.5" aria-hidden="true" />
									<span>{vaultBadgeText || 'Storage'}</span>
								</button>
							</li>
						)}
						<li className={cn(mode === 'about' && 'active')}>
							<button
								type="button"
								className={cn('nav-item-btn rounded-t-md transition-colors hover:text-foreground', FOCUS_RING)}
								aria-label="About"
								aria-current={mode === 'about' ? 'page' : undefined}
								onClick={(e) => {
									e.stopPropagation();
									onNavigate?.('about', null);
								}}
							>
								<span className="nav-icon inline-flex items-center">
									<HelpCircle className="size-4.5" aria-hidden="true" />
								</span>
							</button>
						</li>
					</ul>
				</nav>
			</div>
		</footer>
	);
}

export default AppFooter;
