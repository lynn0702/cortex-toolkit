import { Check, Copy, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cloneDeep } from '@engine/clone-deep.ts';
import { orderCharacterKeys, toLayeredEntity } from '@engine/layered-materialize.ts';
import type { Character } from '@engine/model.ts';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export interface JsonEditorProps {
	character?: Character | null;
	open?: boolean;
	onApplyJson?: (parsed: Record<string, unknown>) => void;
}

export function JsonEditor({ character, open = false, onApplyJson }: JsonEditorProps) {
	const [text, setText] = useState('');
	const [error, setError] = useState('');
	const [copied, setCopied] = useState(false);

	const characterRef = useRef(character);
	characterRef.current = character;
	const textRef = useRef(text);
	textRef.current = text;
	const filledIdRef = useRef('');
	const filledTextRef = useRef('');
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const mountedRef = useRef(false);

	const fill = useCallback(() => {
		const ch = characterRef.current;
		if (!ch) {
			setText('');
			setError('');
			filledIdRef.current = '';
			filledTextRef.current = '';
			return;
		}
		const raw = cloneDeep(ch);
		let doc: Record<string, unknown> | null = null;
		try {
			doc = toLayeredEntity(raw as Record<string, unknown>);
		} catch (e: unknown) {
			setError(`JSON error: ${String((e as Error)?.message || e).slice(0, 200)}`);
			return;
		}
		const tref = ch.sheet && ch.sheet.template;
		if (tref) {
			const ref =
				typeof tref === 'string'
					? { id: tref }
					: tref && typeof tref === 'object' && typeof tref.id === 'string' && tref.id.length
						? { id: tref.id, version: tref.version || 1 }
						: null;
			if (ref) {
				doc.sheet = { template: ref };
				doc = orderCharacterKeys(doc);
			}
		}
		const nextText = JSON.stringify(doc, null, 2);
		setText(nextText);
		setError('');
		filledIdRef.current = ch.id || '';
		filledTextRef.current = nextText;
	}, []);

	const apply = useCallback(() => {
		setError('');
		let parsed: unknown = null;
		try {
			parsed = JSON.parse(textRef.current);
		} catch (e: unknown) {
			setError(`JSON error: ${String((e as Error)?.message || e).slice(0, 200)}`);
			return;
		}
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			setError('JSON error: top level must be a character object');
			return;
		}
		const obj = parsed as Record<string, unknown>;
		const ch = characterRef.current;
		if ((typeof obj.id !== 'string' || !obj.id.length) && ch?.id) {
			obj.id = ch.id;
		}
		onApplyJson?.(obj);
		filledIdRef.current = typeof obj.id === 'string' ? obj.id : '';
	}, [onApplyJson]);

	const copy = useCallback(() => {
		const cur = textRef.current;
		if (!cur || typeof navigator === 'undefined' || !navigator.clipboard) return;
		navigator.clipboard.writeText(cur).then(() => {
			setCopied(true);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => {
				copyTimerRef.current = null;
				setCopied(false);
			}, 2000);
		});
	}, []);

	useEffect(() => {
		const id = character?.id || '';
		if (!mountedRef.current || id !== filledIdRef.current) {
			mountedRef.current = true;
			fill();
		}
	}, [character?.id, fill]);

	useEffect(() => {
		if (open && textRef.current === filledTextRef.current) {
			fill();
		}
	}, [open, fill]);

	useEffect(() => {
		return () => {
			if (copyTimerRef.current) {
				clearTimeout(copyTimerRef.current);
				copyTimerRef.current = null;
			}
		};
	}, []);

	return (
		<div className="editor json-editor">
			<div className="editor-label">Character JSON</div>
			<div className="editor-hint">
				Layered JSON. Omitted or null fields use sheet defaults. Apply validates before updating.
			</div>
			{error && (
				<div className="json-error" role="alert">
					{error}
				</div>
			)}
			{open && (
				<Textarea
					className={cn('json-text', FOCUS_RING)}
					rows={24}
					spellCheck={false}
					autoComplete="off"
					autoCapitalize="off"
					aria-label="Character JSON"
					value={text}
					onChange={(e) => setText(e.target.value)}
				/>
			)}
			<Separator decorative className="my-2 opacity-75" />
			<div className="editor-button-container">
				<div className="editor-button-container-inner">
					<Button
						type="button"
						variant="outline"
						size="sm"
						className={cn('editor-button', FOCUS_RING)}
						onClick={(e) => {
							e.stopPropagation();
							apply();
						}}
					>
						<Check className="size-[1em]" aria-hidden="true" /> Apply
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className={cn('editor-button', FOCUS_RING)}
						onClick={(e) => {
							e.stopPropagation();
							copy();
						}}
					>
						<Copy className="size-[1em]" aria-hidden="true" /> {copied ? 'Copied!' : 'Copy'}
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className={cn('editor-button', FOCUS_RING)}
						onClick={(e) => {
							e.stopPropagation();
							fill();
						}}
					>
						<Undo2 className="size-[1em]" aria-hidden="true" /> Refresh
					</Button>
				</div>
			</div>
		</div>
	);
}

export default JsonEditor;
