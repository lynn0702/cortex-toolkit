import { createRoot } from 'react-dom/client';
import { characterCurioFunctions } from '@engine/functions.ts';
import { cloneDeep } from '@engine/clone-deep.ts';
import { SHOWCASE_TEMPLATES } from '@engine/showcase-templates.ts';
import { TraitSetFrame } from '@/components/TraitSetFrame.tsx';
import App from '@/App.tsx';
import './styles/shadcn.css';

declare global {
	interface Window {
		characterCurioTraitHelpers?: typeof characterCurioFunctions.traitHelpers;
		characterCurioMaterialize?: typeof characterCurioFunctions.materializeCharacter;
		characterCurioToLayered?: typeof characterCurioFunctions.toLayeredEntity;
		characterCurioFunctions?: typeof characterCurioFunctions;
		characterCurioSetPresets?: typeof characterCurioFunctions.characterCurioSetPresets;
		characterCurioCloneDeep?: typeof cloneDeep;
		characterCurioShowcaseTemplates?: typeof SHOWCASE_TEMPLATES;
		characterCurioTraitSetFrame?: typeof TraitSetFrame;
	}
}

let mounted = false;

function mount() {
	if (mounted) return;
	const container = document.getElementById('character-curio');
	if (!container) return;
	mounted = true;

	window.characterCurioTraitHelpers = characterCurioFunctions.traitHelpers;
	window.characterCurioMaterialize = characterCurioFunctions.materializeCharacter;
	window.characterCurioToLayered = characterCurioFunctions.toLayeredEntity;
	window.characterCurioFunctions = characterCurioFunctions;
	window.characterCurioSetPresets = characterCurioFunctions.characterCurioSetPresets;
	window.characterCurioCloneDeep = cloneDeep;
	window.characterCurioShowcaseTemplates = SHOWCASE_TEMPLATES;
	window.characterCurioTraitSetFrame = TraitSetFrame;

	createRoot(container).render(<App />);
}

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', mount);
} else {
	mount();
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.location.protocol === 'https:') {
	window.addEventListener('load', () => {
		navigator.serviceWorker.register('./sw.js').catch(() => {
			// Offline caching is progressive; ignore registration errors in restricted contexts.
		});
	});
}
