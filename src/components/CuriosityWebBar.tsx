import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, ChevronRight, ExternalLink, Lightbulb, Plus } from 'lucide-react';
import type { GraphLinkEdge } from '@engine/curiosity-graph.ts';
import type { Character } from '@engine/model.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface WebTrailCrumb {
	id: string;
	name: string;
}

export interface CuriosityWebBarProps {
	activeNode: Character | null;
	hostRoot: Character | null;
	trail: WebTrailCrumb[];
	incomingBacklinks: GraphLinkEdge[];
	outgoingLinks: GraphLinkEdge[];
	pullableCuriosities: Character[];
	submode?: string | null;
	onNavigate?: (targetId: string) => void;
	onPopOut?: (curiosityId: string) => void;
	onPullIn?: (curiosityId: string) => void;
	onSpawnPeer?: (payload: { name: string; navigate: boolean }) => void;
}

interface RenderedTrailStep {
	kind: 'crumb' | 'ellipsis';
	id: string;
	name: string;
	isCurrent: boolean;
}

export function CuriosityWebBar({
	activeNode,
	hostRoot,
	trail,
	incomingBacklinks,
	outgoingLinks,
	pullableCuriosities,
	submode,
	onNavigate,
	onPopOut,
	onPullIn,
	onSpawnPeer,
}: CuriosityWebBarProps) {
	const peerInputId = useId();
	const peerInputRef = useRef<HTMLInputElement | null>(null);
	const [addOpen, setAddOpen] = useState(false);
	const [peerDraftName, setPeerDraftName] = useState('');
	const [trailExpanded, setTrailExpanded] = useState(false);

	useEffect(() => {
		setTrailExpanded(false);
		setAddOpen(false);
	}, [activeNode?.id]);

	useEffect(() => {
		if (!addOpen) return;
		const id = requestAnimationFrame(() => {
			peerInputRef.current?.focus();
		});
		return () => cancelAnimationFrame(id);
	}, [addOpen]);

	const effectiveTrail = useMemo<Array<WebTrailCrumb & { isCurrent: boolean }>>(() => {
		const list: WebTrailCrumb[] = [];
		const seen = new Set<string>();
		const push = (id: unknown, name: unknown) => {
			const cleanId = String(id || '').trim();
			if (!cleanId || seen.has(cleanId)) return;
			seen.add(cleanId);
			list.push({
				id: cleanId,
				name: String(name || 'Unnamed').trim() || 'Unnamed',
			});
		};

		if (hostRoot && hostRoot.id && (!trail.length || trail[0]?.id !== hostRoot.id)) {
			if (!trail.some((t) => t.id === hostRoot.id)) {
				push(hostRoot.id, hostRoot.name);
			}
		}
		for (const step of trail) {
			if (step && step.id) push(step.id, step.name);
		}
		if (activeNode?.id) {
			push(activeNode.id, activeNode.name);
		}

		return list.map((item, idx) => ({
			...item,
			isCurrent: idx === list.length - 1,
		}));
	}, [hostRoot, trail, activeNode]);

	const renderedTrail = useMemo<RenderedTrailStep[]>(() => {
		if (effectiveTrail.length <= 4 || trailExpanded) {
			return effectiveTrail.map((i) => ({ kind: 'crumb', ...i }));
		}
		const first = effectiveTrail[0];
		const tail = effectiveTrail.slice(-2);
		return [
			{ kind: 'crumb', ...first },
			{ kind: 'ellipsis', id: '__ellipsis__', name: '…', isCurrent: false },
			...tail.map((i) => ({ kind: 'crumb' as const, ...i })),
		];
	}, [effectiveTrail, trailExpanded]);

	const visibleOutgoing = useMemo(() => {
		const backIds = new Set(incomingBacklinks.map((b) => b.id));
		return outgoingLinks.filter((o) => !backIds.has(o.id) || o.via !== 'bundle');
	}, [incomingBacklinks, outgoingLinks]);

	function submitNewPeer(event?: FormEvent<HTMLFormElement>) {
		event?.preventDefault();
		const name = peerDraftName.trim() || 'New Curiosity';
		onSpawnPeer?.({ name, navigate: true });
		setPeerDraftName('');
		setAddOpen(false);
	}

	function onPeerKeydown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.key === 'Enter') {
			event.preventDefault();
			if (event.nativeEvent.isComposing || event.keyCode === 229) return;
			submitNewPeer();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			setAddOpen(false);
		}
	}

	function handlePullIn(id: string) {
		onPullIn?.(id);
		setAddOpen(false);
	}

	return (
		<div className="curiosity-web-bar font-ui border-b border-border/80 bg-card/90 text-foreground backdrop-blur-sm">
			<div className="curiosity-web-main">
				{effectiveTrail.length > 1 && (
					<nav className="curiosity-breadcrumb" aria-label="Curiosity trail">
						<ol className="curiosity-trail-list [&>li+li::before]:hidden">
							{renderedTrail.map((step, idx) => (
								<li key={step.id} className="curiosity-trail-item">
									{idx > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
									{step.kind === 'ellipsis' ? (
										<button
											type="button"
											className={cn(
												'curiosity-crumb-more rounded-md border border-border bg-muted text-foreground transition-colors hover:bg-accent',
												FOCUS_RING,
											)}
											aria-label="Show full trail"
											onClick={() => setTrailExpanded(true)}
										>
											…
										</button>
									) : (
										<a
											href={`#/character/${step.id}/${submode || 'edit'}`}
											className={cn(
												'curiosity-crumb-link rounded-md transition-colors hover:bg-accent hover:text-accent-foreground',
												step.isCurrent
													? 'border border-border bg-secondary text-secondary-foreground no-underline'
													: 'text-muted-foreground',
												FOCUS_RING,
											)}
											aria-current={step.isCurrent ? 'page' : undefined}
											onClick={(e) => {
												e.preventDefault();
												onNavigate?.(step.id);
											}}
										>
											{step.name}
										</a>
									)}
								</li>
							))}
						</ol>
					</nav>
				)}

				{(incomingBacklinks.length > 0 || visibleOutgoing.length > 0) && (
					<div className="curiosity-connections" role="group" aria-label="Connected curiosities">
						{incomingBacklinks.map((back) => (
							<button
								key={`back-${back.id}`}
								type="button"
								className={cn(
									'curiosity-edge-chip is-backlink border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground',
									FOCUS_RING,
								)}
								title={`Backlink from ${back.name}`}
								onClick={() => onNavigate?.(back.id)}
							>
								<ArrowLeft className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
								<span>{back.name}</span>
							</button>
						))}

						{visibleOutgoing.map((out) => (
							<button
								key={`out-${out.id}`}
								type="button"
								className={cn(
									'curiosity-edge-chip is-outgoing border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground',
									FOCUS_RING,
								)}
								title={`Explore ${out.name}`}
								onClick={() => onNavigate?.(out.id)}
							>
								<Lightbulb className="size-3.5 text-primary shrink-0" aria-hidden="true" />
								<span>{out.name}</span>
							</button>
						))}
					</div>
				)}

				<div className="curiosity-web-actions">
					{hostRoot && activeNode?.id && (
						<button
							type="button"
							className={cn(
								'curiosity-web-btn border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground',
								FOCUS_RING,
							)}
							title="Promote to Roster"
							onClick={() => onPopOut?.(activeNode.id)}
						>
							<ExternalLink className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
							<span>Pop Out</span>
						</button>
					)}

					<button
						type="button"
						className={cn(
							'curiosity-web-btn border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground',
							FOCUS_RING,
							addOpen && 'is-active border-ring bg-accent text-accent-foreground',
						)}
						aria-expanded={addOpen}
						onClick={() => setAddOpen((prev) => !prev)}
					>
						<Lightbulb className="size-3.5 text-primary shrink-0" aria-hidden="true" />
						<span>+ Curiosity</span>
					</button>
				</div>
			</div>

			{addOpen && (
				<div className="curiosity-web-drawer rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-sm">
					<form className="curiosity-web-add-form" onSubmit={submitNewPeer}>
						<Label htmlFor={peerInputId} className="sr-only">
							Curiosity name
						</Label>
						<Input
							id={peerInputId}
							ref={peerInputRef}
							value={peerDraftName}
							onChange={(e) => setPeerDraftName(e.target.value)}
							type="text"
							className="curiosity-set-input h-8 bg-card"
							placeholder="Curiosity name"
							onKeyDown={onPeerKeydown}
						/>
						<Button type="submit" size="sm" variant="interactive" className="btn-curiosity-explore">
							<Plus className="size-3.5" aria-hidden="true" />
							<span>Create</span>
						</Button>
					</form>

					{pullableCuriosities.length > 0 && (
						<div className="curiosity-link-existing flex flex-wrap items-center gap-1.5">
							<span className="curiosity-link-hint text-xs font-semibold text-muted-foreground">Pull In:</span>
							{pullableCuriosities.map((c) => (
								<button
									key={`pull-${c.id}`}
									type="button"
									className={cn(
										'curiosity-existing-chip border-border bg-card text-foreground shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground',
										FOCUS_RING,
									)}
									onClick={() => handlePullIn(c.id)}
								>
									<Lightbulb className="size-3.5 text-primary shrink-0" aria-hidden="true" />
									<span>{c.name || 'Unnamed'}</span>
								</button>
							))}
						</div>
					)}
				</div>
			)}
		</div>
	);
}

export default CuriosityWebBar;
