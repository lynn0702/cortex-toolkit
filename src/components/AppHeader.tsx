import { useCallback, useEffect, useRef, useState } from 'react';
import {
	ChevronDown,
	Dices,
	Download,
	ExternalLink,
	HelpCircle,
	Moon,
	Pencil,
	Plus,
	Printer,
	Redo2,
	Save,
	Search,
	Settings,
	Sun,
	Undo2,
	Users,
	X,
} from 'lucide-react';
import type { Character } from '@engine/model.ts';
import { badgeVariants } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface AppHeaderProps {
	mode: string;
	submode: string | null;
	hasCharacter: boolean;
	canPlay?: boolean;
	canUndo: boolean;
	canRedo: boolean;
	isDarkMode?: boolean;
	openCharacters?: Character[];
	characterID?: string | null;
	activeCharacterName?: string;
	sessionDirty?: boolean;
	drawerState?: 'staged' | 'split' | 'full';
	isStudioOpen?: boolean;
	onNavigate?: (mode: string, submode: string | null) => void;
	onUndo?: () => void;
	onRedo?: () => void;
	onToggleTheme?: () => void;
	onToggleStudio?: () => void;
	onOpenPalette?: () => void;
	onFocusCharacter?: (id: string) => void;
	onCloseCharacter?: (id: string) => void;
	onAddCharacter?: () => void;
	onSaveSession?: () => void;
	onOpenSheetProperties?: () => void;
	onExportCharacter?: () => void;
}

const SUPPORTS_NATIVE_POPOVER =
	typeof HTMLElement !== 'undefined' && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'popover');

