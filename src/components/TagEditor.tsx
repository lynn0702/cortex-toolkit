import { Plus, X } from 'lucide-react';
import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const TAG_PATTERN = /^[A-Za-z0-9-./]+$/;

export interface TagEditorProps {
	value?: string[];
	inputId: string;
	label?: string;
	placeholder?: string;
	onChange?: (tags: string[]) => void;
	className?: string;
}

function normalizeTagInput(raw: string): string {
	return raw.trim().replace(/^#+/, '').replace(/,+$/, '').trim();
}

export function TagEditor({
	value,
	inputId,
	label = 'Tags',
	placeholder = 'Add tag',
	onChange,
	className,
}: TagEditorProps) {
	const [draft, setDraft] = useState('');
	const [errorMsg, setErrorMsg] = useState('');

	const tags = Array.isArray(value) ? value : [];

	function addTag(raw?: string) {
		const candidate = normalizeTagInput(raw ?? draft);
		if (!candidate) {
			setErrorMsg('');
			return;
		}
		if (!TAG_PATTERN.test(candidate)) {
			setErrorMsg('Letters, numbers, -, ., / only');
			return;
		}
		setErrorMsg('');
		const exists = tags.some((t) => t.toLowerCase() === candidate.toLowerCase());
		if (!exists) {
			onChange?.([...tags, candidate]);
		}
		setDraft('');
	}

	function removeTag(index: number) {
		const next = tags.filter((_, i) => i !== index);
		onChange?.(next);
		setErrorMsg('');
	}

	function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.nativeEvent.isComposing) return;
		if (event.key === 'Enter' || event.key === ',') {
			event.preventDefault();
			addTag();
		} else if (event.key === 'Backspace' && draft.length === 0 && tags.length > 0) {
			removeTag(tags.length - 1);
		}
	}

	function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
		setDraft(event.target.value);
		if (errorMsg) setErrorMsg('');
	}

	return (
		<div className={cn('tag-editor font-ui', className)}>
			<label htmlFor={inputId}>{label}</label>
			{tags.length > 0 && (
				<ul className="tag-chip-list">
					{tags.map((tag, idx) => (
						<li className="tag-chip" key={`${tag}-${idx}`}>
							<span>{tag}</span>
							<button
								type="button"
								className="tag-chip-remove"
								aria-label={`Remove tag ${tag}`}
								onClick={(e) => {
									e.stopPropagation();
									removeTag(idx);
								}}
							>
								<X className="size-[1em]" aria-hidden="true" />
							</button>
						</li>
					))}
				</ul>
			)}
			<div className="tag-editor-input-row">
				<Input
					type="text"
					id={inputId}
					name="tagInput"
					value={draft}
					placeholder={placeholder}
					aria-invalid={errorMsg.length > 0 ? 'true' : undefined}
					onKeyDown={handleKeyDown}
					onChange={handleInputChange}
				/>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="editor-button tag-add-btn"
					onClick={(e) => {
						e.stopPropagation();
						addTag();
					}}
				>
					<Plus className="size-[1em]" aria-hidden="true" /> Add
				</Button>
			</div>
			{errorMsg && (
				<div className="tag-editor-error" role="alert">
					{errorMsg}
				</div>
			)}
		</div>
	);
}

export default TagEditor;
