import { AlertTriangle, Trash2, X } from 'lucide-react';
import { useTraitSetEditor } from '@/hooks/useTraitSetEditor.tsx';
import { ModalDialog } from './ModalDialog.tsx';

export function TraitSetEditorConfirm() {
	const { showDeleteConfirm, cancelDeleteTraitSet, confirmDeleteTraitSet, traitSet } = useTraitSetEditor();

	return (
		<ModalDialog
			open={showDeleteConfirm}
			label="Delete trait set"
			dialogClass="modal-confirm"
			onClose={cancelDeleteTraitSet}
		>
			<button
				type="button"
				className="modal-close"
				aria-label="Close"
				onClick={(e) => {
					e.preventDefault();
					cancelDeleteTraitSet();
				}}
			>
				<X className="size-[1em]" aria-hidden="true" />
			</button>
			<div className="modal-inner">
				<p>
					Are you sure you want to delete the trait set{' '}
					<strong>{traitSet?.name && traitSet.name.length ? traitSet.name : 'this trait set'}</strong> and all its
					traits?
				</p>
				<p className="modal-warning-text">
					<AlertTriangle className="size-[1em]" aria-hidden="true" /> This action cannot be undone.
				</p>
				<div className="modal-button-container">
					<div className="modal-button-container-inner">
						<button
							type="button"
							className="modal-button modal-button-delete modal-button-primary"
							onClick={(e) => {
								e.stopPropagation();
								confirmDeleteTraitSet();
							}}
						>
							<span>
								<Trash2 className="size-[1em]" aria-hidden="true" /> Delete
							</span>
						</button>
						<button
							type="button"
							className="modal-button modal-button-no"
							onClick={(e) => {
								e.stopPropagation();
								cancelDeleteTraitSet();
							}}
						>
							<span>
								<X className="size-[1em]" aria-hidden="true" /> Cancel
							</span>
						</button>
					</div>
				</div>
			</div>
		</ModalDialog>
	);
}

export default TraitSetEditorConfirm;
