import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
	type FocusEvent as ReactFocusEvent,
	type ReactNode,
} from 'react';

export type ToastTone = 'info' | 'warn' | 'error';

export interface ToastOptions {
	actionLabel?: string;
	onAction?: () => void;
	durationMs?: number;
	tone?: ToastTone;
}

export interface ToastContextValue {
	toastMessage: string | null;
	toastActionLabel: string | null;
	toastTone: ToastTone;
	showToast: (msg: string, options?: ToastOptions) => void;
	triggerToastAction: () => void;
	pauseToast: () => void;
	resumeToast: (event?: FocusEvent | ReactFocusEvent<HTMLElement>) => void;
	dismissToast: () => void;
}

export function useToastState(): ToastContextValue {
	const [toastMessage, setToastMessage] = useState<string | null>(null);
	const [toastActionLabel, setToastActionLabel] = useState<string | null>(null);
	const [toastTone, setToastTone] = useState<ToastTone>('info');

	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pendingActionRef = useRef<(() => void) | null>(null);
	const currentDurationMsRef = useRef(2500);
	const isPausedRef = useRef(false);
	const messageRef = useRef<string | null>(null);

	const clearTimer = useCallback(() => {
		if (timeoutRef.current !== null) {
			clearTimeout(timeoutRef.current);
			timeoutRef.current = null;
		}
	}, []);

	const dismissToast = useCallback(() => {
		clearTimer();
		messageRef.current = null;
		setToastMessage(null);
		setToastActionLabel(null);
		setToastTone('info');
		pendingActionRef.current = null;
		isPausedRef.current = false;
	}, [clearTimer]);

	const scheduleDismiss = useCallback(() => {
		clearTimer();
		if (isPausedRef.current || !messageRef.current) return;
		timeoutRef.current = setTimeout(() => {
			dismissToast();
		}, currentDurationMsRef.current);
	}, [clearTimer, dismissToast]);

	const showToast = useCallback(
		(msg: string, options?: ToastOptions) => {
			isPausedRef.current = false;
			const tone: ToastTone = options?.tone ?? 'info';
			messageRef.current = msg;
			setToastMessage(msg);
			setToastActionLabel(options?.actionLabel || null);
			setToastTone(tone);
			pendingActionRef.current = typeof options?.onAction === 'function' ? options.onAction : null;
			const defaultMs = tone === 'info' ? 2500 : 5000;
			currentDurationMsRef.current = options?.durationMs ?? defaultMs;
			scheduleDismiss();
		},
		[scheduleDismiss],
	);

	const triggerToastAction = useCallback(() => {
		const fn = pendingActionRef.current;
		dismissToast();
		if (fn) fn();
	}, [dismissToast]);

	const pauseToast = useCallback(() => {
		isPausedRef.current = true;
		clearTimer();
	}, [clearTimer]);

	const resumeToast = useCallback(
		(event?: FocusEvent | ReactFocusEvent<HTMLElement>) => {
			if (event?.currentTarget && event.relatedTarget instanceof Node) {
				if ((event.currentTarget as HTMLElement).contains(event.relatedTarget)) {
					return;
				}
			}
			isPausedRef.current = false;
			if (messageRef.current) {
				scheduleDismiss();
			}
		},
		[scheduleDismiss],
	);

	useEffect(() => {
		return () => {
			clearTimer();
		};
	}, [clearTimer]);

	return {
		toastMessage,
		toastActionLabel,
		toastTone,
		showToast,
		triggerToastAction,
		pauseToast,
		resumeToast,
		dismissToast,
	};
}

export const ToastContext = createContext<ToastContextValue | null>(null);

export interface ToastProviderProps {
	value?: ToastContextValue;
	children: ReactNode;
}

export function ToastProvider({ value, children }: ToastProviderProps) {
	const internal = useToastState();
	return <ToastContext.Provider value={value ?? internal}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastContextValue {
	const ctx = useContext(ToastContext);
	const fallback = useToastState();
	return ctx ?? fallback;
}
