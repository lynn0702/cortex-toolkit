import type { VisibilityState } from '@engine/model.ts';
import { Eye, EyeOff, Gamepad2, Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface VisibilityEyeProps {
	state?: VisibilityState;
	visible?: boolean;
	title?: string;
	onToggle?: () => void;
	className?: string;
}

// Four-state visibility cycle: shown (eye) -> play-only (gamepad) ->
// editor-only (pencil) -> hidden (slashed eye). Clicking cycles. Data is always retained.
export function VisibilityEye({ state, visible = true, title = '', onToggle, className }: VisibilityEyeProps) {
	const resolved: VisibilityState =
		state === 'hidden' || state === 'editor-only' || state === 'play-only' || state === 'shown'
			? state
			: visible
				? 'shown'
				: 'hidden';

	const Icon =
		resolved === 'hidden' ? EyeOff : resolved === 'editor-only' ? Pencil : resolved === 'play-only' ? Gamepad2 : Eye;

	const hint =
		title ||
		(resolved === 'hidden'
			? 'Hidden — click to show'
			: resolved === 'editor-only'
				? 'Edit only — click to hide'
				: resolved === 'play-only'
					? 'Play & Edit only (hidden on Print)'
					: 'Shown — click for play & edit only');

	return (
		<button
			type="button"
			className={cn(
				'visibility-eye',
				resolved === 'hidden' && 'off',
				resolved === 'editor-only' && 'half',
				resolved === 'play-only' && 'play-only',
				className,
			)}
			onClick={(e) => {
				e.stopPropagation();
				onToggle?.();
			}}
			title={hint}
			aria-label={hint}
			aria-pressed={resolved === 'shown'}
		>
			<Icon className="size-[1em]" aria-hidden="true" />
		</button>
	);
}

export default VisibilityEye;
