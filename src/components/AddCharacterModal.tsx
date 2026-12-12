import { BookOpen, Columns2, Lightbulb, Search, X } from 'lucide-react';
import { characterCurioFunctions } from '@engine/functions.ts';
import { getCuriosityGame, getCuriosityThumbnailUrl, getIdentityText, type Character } from '@engine/model.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ModalDialog } from './ModalDialog.tsx';

export interface AddCharacterModalProps {
	open: boolean;
	items: Character[];
	search: string;
	onOpenChange?: (open: boolean) => void;
	onSearchChange?: (search: string) => void;
	onOpenAlongside?: (id: string) => void;
	onGotoRoster?: () => void;
}

export function AddCharacterModal({
	open,
	items,
	search,
	onOpenChange,
	onSearchChange,
	onOpenAlongside,
	onGotoRoster,
}: AddCharacterModalProps) {
	return (
		<ModalDialog
			open={open}
			label="Open curiosity in session"
			dialogClass="modal-session-add rounded-xl border border-border bg-card text-card-foreground shadow-2xl"
			onClose={() => onOpenChange?.(false)}
		>
			<button
				type="button"
				className="modal-close inline-flex items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				aria-label="Close"
				onClick={(e) => {
					e.preventDefault();
					onOpenChange?.(false);
				}}
			>
				<X className="size-5" aria-hidden="true" />
			</button>
			<div className="modal-inner">
				<div className="session-modal-header">
					<h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
						<Lightbulb className="size-5 text-primary shrink-0" aria-hidden="true" />
						<span>Open Curiosity in Session</span>
					</h2>
					<p className="text-sm text-muted-foreground">Select another curiosity to open alongside your active sheet.</p>
					<div
						role="search"
						className="session-modal-search flex items-center gap-2 rounded-lg border border-input bg-background px-3 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/35"
					>
						<Search className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
						<Input
							type="text"
							id="session-character-search"
							name="sessionCharacterSearch"
							value={search}
							onChange={(e) => onSearchChange?.(e.target.value)}
							placeholder="Filter curiosities..."
							aria-label="Filter curiosities"
							className="h-9 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
						/>
						{search && (
							<Button
								type="button"
								variant="ghost"
								size="icon-xs"
								aria-label="Clear search"
								onClick={() => onSearchChange?.('')}
							>
								<X className="size-3.5" aria-hidden="true" />
							</Button>
						)}
					</div>
				</div>

				<div className="session-modal-list">
					{items.map((c) => {
						const thumb = getCuriosityThumbnailUrl(c);
						const safeThumb = thumb ? characterCurioFunctions.safeImageUrl(thumb) : '';
						return (
							<div
								key={c.id}
								className="session-modal-item rounded-lg border border-border bg-card transition-colors hover:border-ring/50 hover:bg-accent/50"
							>
								<div className="session-item-info">
									{safeThumb ? (
										<img
											className="session-item-avatar rounded-md border border-border"
											src={safeThumb}
											alt=""
											width={36}
											height={36}
											loading="lazy"
											decoding="async"
										/>
									) : (
										<div className="session-item-icon rounded-md border border-border bg-muted" aria-hidden="true">
											<Lightbulb className="size-4 text-primary" />
										</div>
									)}
									<div className="session-item-text">
										<div className="session-item-name text-foreground">{c.name || 'Unnamed'}</div>
										<div className="session-item-sub text-muted-foreground">
											{getCuriosityGame(c) || getIdentityText(c, 'description') || 'Curiosity'}
										</div>
									</div>
								</div>
								<Button
									type="button"
									variant="interactive"
									size="sm"
									className="btn-session-open shadow-2xs"
									onClick={(e) => {
										e.stopPropagation();
										onOpenAlongside?.(c.id);
									}}
								>
									<Columns2 className="size-3.5" aria-hidden="true" />
									<span>Open Alongside</span>
								</Button>
							</div>
						);
					})}

					{items.length === 0 && (
						<div className="session-modal-empty rounded-lg border border-dashed border-border p-6 text-muted-foreground">
							<p>No additional curiosities available in your roster.</p>
							<Button
								type="button"
								variant="interactive"
								size="sm"
								className="btn-session-library"
								onClick={(e) => {
									e.stopPropagation();
									onGotoRoster?.();
								}}
							>
								<BookOpen className="size-3.5" aria-hidden="true" />
								<span>Go to Roster / Library</span>
							</Button>
						</div>
					)}
				</div>
			</div>
		</ModalDialog>
	);
}

export default AddCharacterModal;
