import {
	forwardRef,
	useEffect,
	useImperativeHandle,
	useRef,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent,
	type ReactNode,
	type SyntheticEvent,
} from 'react';
import { cn } from '@/lib/utils';

export interface ModalDialogProps {
	open: boolean;
	label: string;
	dialogClass?: string;
	className?: string;
	onClose?: () => void;
	children?: ReactNode;
}

export const ModalDialog = forwardRef<HTMLDialogElement, ModalDialogProps>(function ModalDialog(
	{ open, label, dialogClass, className, onClose, children },
	forwardedRef,
) {
	const dialogRef = useRef<HTMLDialogElement | null>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	useImperativeHandle(forwardedRef, () => dialogRef.current as HTMLDialogElement);

	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		if (open && !dialog.open) {
			if (dialog.isConnected) {
				dialog.showModal();
			}
		} else if (!open && dialog.open) {
			dialog.close();
		}
	}, [open]);

	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		const onNativeCancel = (e: Event) => {
			e.preventDefault();
			onCloseRef.current?.();
		};
		dialog.addEventListener('cancel', onNativeCancel);
		return () => {
			dialog.removeEventListener('cancel', onNativeCancel);
			if (dialog.open) {
				dialog.close();
			}
		};
	}, []);

	function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
		event.preventDefault();
		onCloseRef.current?.();
	}

	function handleKeyDown(event: ReactKeyboardEvent<HTMLDialogElement>) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onCloseRef.current?.();
		}
	}

	function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
		const dialog = dialogRef.current;
		if (!dialog || event.target !== dialog) return;
		const rect = dialog.getBoundingClientRect();
		const inside =
			event.clientX >= rect.left &&
			event.clientX <= rect.right &&
			event.clientY >= rect.top &&
			event.clientY <= rect.bottom;
		if (!inside) {
			onCloseRef.current?.();
		}
	}

	return (
		<dialog
			ref={dialogRef}
			className={cn(
				'modal font-ui border border-border bg-card text-card-foreground shadow-2xl',
				dialogClass,
				className,
			)}
			aria-label={label}
			{...({ closedby: 'any' } as Record<string, string>)}
			onCancel={handleCancel}
			onKeyDown={handleKeyDown}
			onClick={handleBackdropClick}
		>
			{children}
		</dialog>
	);
});

export default ModalDialog;
