import {
	Columns2,
	Dices,
	Download,
	Landmark,
	LayoutGrid,
	Lightbulb,
	Link,
	PanelTop,
	Plus,
	Save,
	Settings,
	X,
} from 'lucide-react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { getCuriosityThumbnailUrl, type Character } from '@engine/model.ts';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface SessionNavProps {
	openCharacters: Character[];
	characterID: string | null;
	submode: string | null;
	playViewMode: string;
	isStudioPanelOpen?: boolean;
	studioPanelTab?: string;
	rollerCount?: number;
	isDesktopPillars?: boolean;
	onFocus?: (id: string) => void;
	onClose?: (id: string) => void;
	onAdd?: () => void;
	onSetPlayView?: (mode: string) => void;
	onToggleStudio?: (tab: 'properties' | 'roller' | 'json') => void;
	onSaveSession?: () => void;
	onTogglePillars?: () => void;
	onAddPlayCard?: () => void;
	onExportPack?: () => void;
	onSharePack?: () => void;
}

export function SessionNav({
	openCharacters,
	characterID,
	submode,
	playViewMode,
	isStudioPanelOpen,
	studioPanelTab,
	rollerCount,
	isDesktopPillars,
	onFocus,
	onClose,
	onAdd,
	onSetPlayView,
	onToggleStudio,
	onSaveSession,
	onTogglePillars,
	onAddPlayCard,
	onExportPack,
	onSharePack,
}: SessionNavProps) {
	if (openCharacters.length <= 1) return null;

	return (
		<div className="session-nav font-ui">
			<div className="session-nav-inner">
				{!isStudioPanelOpen && (
					<button
						type="button"
						className={cn(
							'sheet-bar-btn sheet-bar-properties rounded-md transition-colors',
							FOCUS_RING,
							isStudioPanelOpen && studioPanelTab === 'properties' && 'active',
						)}
						title="Properties"
						onClick={(e) => {
							e.stopPropagation();
							onToggleStudio?.('properties');
						}}
					>
						<Settings size={14} strokeWidth={2} aria-hidden="true" />
						<span className="sheet-bar-btn-label">Properties</span>
					</button>
				)}

				<div className="session-tabs">
					{openCharacters.map((c) => {
						const thumb = getCuriosityThumbnailUrl(c);
						const safeThumb = thumb ? characterCurioFunctions.safeImageUrl(thumb) : '';
						const isActive = c.id === characterID;
						return (
							<div key={c.id} className={cn('session-tab rounded-md transition-all', isActive && 'active')}>
								<button
									type="button"
									className={cn('session-tab-trigger rounded-l-md transition-colors', FOCUS_RING)}
									aria-current={isActive ? 'true' : undefined}
									title={`Switch to ${c.name || 'Curiosity'}`}
									onClick={(e) => {
										e.stopPropagation();
										onFocus?.(c.id);
									}}
								>
									{safeThumb ? (
										<img
											className="session-tab-avatar"
											src={safeThumb}
											alt=""
											width={22}
											height={22}
											loading="lazy"
											decoding="async"
										/>
									) : (
										<span className="session-tab-icon" aria-hidden="true">
											<Lightbulb size={14} strokeWidth={2} />
										</span>
									)}
									<span className="session-tab-name">{c.name || 'Unnamed'}</span>
								</button>
								<button
									type="button"
									className={cn('session-tab-close rounded-r-md transition-colors', FOCUS_RING)}
									aria-label={`Close ${c.name || 'Unnamed'} from session`}
									title="Close from session"
									onClick={(e) => {
										e.stopPropagation();
										onClose?.(c.id);
									}}
								>
									<X size={13} strokeWidth={2.2} aria-hidden="true" />
								</button>
							</div>
						);
					})}

					<button
						type="button"
						className={cn('btn-session-add rounded-md transition-colors', FOCUS_RING)}
						title="Open another curiosity alongside"
						onClick={(e) => {
							e.stopPropagation();
							onAdd?.();
						}}
					>
						<Plus size={14} strokeWidth={2.2} aria-hidden="true" /> <span>Open Curiosity</span>
					</button>
				</div>

				<div className="session-nav-right">
					{submode === 'play' && openCharacters.length > 1 && (
						<div className="session-view-controls">
							<div className="session-view-segmented rounded-lg p-0.5">
								<button
									type="button"
									className={cn('rounded-md transition-colors', FOCUS_RING, playViewMode === 'split' && 'active')}
									aria-pressed={playViewMode === 'split'}
									title="Side-by-side view (all open characters)"
									onClick={(e) => {
										e.stopPropagation();
										onSetPlayView?.('split');
									}}
								>
									<Columns2 size={14} strokeWidth={2} aria-hidden="true" /> Side-by-Side ({openCharacters.length})
								</button>
								<button
									type="button"
									className={cn('rounded-md transition-colors', FOCUS_RING, playViewMode === 'compact' && 'active')}
									aria-pressed={playViewMode === 'compact'}
									title="Compact table view (all open curiosities)"
									onClick={(e) => {
										e.stopPropagation();
										onSetPlayView?.('compact');
									}}
								>
									<LayoutGrid size={14} strokeWidth={2} aria-hidden="true" /> Compact
								</button>
								<button
									type="button"
									className={cn('rounded-md transition-colors', FOCUS_RING, playViewMode === 'tabs' && 'active')}
									aria-pressed={playViewMode === 'tabs'}
									title="Single sheet tabbed view"
									onClick={(e) => {
										e.stopPropagation();
										onSetPlayView?.('tabs');
									}}
								>
									<PanelTop size={14} strokeWidth={2} aria-hidden="true" /> Tabbed
								</button>
							</div>
						</div>
					)}

					{!isStudioPanelOpen && (
						<button
							type="button"
							className={cn(
								'sheet-bar-btn sheet-bar-roller rounded-md transition-colors',
								FOCUS_RING,
								isStudioPanelOpen && studioPanelTab === 'roller' && 'active',
							)}
							title="Dice Roller"
							onClick={(e) => {
								e.stopPropagation();
								onToggleStudio?.('roller');
							}}
						>
							<Dices size={14} strokeWidth={2} aria-hidden="true" />
							<span className="sheet-bar-btn-label">Roller</span>
							{Boolean(rollerCount && rollerCount > 0) && (
								<span className="sheet-bar-dice-count tabular-nums">{rollerCount}</span>
							)}
						</button>
					)}

					{submode === 'play' && (
						<button
							type="button"
							className={cn('sheet-bar-btn sheet-bar-add-card rounded-md transition-colors', FOCUS_RING)}
							title="Add set"
							aria-label="Add set"
							onClick={(e) => {
								e.stopPropagation();
								onAddPlayCard?.();
							}}
						>
							<Plus size={14} strokeWidth={2.2} aria-hidden="true" />
							<span className="sheet-bar-btn-label">Set</span>
						</button>
					)}

					{(submode === 'play' || submode === 'edit') && (
						<button
							type="button"
							className={cn(
								'sheet-bar-btn sheet-bar-pillars rounded-md transition-colors',
								FOCUS_RING,
								isDesktopPillars && 'active',
							)}
							title="Toggle Pillars deck view"
							onClick={(e) => {
								e.stopPropagation();
								onTogglePillars?.();
							}}
						>
							<Landmark size={14} strokeWidth={2} aria-hidden="true" />
							<span className="sheet-bar-btn-label">Pillars</span>
						</button>
					)}

					<button
						type="button"
						className={cn('sheet-bar-btn rounded-md transition-colors', FOCUS_RING)}
						title="Export open curiosities as a .bundle.curio.json pack"
						onClick={(e) => {
							e.stopPropagation();
							onExportPack?.();
						}}
					>
						<Download size={14} strokeWidth={2} aria-hidden="true" />
						<span className="sheet-bar-btn-label">Export Pack</span>
					</button>

					<button
						type="button"
						className={cn('sheet-bar-btn rounded-md transition-colors', FOCUS_RING)}
						title="Copy a share link for all open curiosities"
						onClick={(e) => {
							e.stopPropagation();
							onSharePack?.();
						}}
					>
						<Link size={14} strokeWidth={2} aria-hidden="true" />
						<span className="sheet-bar-btn-label">Share Pack</span>
					</button>

					{submode === 'play' && (
						<button
							type="button"
							className={cn('sheet-bar-btn sheet-bar-save rounded-md transition-colors', FOCUS_RING)}
							title="Save session"
							onClick={(e) => {
								e.stopPropagation();
								onSaveSession?.();
							}}
						>
							<Save size={14} strokeWidth={2} aria-hidden="true" />
							<span className="sheet-bar-btn-label">Save</span>
						</button>
					)}
				</div>
			</div>
		</div>
	);
}

export default SessionNav;