export function AppHeader({
	mode,
	submode,
	hasCharacter,
	canPlay,
	canUndo,
	canRedo,
	isDarkMode,
	openCharacters,
	characterID,
	activeCharacterName,
	sessionDirty,
	drawerState,
	isStudioOpen,
	onNavigate,
	onUndo,
	onRedo,
	onToggleTheme,
	onToggleStudio,
	onOpenPalette,
	onFocusCharacter,
	onCloseCharacter,
	onAddCharacter,
	onSaveSession,
	onOpenSheetProperties,
	onExportCharacter,
}: AppHeaderProps) {
	const sheetTriggerRef = useRef<HTMLButtonElement | null>(null);
	const sheetPopoverRef = useRef<HTMLDivElement | null>(null);
	const [isFallbackPopoverOpen, setIsFallbackPopoverOpen] = useState(false);

	const closeSheetPopover = useCallback(() => {
		setIsFallbackPopoverOpen(false);
		const el = sheetPopoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
		if (el && typeof el.hidePopover === 'function') {
			try {
				el.hidePopover();
			} catch {
				// Ignore if popover is not open
			}
		}
	}, []);

	function handleSheetTriggerClick() {
		if (!SUPPORTS_NATIVE_POPOVER) {
			setIsFallbackPopoverOpen((prev) => !prev);
		}
	}

	function runAction(fn?: () => void) {
		closeSheetPopover();
		fn?.();
	}

	function handleSelectCharacter(id: string) {
		closeSheetPopover();
		onFocusCharacter?.(id);
	}

	useEffect(() => {
		if (!isFallbackPopoverOpen || typeof document === 'undefined') return;
		function onFallbackKeydown(e: KeyboardEvent) {
			if (e.key === 'Escape') {
				setIsFallbackPopoverOpen(false);
				sheetTriggerRef.current?.focus();
			}
		}
		function onFallbackPointerDown(e: Event) {
			const target = e.target as Node | null;
			if (!target) return;
			if (sheetPopoverRef.current?.contains(target) || sheetTriggerRef.current?.contains(target)) return;
			setIsFallbackPopoverOpen(false);
		}
		document.addEventListener('keydown', onFallbackKeydown);
		document.addEventListener('pointerdown', onFallbackPointerDown);
		return () => {
			document.removeEventListener('keydown', onFallbackKeydown);
			document.removeEventListener('pointerdown', onFallbackPointerDown);
		};
	}, [isFallbackPopoverOpen]);

	const playDisabled = canPlay !== undefined ? !canPlay : !hasCharacter;
	const displayName = activeCharacterName || 'Unnamed';

	return (
		<header
			className="header font-ui border-b border-border/80 shadow-xs"
			data-mode={mode}
			data-submode={submode || ''}
			data-drawer-state={drawerState || 'staged'}
		>
			<div className="header-inner">
				<nav className="nav-mode" aria-label="Sheet view">
					<ul>
						<li className={cn('nav-item-roster text-foreground', mode === 'roster' && 'active')}>
							<button
								type="button"
								className={cn('nav-item-btn rounded-t-md hover:bg-accent/50 hover:text-foreground', FOCUS_RING)}
								aria-current={mode === 'roster' ? 'page' : undefined}
								aria-label="Roster"
								onClick={(e) => {
									e.stopPropagation();
									onNavigate?.('roster', null);
								}}
							>
								<span className="nav-icon inline-flex items-center">
									<Users className="size-4" aria-hidden="true" />
								</span>
							</button>
						</li>
						<li
							className={cn(
								'nav-item-create text-foreground',
								mode === 'character' && submode === 'edit' && 'active',
								!hasCharacter && 'disabled',
							)}
						>
							<button
								type="button"
								className={cn('nav-item-btn rounded-t-md hover:bg-accent/50 hover:text-foreground', FOCUS_RING)}
								disabled={!hasCharacter}
								aria-current={mode === 'character' && submode === 'edit' ? 'page' : undefined}
								aria-label="Create"
								onClick={(e) => {
									e.stopPropagation();
									onNavigate?.('character', 'edit');
								}}
							>
								<span className="nav-icon inline-flex items-center">
									<Pencil className="size-4" aria-hidden="true" />
								</span>
								<span className="nav-label">Create</span>
							</button>
						</li>
						<li
							className={cn(
								'nav-item-play text-foreground',
								mode === 'character' && submode === 'play' && 'active',
								playDisabled && 'disabled',
							)}
						>
							<button
								type="button"
								className={cn('nav-item-btn rounded-t-md hover:bg-accent/50 hover:text-foreground', FOCUS_RING)}
								disabled={playDisabled}
								aria-current={mode === 'character' && submode === 'play' ? 'page' : undefined}
								aria-label="Play"
								onClick={(e) => {
									e.stopPropagation();
									onNavigate?.('character', 'play');
								}}
							>
								<span className="nav-icon inline-flex items-center">
									<Dices className="size-4" aria-hidden="true" />
								</span>
								<span className="nav-label">Play</span>
							</button>
						</li>
						<li
							className={cn(
								'nav-item-print text-foreground',
								mode === 'character' && submode === 'print' && 'active',
								!hasCharacter && 'disabled',
							)}
						>
							<button
								type="button"
								className={cn('nav-item-btn rounded-t-md hover:bg-accent/50 hover:text-foreground', FOCUS_RING)}
								disabled={!hasCharacter}
								aria-current={mode === 'character' && submode === 'print' ? 'page' : undefined}
								aria-label="Print"
								onClick={(e) => {
									e.stopPropagation();
									onNavigate?.('character', 'print');
								}}
							>
								<span className="nav-icon inline-flex items-center">
									<Printer className="size-4" aria-hidden="true" />
								</span>
								<span className="nav-label">Print</span>
							</button>
						</li>
						{mode === 'character' && submode === 'edit' && (
							<>
								<li className={cn('nav-item-history text-foreground', !canUndo && 'disabled')}>
									<button
										type="button"
										className={cn('nav-item-btn rounded-t-md hover:bg-accent/50 hover:text-foreground', FOCUS_RING)}
										disabled={!canUndo}
										aria-label="Undo"
										title="Undo (Ctrl+Z)"
										onClick={(e) => {
											e.stopPropagation();
											onUndo?.();
										}}
									>
										<span className="nav-icon inline-flex items-center">
											<Undo2 className="size-4" aria-hidden="true" />
										</span>
										<span className="nav-label">Undo</span>
									</button>
								</li>
								<li className={cn('nav-item-history text-foreground', !canRedo && 'disabled')}>
									<button
										type="button"
										className={cn('nav-item-btn rounded-t-md hover:bg-accent/50 hover:text-foreground', FOCUS_RING)}
										disabled={!canRedo}
										aria-label="Redo"
										title="Redo (Ctrl+Y)"
										onClick={(e) => {
											e.stopPropagation();
											onRedo?.();
										}}
									>
										<span className="nav-icon inline-flex items-center">
											<Redo2 className="size-4" aria-hidden="true" />
										</span>
										<span className="nav-label">Redo</span>
									</button>
								</li>
							</>
						)}
					</ul>
				</nav>

				{mode === 'character' && hasCharacter && (
					<div className="mobile-sheet-switcher">
						<button
							ref={sheetTriggerRef}
							type="button"
							className={cn(
								'mobile-sheet-trigger rounded-full border border-border bg-card text-foreground shadow-2xs hover:bg-accent',
								FOCUS_RING,
							)}
							popoverTarget={SUPPORTS_NATIVE_POPOVER ? 'mobile-sheet-menu' : undefined}
							aria-label={`${displayName} sheet actions`}
							onClick={handleSheetTriggerClick}
						>
							<span className="mobile-sheet-trigger-name">{displayName}</span>
							{sessionDirty && <span className="mobile-sheet-dirty-dot" aria-hidden="true" />}
							<ChevronDown className="mobile-sheet-chevron size-3.5 text-muted-foreground" aria-hidden="true" />
						</button>
						<div
							id="mobile-sheet-menu"
							ref={sheetPopoverRef}
							popover={SUPPORTS_NATIVE_POPOVER ? 'auto' : undefined}
							className={cn(
								'mobile-sheet-popover rounded-xl border border-border bg-popover text-popover-foreground shadow-xl',
								isFallbackPopoverOpen && 'is-popover-fallback-open',
							)}
							aria-label="Sheet actions"
						>
							<div className="mobile-sheet-popover-body">
								{openCharacters && openCharacters.length > 0 && (
									<div className="mobile-sheet-list">
										{openCharacters.map((c) => (
											<div key={c.id} className="mobile-sheet-row">
												<button
													type="button"
													className={cn(
														'mobile-sheet-item rounded-md text-foreground transition-colors',
														c.id === characterID
															? 'active border-[var(--color-interactive)] bg-[color-mix(in_oklab,var(--color-interactive)_14%,transparent)]'
															: 'hover:bg-accent hover:text-accent-foreground',
														FOCUS_RING,
													)}
													aria-current={c.id === characterID ? 'true' : undefined}
													onClick={() => handleSelectCharacter(c.id)}
												>
													<span className="mobile-sheet-item-name">{c.name || 'Unnamed'}</span>
												</button>
												{openCharacters.length > 1 && (
													<button
														type="button"
														className={cn(
															'mobile-sheet-item-close rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
															FOCUS_RING,
														)}
														aria-label={`Close ${c.name || 'Unnamed'} from session`}
														onClick={(e) => {
															e.stopPropagation();
															runAction(() => onCloseCharacter?.(c.id));
														}}
													>
														<X className="size-3.5" aria-hidden="true" />
													</button>
												)}
											</div>
										))}
									</div>
								)}

								<button
									type="button"
									className={cn(
										'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
										FOCUS_RING,
									)}
									onClick={() => runAction(onAddCharacter)}
								>
									<Plus className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
									<span>Open Sheet</span>
								</button>

								<Separator className="mobile-sheet-sep my-1" />

								{submode === 'play' && (
									<button
										type="button"
										className={cn(
											'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
											FOCUS_RING,
										)}
										onClick={() => runAction(onSaveSession)}
									>
										<Save className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
										<span>Save</span>
										{sessionDirty && (
											<span
												className={cn(badgeVariants({ variant: 'interactive' }), 'mobile-sheet-dirty-pill text-xs')}
											>
												Unsaved
											</span>
										)}
									</button>
								)}

								{submode === 'edit' && (
									<>
										<button
											type="button"
											className={cn(
												'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
												FOCUS_RING,
											)}
											onClick={() => runAction(onOpenSheetProperties)}
										>
											<Settings className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
											<span>Sheet Settings</span>
										</button>
										<button
											type="button"
											className={cn(
												'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
												FOCUS_RING,
											)}
											disabled={!canUndo}
											onClick={() => runAction(onUndo)}
										>
											<Undo2 className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
											<span>Undo</span>
										</button>
										<button
											type="button"
											className={cn(
												'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
												FOCUS_RING,
											)}
											disabled={!canRedo}
											onClick={() => runAction(onRedo)}
										>
											<Redo2 className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
											<span>Redo</span>
										</button>
									</>
								)}

								<button
									type="button"
									className={cn(
										'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
										FOCUS_RING,
									)}
									aria-label="Print"
									onClick={() => runAction(() => onNavigate?.('character', 'print'))}
								>
									<Printer className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
									<span>Print</span>
								</button>

								<button
									type="button"
									className={cn(
										'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
										FOCUS_RING,
									)}
									onClick={() => runAction(onExportCharacter)}
								>
									<Download className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
									<span>Export JSON</span>
								</button>

								<button
									type="button"
									className={cn(
										'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
										FOCUS_RING,
									)}
									aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
									onClick={() => runAction(onToggleTheme)}
								>
									{isDarkMode ? (
										<Sun className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
									) : (
										<Moon className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
									)}
									<span>{isDarkMode ? 'Light Mode' : 'Dark Mode'}</span>
								</button>

								<button
									type="button"
									className={cn(
										'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
										FOCUS_RING,
									)}
									aria-label="About"
									onClick={() => runAction(() => onNavigate?.('about', null))}
								>
									<HelpCircle className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
									<span>About</span>
								</button>

								<a
									className={cn(
										'mobile-sheet-action-btn rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
										FOCUS_RING,
									)}
									href="https://github.com/lynn0702/cortex-toolkit"
									target="_blank"
									rel="noopener noreferrer"
									onClick={closeSheetPopover}
								>
									<ExternalLink className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
									<span>GitHub</span>
								</a>
							</div>
						</div>
					</div>
				)}

				<div className="header-actions">
					<Separator orientation="vertical" className="hidden h-5 md:block" />
					{mode === 'character' && (submode === 'edit' || submode === 'play') && (
						<button
							type="button"
							className={cn(
								'header-btn-studio shadow-2xs transition-colors',
								isStudioOpen
									? 'active border-[var(--color-interactive)] bg-[color-mix(in_oklab,var(--color-interactive)_72%,black)] text-white hover:bg-[color-mix(in_oklab,var(--color-interactive)_82%,black)]'
									: 'border-border bg-card text-foreground hover:bg-accent',
								FOCUS_RING,
							)}
							aria-pressed={Boolean(isStudioOpen)}
							aria-label={submode === 'play' ? 'Toggle Dice Roller' : 'Toggle Properties'}
							title={submode === 'play' ? 'Dice Roller' : 'Properties'}
							onClick={(e) => {
								e.stopPropagation();
								onToggleStudio?.();
							}}
						>
							{submode === 'play' ? (
								<Dices className="size-4" aria-hidden="true" />
							) : (
								<Settings className="size-4" aria-hidden="true" />
							)}
						</button>
					)}
					<button
						type="button"
						className={cn(
							'header-btn-search border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent md:w-auto md:gap-1.5 md:rounded-lg md:px-2.5',
							FOCUS_RING,
						)}
						aria-label="Quick search, Ctrl+K"
						title="Quick search (Ctrl+K)"
						onClick={(e) => {
							e.stopPropagation();
							onOpenPalette?.();
						}}
					>
						<Search className="size-3.5 shrink-0" aria-hidden="true" />
						<kbd
							aria-hidden="true"
							className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-xs font-semibold leading-none text-foreground md:inline-flex"
						>
							Ctrl+K
						</kbd>
					</button>
					<button
						type="button"
						className={cn(
							'header-btn-theme border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent',
							FOCUS_RING,
						)}
						aria-pressed={Boolean(isDarkMode)}
						aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
						title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
						onClick={(e) => {
							e.stopPropagation();
							onToggleTheme?.();
						}}
					>
						{isDarkMode ? (
							<Sun className="size-4" aria-hidden="true" />
						) : (
							<Moon className="size-4" aria-hidden="true" />
						)}
					</button>
				</div>
			</div>
		</header>
	);
}

export default AppHeader;
