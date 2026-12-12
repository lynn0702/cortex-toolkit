import * as React from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface NumberStepperProps {
	value: number;
	onChange: (next: number) => void;
	min?: number;
	max?: number;
	step?: number;
	id?: string;
	name?: string;
	ariaLabel?: string;
	decreaseLabel?: string;
	increaseLabel?: string;
	disabled?: boolean;
	className?: string;
	size?: 'sm' | 'default';
}

export function NumberStepper({
	value,
	onChange,
	min = -999,
	max = 999,
	step = 1,
	id,
	name,
	ariaLabel = 'Value',
	decreaseLabel = 'Decrease',
	increaseLabel = 'Increase',
	disabled = false,
	className,
	size = 'default',
}: NumberStepperProps) {
	const clamp = (n: number) => Math.max(min, Math.min(max, n));
	const h = size === 'sm' ? 'h-8' : 'h-9';
	const btnW = size === 'sm' ? 'w-7' : 'w-8';

	return (
		<div
			data-slot="number-stepper"
			className={cn(
				'inline-flex items-stretch overflow-hidden rounded-md border border-input bg-card text-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/35',
				h,
				className,
			)}
		>
			<button
				type="button"
				disabled={disabled || value <= min}
				aria-label={decreaseLabel}
				onClick={(e) => {
					e.stopPropagation();
					onChange(clamp(value - step));
				}}
				className={cn(
					'inline-flex shrink-0 items-center justify-center bg-muted/50 text-foreground transition-colors cursor-pointer hover:bg-accent disabled:pointer-events-none disabled:opacity-35',
					btnW,
				)}
			>
				<Minus className="size-3.5" aria-hidden="true" />
			</button>
			<input
				id={id}
				name={name}
				type="number"
				inputMode="numeric"
				min={min}
				max={max}
				step={step}
				disabled={disabled}
				aria-label={ariaLabel}
				value={Number.isFinite(value) ? value : 0}
				onClick={(e) => e.stopPropagation()}
				onChange={(e) => {
					const parsed = Number.parseInt(e.target.value, 10);
					if (Number.isFinite(parsed)) onChange(clamp(parsed));
				}}
				className="w-11 min-w-0 border-x border-border bg-transparent px-1 text-center text-sm font-bold tabular-nums outline-none"
			/>
			<button
				type="button"
				disabled={disabled || value >= max}
				aria-label={increaseLabel}
				onClick={(e) => {
					e.stopPropagation();
					onChange(clamp(value + step));
				}}
				className={cn(
					'inline-flex shrink-0 items-center justify-center bg-muted/50 text-foreground transition-colors cursor-pointer hover:bg-accent disabled:pointer-events-none disabled:opacity-35',
					btnW,
				)}
			>
				<Plus className="size-3.5" aria-hidden="true" />
			</button>
		</div>
	);
}
