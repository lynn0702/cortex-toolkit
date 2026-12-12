import type { ChangeEvent } from 'react';
import { Contrast, Download, Link2, Pencil, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface PrintToolbarProps {
	printBlank: boolean;
	printBW: boolean;
	printPageView: 'all' | number;
	pageCount: number;
	onPrint?: () => void;
	onExport?: () => void;
	onShare?: () => void;
	onUpdatePrintBlank?: (value: boolean) => void;
	onUpdatePrintBW?: (value: boolean) => void;
	onUpdatePrintPageView?: (value: 'all' | number) => void;
}

export function PrintToolbar({
	printBlank,
	printBW,
	printPageView,
	pageCount,
	onPrint,
	onExport,
	onShare,
	onUpdatePrintBlank,
	onUpdatePrintBW,
	onUpdatePrintPageView,
}: PrintToolbarProps) {
	function toggleBlank(e: ChangeEvent<HTMLInputElement>) {
		onUpdatePrintBlank?.(e.target.checked);
	}

	function toggleBW(e: ChangeEvent<HTMLInputElement>) {
		onUpdatePrintBW?.(e.target.checked);
	}

	return (
		<div className="print-toolbar font-ui border-b border-border/80 bg-card/90 text-foreground backdrop-blur-md">
			<div className="toolbar-group flex-wrap">
				<Button
					type="button"
					size="sm"
					className="btn-print-action primary shadow-xs"
					onClick={(e) => {
						e.stopPropagation();
						onPrint?.();
					}}
				>
					<Printer className="size-4" aria-hidden="true" />
					<span>Print Sheet</span>
				</Button>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="btn-print-action secondary shadow-2xs"
					onClick={(e) => {
						e.stopPropagation();
						onExport?.();
					}}
				>
					<Download className="size-4" aria-hidden="true" />
					<span>Export JSON</span>
				</Button>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="btn-print-action secondary shadow-2xs"
					onClick={(e) => {
						e.stopPropagation();
						onShare?.();
					}}
				>
					<Link2 className="size-4" aria-hidden="true" />
					<span>Share Link</span>
				</Button>
			</div>

			<div className="toolbar-group flex-wrap">
				<label className="toolbar-checkbox rounded-md border border-border bg-card px-2.5 py-1.5 text-foreground shadow-2xs transition-colors hover:bg-accent/50">
					<input type="checkbox" id="print-blank-sheet" name="printBlank" checked={printBlank} onChange={toggleBlank} />
					<span className="inline-flex items-center gap-1.5">
						<Pencil className="size-3.5 text-muted-foreground" aria-hidden="true" />
						<span>Blank Sheet</span>
					</span>
				</label>

				<label className="toolbar-checkbox rounded-md border border-border bg-card px-2.5 py-1.5 text-foreground shadow-2xs transition-colors hover:bg-accent/50">
					<input type="checkbox" id="print-black-white" name="printBW" checked={printBW} onChange={toggleBW} />
					<span className="inline-flex items-center gap-1.5">
						<Contrast className="size-3.5 text-muted-foreground" aria-hidden="true" />
						<span>Black &amp; White</span>
					</span>
				</label>
			</div>

			{pageCount > 1 && (
				<div className="toolbar-group">
					<div className="toolbar-segmented rounded-lg border border-border bg-muted p-0.5">
						<button
							type="button"
							className={cn(
								'rounded-md px-3 py-1 text-xs font-semibold transition-colors',
								printPageView === 'all'
									? 'active bg-card text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground',
							)}
							onClick={(e) => {
								e.stopPropagation();
								onUpdatePrintPageView?.('all');
							}}
						>
							All Pages ({pageCount})
						</button>
						<button
							type="button"
							className={cn(
								'rounded-md px-3 py-1 text-xs font-semibold transition-colors',
								printPageView === 1
									? 'active bg-card text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground',
							)}
							onClick={(e) => {
								e.stopPropagation();
								onUpdatePrintPageView?.(1);
							}}
						>
							Page 1
						</button>
						<button
							type="button"
							className={cn(
								'rounded-md px-3 py-1 text-xs font-semibold transition-colors',
								printPageView === 2
									? 'active bg-card text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground',
							)}
							onClick={(e) => {
								e.stopPropagation();
								onUpdatePrintPageView?.(2);
							}}
						>
							Page 2
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

export default PrintToolbar;
