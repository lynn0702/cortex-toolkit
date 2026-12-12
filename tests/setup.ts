import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
	cleanup();
});

if (typeof HTMLCanvasElement !== 'undefined') {
	// Stub getContext to silence JSDOM's unimplemented canvas notice during tests (e.g. axe-core audits).
	HTMLCanvasElement.prototype.getContext = function () {
		return {
			fillRect: () => {},
			clearRect: () => {},
			getImageData: () => ({ data: new Uint8ClampedArray(0) }),
			putImageData: () => {},
			createImageData: () => [],
			setTransform: () => {},
			drawImage: () => {},
			save: () => {},
			fillText: () => {},
			restore: () => {},
			beginPath: () => {},
			moveTo: () => {},
			lineTo: () => {},
			closePath: () => {},
			stroke: () => {},
			translate: () => {},
			scale: () => {},
			rotate: () => {},
			arc: () => {},
			fill: () => {},
			measureText: () => ({ width: 0 }),
			transform: () => {},
			rect: () => {},
			clip: () => {},
		};
	} as unknown as typeof HTMLCanvasElement.prototype.getContext;
}

if (typeof HTMLDialogElement !== 'undefined') {
	if (!HTMLDialogElement.prototype.showModal) {
		HTMLDialogElement.prototype.showModal = function () {
			this.setAttribute('open', '');
		};
	}
	if (!HTMLDialogElement.prototype.close) {
		HTMLDialogElement.prototype.close = function (returnValue?: string) {
			if (returnValue !== undefined) this.returnValue = returnValue;
			this.removeAttribute('open');
			this.dispatchEvent(new Event('close'));
		};
	}
}

if (typeof globalThis.ResizeObserver === 'undefined') {
	globalThis.ResizeObserver = class ResizeObserver {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	};
}

if (typeof Element !== 'undefined') {
	if (!Element.prototype.scrollIntoView) {
		Element.prototype.scrollIntoView = function (): void {};
	}
	if (!Element.prototype.hasPointerCapture) {
		Element.prototype.hasPointerCapture = function (): boolean {
			return false;
		};
	}
	if (!Element.prototype.setPointerCapture) {
		Element.prototype.setPointerCapture = function (): void {};
	}
	if (!Element.prototype.releasePointerCapture) {
		Element.prototype.releasePointerCapture = function (): void {};
	}
}

if (typeof window !== 'undefined' && !window.matchMedia) {
	window.matchMedia = (query: string): MediaQueryList =>
		({
			matches: false,
			media: query,
			onchange: null,
			addListener: () => {},
			removeListener: () => {},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: () => false,
		}) as unknown as MediaQueryList;
}
