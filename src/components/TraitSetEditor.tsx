import { Check, EyeOff, Lightbulb, Save, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ratingDice, resolvePpDelta, resolveRating, type Character, type SheetTemplate } from '@engine/model.ts';
import { useCuriosityGraph } from '@/hooks/useCuriosityGraph.tsx';
import type { EditingPath } from '@/hooks/useHistory.ts';
import { TraitSetEditorProvider, useTraitSetEditorState } from '@/hooks/useTraitSetEditor.tsx';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { TraitSetEditorRing } from './TraitSetEditorRing.tsx';
import { TraitSetEditorLayout } from './TraitSetEditorLayout.tsx';
import { TraitSetEditorDice } from './TraitSetEditorDice.tsx';
import { TraitSetEditorImage } from './TraitSetEditorImage.tsx';
import { TraitSetEditorConfirm } from './TraitSetEditorConfirm.tsx';
import { VisibilityEye } from './VisibilityEye.tsx';
import { TagEditor } from './TagEditor.tsx';
import { SfxComposerBar } from './SfxComposerBar.tsx';

export interface TraitSetEditorProps {
	character: Character;
	traitSetID: number;
	open?: boolean;
	viewY?: number | null;
	standalone?: boolean;
	sheetTemplates?: SheetTemplate[] | null;
	onSelectElement?: (selector: EditingPath) => void;
	onUpdateCharacter?: (character: Character) => void;
	onRemoveTraitSet?: (traitSetID: number) => void;
}

const STANDARD_PILLARS = ['prime', 'plus', 'play'] as const;
const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export function TraitSetEditor({
	character,
	traitSetID,
	open,
	viewY = null,
	standalone = false,
	sheetTemplates = null,
	onSelectElement,
	onUpdateCharacter,
	onRemoveTraitSet,
}: TraitSetEditorProps) {
	const api = useTraitSetEditorState({
		character,
		traitSetID,
		open,
		viewY,
		sheetTemplates,
		onSelectElement: (sel) => onSelectElement?.(sel as EditingPath),
		onUpdateCharacter: (ch) => onUpdateCharacter?.(ch),
		onRemoveTraitSet: (id) => onRemoveTraitSet?.(id),
	});

	const {
		rootElRef,
		inputNameRef,
		cssClass,
		checkScrollPosition,
		name,
		setName,
		isName,
		styleBody,
		setStyleBody,
		styleOptions,
		branchArrows,
		setBranchArrows,
		headerMode,
		setHeaderMode,
		headerAlign,
		setHeaderAlign,
		verticalAlign,
		setVerticalAlign,
		styleLabel,
		styleLabelPlaceholder,
		setStyleLabel,
		hasLabelContent,
		description,
		setDescription,
		tags,
		setTags,
		hasCounterTrait,
		allowsTraitColumns,
		traitColumns,
		setTraitColumns,
		traitArrayMode,
		hasTrackPart,
		trackLabel,
		setTrackLabel,
		pipCount,
		setPipCount,
		pipsPerRow,
		setPipsPerRow,
		pipsFilled,
		setPipsFilled,
		pipsConnected,
		setPipsConnected,
		pipLabels,
		setPipLabels,
		noun,
		setNoun,
		plural,
		setPlural,
		reservedSlots,
		setReservedSlots,
		labelPosition,
		setLabelPosition,
		counterLabel,
		setCounterLabel,
		ringNoun,
		setRingNoun,
		restorableTraitNames,
		restoreTrait,
		setVisibility,
		cycleSetVisibility,
		setPillar,
		setSetPillar,
		setSfxItems,
		addSetSfx,
		updateSetSfx,
		removeSetSfx,
		presetSaved,
		saveSetAsPreset,
		characterCustomPillars,
		promptDeleteTraitSet,
	} = api;

	const [isCustomPillar, setIsCustomPillar] = useState(false);

	const graph = useCuriosityGraph(character, onUpdateCharacter);

	const hasCustomLabels = Boolean(
		noun.trim() ||
		plural.trim() ||
		ringNoun.trim() ||
		(trackLabel.trim() && trackLabel.trim() !== 'Track') ||
		counterLabel.trim() ||
		['left', 'right', 'center', 'rating', 'dice', 'col1', 'col2', 'col3', 'slot0', 'slot1'].some((k) =>
			styleLabel(k).trim(),
		),
	);
	const [labelsDetailsOpen, setLabelsDetailsOpen] = useState(() => hasCustomLabels);
	useEffect(() => {
		if (hasCustomLabels) setLabelsDetailsOpen(true);
	}, [hasCustomLabels]);

	const hasDetailsOrPrint = Boolean(
		(reservedSlots !== '' && reservedSlots != null) || description.trim() || tags.length > 0,
	);
	const [detailsPrintOpen, setDetailsPrintOpen] = useState(() => hasDetailsOrPrint);
	useEffect(() => {
		if (hasDetailsOrPrint) setDetailsPrintOpen(true);
	}, [hasDetailsOrPrint]);

	const currentSetRef = String(character?.traitSets?.[traitSetID]?.ref || '');
	function setCurrentSetRef(val: string) {
		if (!character?.traitSets?.[traitSetID]) return;
		const nextChar = structuredClone(character);
		const ts = nextChar.traitSets?.[traitSetID];
		if (!ts) return;
		ts.ref = val ? val : null;
		onUpdateCharacter?.(nextChar);
	}

	const selectedPillar = (() => {
		if (isCustomPillar) return '__custom__';
		const raw = setPillar.toLowerCase().trim();
		if (!raw) return '';
		if ((STANDARD_PILLARS as readonly string[]).includes(raw) || characterCustomPillars.includes(raw)) {
			return raw;
		}
		return '__custom__';
	})();

	function handleSelectedPillarChange(val: string) {
		if (val === '__custom__') {
			setIsCustomPillar(true);
			if ((STANDARD_PILLARS as readonly string[]).includes(setPillar.toLowerCase().trim())) {
				setSetPillar('');
			}
		} else {
			setIsCustomPillar(false);
			setSetPillar(val);
		}
	}

	const dieDistributionTally = useMemo(() => {
		const ts = character?.traitSets?.[traitSetID];
		if (!ts || !Array.isArray(ts.traits) || ts.traits.length === 0) return '';
		const counts = new Map<number, number>();
		for (const trait of ts.traits) {
			if (!trait || typeof trait !== 'object' || trait.view?.part === 'block') continue;
			const dice = ratingDice(resolveRating(trait, [ts]));
			for (const n of dice) {
				if (Number.isFinite(n) && n >= 4 && n <= 20) {
					counts.set(n, (counts.get(n) || 0) + 1);
				}
			}
		}
		if (counts.size === 0) return '';
		return [...counts.entries()]
			.sort((a, b) => b[0] - a[0])
			.map(([die, count]) => `${count}×d${die}`)
			.join(' · ');
	}, [character, traitSetID]);

	const renderPillarSelect = (extraClass?: string) => (
		<select
			id={`trait-set-${traitSetID}-pillar-select`}
			value={selectedPillar}
			onChange={(e) => handleSelectedPillarChange(e.target.value)}
			className={cn('editor-select', extraClass)}
			aria-label="Pillar"
		>
			<option value="">Auto</option>
			<option value="prime">Prime</option>
			<option value="plus">Plus</option>
			<option value="play">Play</option>
			{characterCustomPillars.map((cp) => (
				<option key={cp} value={cp}>
					{cp.charAt(0).toUpperCase() + cp.slice(1)}
				</option>
			))}
			<option value="__custom__">Custom...</option>
		</select>
	);

	const renderStyleField = () => (
		<div className="editor-field">
			<label htmlFor={`trait-set-style-select-${traitSetID}`}>Style</label>
			<select
				id={`trait-set-style-select-${traitSetID}`}
				name="traitSetStyle"
				value={styleBody}
				onChange={(e) => setStyleBody(e.target.value)}
			>
				{styleOptions.map((option) => (
					<option key={option.id} value={option.id}>
						{option.label}
					</option>
				))}
			</select>
		</div>
	);

	return (
		<TraitSetEditorProvider value={api}>
			<aside ref={rootElRef} className={cn(cssClass)} onClick={(e) => e.stopPropagation()}>
				{!standalone && (
					<div className="editor-controls">
						<button
							type="button"
							className={cn('transition-colors', FOCUS_RING)}
							onClick={(e) => {
								e.stopPropagation();
								saveSetAsPreset();
							}}
							title="Save Set Preset"
							aria-label="Save Set Preset"
						>
							{presetSaved ? (
								<Check className="size-[1em]" aria-hidden="true" />
							) : (
								<Save className="size-[1em]" aria-hidden="true" />
							)}
							<span className="editor-control-label">{presetSaved ? 'Saved' : 'Save Preset'}</span>
						</button>
						{!isName && (
							<button
								type="button"
								className={cn('editor-delete transition-colors', FOCUS_RING)}
								onClick={(e) => {
									e.stopPropagation();
									promptDeleteTraitSet();
								}}
								title="Delete trait set"
								aria-label="Delete trait set"
							>
								<Trash2 className="size-[1em]" aria-hidden="true" />
								<span className="editor-control-label">Delete</span>
							</button>
						)}
					</div>
				)}

				<div className="editor-inner">
					<div onScroll={checkScrollPosition}>
						<div className="editor-fields">
							<details className="editor-group" open>
								<summary className={cn('editor-group-title', FOCUS_RING)}>Content</summary>

								<div className="editor-field">
									<div className="name-heading-row editor-row-between mb-xs">
										<label htmlFor={`trait-set-name-${traitSetID}`}>Trait Set Name</label>
										<VisibilityEye state={setVisibility} onToggle={cycleSetVisibility} />
									</div>
									<input
										ref={inputNameRef}
										type="text"
										id={`trait-set-name-${traitSetID}`}
										name="traitSetName"
										value={name}
										onChange={(e) => setName(e.target.value)}
									/>
								</div>

								{!isName && dieDistributionTally && (
									<div className="editor-die-tally" aria-label="Die distribution">
										<span className="editor-die-tally-label">Dice</span>
										<span className="editor-die-tally-values">{dieDistributionTally}</span>
									</div>
								)}

								{!isName && selectedPillar !== '__custom__' && !isCustomPillar ? (
									<div className="editor-grid-2">
										{renderStyleField()}
										<div className="editor-field">
											<label htmlFor={`trait-set-${traitSetID}-pillar-select`}>Pillar</label>
											{renderPillarSelect()}
										</div>
									</div>
								) : (
									<>
										{!isName && renderStyleField()}
										<div className="editor-field">
											<label htmlFor={`trait-set-${traitSetID}-pillar-select`}>Pillar</label>
											<div className="editor-row-inline">
												{renderPillarSelect('flex-1')}
												{(selectedPillar === '__custom__' || isCustomPillar) && (
													<input
														type="text"
														id={`trait-set-${traitSetID}-pillar-custom`}
														name="setPillarCustom"
														value={setPillar}
														onChange={(e) => setSetPillar(e.target.value)}
														placeholder="Custom pillar..."
														className="flex-1"
														aria-label="Custom pillar name"
													/>
												)}
											</div>
										</div>
									</>
								)}

								{!isName && styleBody === 'subtrait-columns' && (
									<div className="editor-field">
										<div className="editor-checkbox-row">
											<input
												type="checkbox"
												id={`trait-set-${traitSetID}-branch-arrows`}
												name="branchArrows"
												checked={branchArrows}
												onChange={(e) => setBranchArrows(e.target.checked)}
											/>
											<label htmlFor={`trait-set-${traitSetID}-branch-arrows`}>Connecting arrows</label>
										</div>
									</div>
								)}

								{(styleBody === 'curiosity' || Boolean(currentSetRef)) && (
									<div className="editor-field">
										<label htmlFor={`trait-set-${traitSetID}-curiosity-ref`}>Linked Curiosity</label>
										<div className="editor-row-inline">
											<select
												id={`trait-set-${traitSetID}-curiosity-ref`}
												value={currentSetRef}
												onChange={(e) => setCurrentSetRef(e.target.value)}
												className="editor-select flex-1"
											>
												<option value="">None</option>
												{graph.linkableCuriosities.map((cur) => (
													<option key={cur.id} value={cur.id}>
														{cur.name || 'Unnamed'}
													</option>
												))}
											</select>
											{currentSetRef && (
												<button
													type="button"
													className="btn-step"
													title="Explore linked curiosity"
													aria-label="Explore linked curiosity"
													onClick={(e) => {
														e.stopPropagation();
														graph.exploreCuriosity(currentSetRef);
													}}
												>
													<Lightbulb className="size-[1em]" aria-hidden="true" />
												</button>
											)}
										</div>
									</div>
								)}

								<TraitSetEditorDice />

								{!isName && styleBody !== 'image' && styleBody !== 'pips' && (
									<div className="editor-field">
										<div className="editor-label">Set SFX</div>
										{setSfxItems.length > 0 && (
											<div className="editor-set-sfx-list">
												{setSfxItems.map(({ idx, sfx }) => {
													const pp = resolvePpDelta(sfx);
													const dice = ratingDice(resolveRating(sfx));
													const altText = pp !== 0 && dice[0] > 0 ? `d${dice[0]} ${pp > 0 ? `+${pp}` : pp} PP` : '';
													return (
														<div key={`set-sfx-${idx}`} className="editor-set-sfx-item">
															<div className="editor-row-inline">
																<input
																	type="text"
																	className={cn('flex-1', FOCUS_RING)}
																	value={String(sfx.name || '')}
																	aria-label="Set SFX Name"
																	onChange={(e) => updateSetSfx(idx, { name: e.target.value })}
																	onBlur={(e) => {
																		if (!e.target.value.trim()) updateSetSfx(idx, { name: 'SFX' });
																	}}
																	onClick={(e) => e.stopPropagation()}
																/>
																{altText && <span className="editor-set-sfx-badge">{altText}</span>}
																<button
																	type="button"
																	className={cn('editor-subtrait-delete transition-colors', FOCUS_RING)}
																	onClick={(e) => {
																		e.stopPropagation();
																		removeSetSfx(idx);
																	}}
																	title={`Remove ${sfx.name || 'SFX'}`}
																	aria-label={`Remove ${sfx.name || 'SFX'}`}
																>
																	<Trash2 className="size-[1em]" aria-hidden="true" />
																</button>
															</div>
															<Textarea
																className={FOCUS_RING}
																value={String(sfx.description || '')}
																aria-label={`${sfx.name || 'Set SFX'} Description`}
																onChange={(e) => updateSetSfx(idx, { description: e.target.value })}
																rows={2}
																placeholder="SFX effect"
																onClick={(e) => e.stopPropagation()}
															/>
														</div>
													);
												})}
											</div>
										)}
										<SfxComposerBar idPrefix={`set-sfx-builder-${traitSetID}`} onAddSfx={addSetSfx} />
									</div>
								)}

								<TraitSetEditorImage />

								{styleBody === 'pips' && (
									<div className="editor-field">
										<div className="editor-label">Pip Track Settings</div>
										<div className="editor-row-inline mb-md">
											<div className="flex-1">
												<label htmlFor={`trait-set-${traitSetID}-pip-count`} className="editor-sub-label">
													Total Pips
												</label>
												<input
													type="number"
													id={`trait-set-${traitSetID}-pip-count`}
													name="pipCount"
													min="1"
													max="100"
													value={pipCount}
													onChange={(e) => setPipCount(Number(e.target.value))}
													inputMode="numeric"
												/>
											</div>
											<div className="flex-1">
												<label htmlFor={`trait-set-${traitSetID}-pip-per-row`} className="editor-sub-label">
													Pips Per Row
												</label>
												<div className="num-stepper">
													<button
														type="button"
														className="btn-step"
														onClick={(e) => {
															e.stopPropagation();
															setPipsPerRow(Math.max(1, pipsPerRow - 1));
														}}
														disabled={pipsPerRow <= 1}
														title="Fewer pips per row"
														aria-label="Fewer pips per row"
													>
														-
													</button>
													<input
														type="number"
														id={`trait-set-${traitSetID}-pip-per-row`}
														name="pipsPerRow"
														min="1"
														max="20"
														value={pipsPerRow}
														onChange={(e) => setPipsPerRow(Number(e.target.value))}
														inputMode="numeric"
														aria-label="Pips per row"
													/>
													<button
														type="button"
														className="btn-step"
														onClick={(e) => {
															e.stopPropagation();
															setPipsPerRow(Math.min(20, pipsPerRow + 1));
														}}
														title="More pips per row"
														aria-label="More pips per row"
													>
														+
													</button>
												</div>
											</div>
										</div>
										<div className="mb-md">
											<label htmlFor={`trait-set-${traitSetID}-pip-filled`} className="editor-sub-label">
												Filled Pips
											</label>
											<div className="num-stepper">
												<button
													type="button"
													className="btn-step"
													onClick={(e) => {
														e.stopPropagation();
														setPipsFilled(Math.max(0, pipsFilled - 1));
													}}
													disabled={pipsFilled <= 0}
													title="Unfill a pip"
													aria-label="Unfill a pip"
												>
													-
												</button>
												<input
													type="number"
													id={`trait-set-${traitSetID}-pip-filled`}
													name="pipsFilled"
													min="0"
													max={pipCount}
													value={pipsFilled}
													onChange={(e) => setPipsFilled(Number(e.target.value))}
													inputMode="numeric"
													aria-label="Filled pips"
												/>
												<button
													type="button"
													className="btn-step"
													onClick={(e) => {
														e.stopPropagation();
														setPipsFilled(Math.min(pipCount, pipsFilled + 1));
													}}
													title="Fill a pip"
													aria-label="Fill a pip"
												>
													+
												</button>
											</div>
										</div>
										<div className="editor-checkbox-row">
											<input
												type="checkbox"
												id={`trait-set-${traitSetID}-pips-connected`}
												name="pipsConnected"
												checked={pipsConnected}
												onChange={(e) => setPipsConnected(e.target.checked)}
											/>
											<label htmlFor={`trait-set-${traitSetID}-pips-connected`}>Connect pips</label>
										</div>
										<div className="editor-checkbox-row mt-sm">
											<input
												type="checkbox"
												id={`trait-set-${traitSetID}-pip-labels`}
												name="pipLabels"
												checked={pipLabels}
												onChange={(e) => setPipLabels(e.target.checked)}
											/>
											<label
												htmlFor={`trait-set-${traitSetID}-pip-labels`}
												title="Name a pip per row: rows render as bubble-plus-label entries"
											>
												Labels
											</label>
										</div>
									</div>
								)}

								<details
									className="editor-group editor-disclosure"
									open={detailsPrintOpen}
									onToggle={(e) => setDetailsPrintOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Details &amp; Print</summary>

									{styleBody !== 'pips' && !isName && (
										<div className="editor-field">
											<div className="editor-row-between">
												<label htmlFor={`trait-set-reserved-slots-${traitSetID}`} className="m-0">
													Print Slots
												</label>
												<div className="num-stepper">
													<button
														type="button"
														className="btn-step"
														onClick={(e) => {
															e.stopPropagation();
															setReservedSlots(Math.max(0, (reservedSlots === '' ? 1 : reservedSlots) - 1));
														}}
														disabled={reservedSlots === '' || reservedSlots <= 0}
														title="Fewer reserved slots"
														aria-label="Fewer reserved slots"
													>
														-
													</button>
													<input
														type="number"
														id={`trait-set-reserved-slots-${traitSetID}`}
														name="reservedSlots"
														min="0"
														max="25"
														value={reservedSlots}
														onChange={(e) => {
															const v = e.target.value;
															setReservedSlots(v === '' ? '' : Number(v));
														}}
														placeholder="Auto"
														inputMode="numeric"
														aria-label="Reserved slots for print"
													/>
													<button
														type="button"
														className="btn-step"
														onClick={(e) => {
															e.stopPropagation();
															setReservedSlots((reservedSlots === '' ? 0 : reservedSlots) + 1);
														}}
														title="More reserved slots"
														aria-label="More reserved slots"
													>
														+
													</button>
												</div>
											</div>
										</div>
									)}

									<div className="editor-field">
										<label htmlFor={`trait-set-desc-${traitSetID}`}>Description</label>
										<Textarea
											id={`trait-set-desc-${traitSetID}`}
											name="traitSetDescription"
											className={FOCUS_RING}
											value={description}
											onChange={(e) => setDescription(e.target.value)}
											rows={2}
										/>
									</div>

									{!isName && (
										<div className="editor-field">
											<TagEditor
												value={tags}
												onChange={setTags}
												inputId={`trait-set-tags-${traitSetID}`}
												label="Tags"
											/>
										</div>
									)}
								</details>

								{restorableTraitNames.length > 0 && (
									<div className="editor-field">
										<div className="editor-label">Restore Removed Traits</div>
										<div className="editor-button-group flex-wrap">
											{restorableTraitNames.map((tname) => (
												<button
													key={`restore-${tname}`}
													type="button"
													className="editor-group-btn"
													onClick={(e) => {
														e.stopPropagation();
														restoreTrait(tname);
													}}
													title={`Restore ‘${tname}’ from the template`}
												>
													<Undo2 className="size-[1em]" aria-hidden="true" /> {tname}
												</button>
											))}
										</div>
										<div className="editor-hint">Template traits not on this sheet — restoring clears the removal.</div>
									</div>
								)}
							</details>

							{hasLabelContent && (
								<details
									className="editor-group editor-disclosure"
									open={labelsDetailsOpen}
									onToggle={(e) => setLabelsDetailsOpen(e.currentTarget.open)}
								>
									<summary className={cn('editor-group-title', FOCUS_RING)}>Labels</summary>

									{styleBody === 'subtrait-columns' && (
										<div className="editor-field">
											<div className="editor-label">Branch Headings</div>
											<div className="editor-row-inline mt-sm">
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-sub-left`} className="editor-sub-label">
														Left Heading
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-sub-left`}
														name="subHeadingLeft"
														value={styleLabel('left')}
														onChange={(e) => setStyleLabel('left', e.target.value)}
														placeholder={styleLabelPlaceholder('left')}
													/>
												</div>
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-sub-right`} className="editor-sub-label">
														Right Heading
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-sub-right`}
														name="subHeadingRight"
														value={styleLabel('right')}
														onChange={(e) => setStyleLabel('right', e.target.value)}
														placeholder={styleLabelPlaceholder('right')}
													/>
												</div>
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-sub-center`} className="editor-sub-label">
														Center Heading
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-sub-center`}
														name="subHeadingCenter"
														value={styleLabel('center')}
														onChange={(e) => setStyleLabel('center', e.target.value)}
														placeholder={styleLabelPlaceholder('center')}
													/>
												</div>
											</div>
										</div>
									)}

									{styleBody === 'dice-count' && (
										<div className="editor-field">
											<div className="editor-label">Count Headings</div>
											<div className="editor-row-inline mt-sm">
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-rating-label`} className="editor-sub-label">
														Rating Label
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-rating-label`}
														name="diceCountRatingLabel"
														value={styleLabel('rating')}
														onChange={(e) => setStyleLabel('rating', e.target.value)}
														placeholder={styleLabelPlaceholder('rating')}
													/>
												</div>
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-dice-label`} className="editor-sub-label">
														Count Label
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-dice-label`}
														name="diceCountDiceLabel"
														value={styleLabel('dice')}
														onChange={(e) => setStyleLabel('dice', e.target.value)}
														placeholder={styleLabelPlaceholder('dice')}
													/>
												</div>
											</div>
										</div>
									)}

									{styleBody === 'three-column-table' && (
										<div className="editor-field">
											<div className="editor-label">Column Headings</div>
											<div className="editor-row-inline mt-sm">
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-col1`} className="editor-sub-label">
														Column 1
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-col1`}
														name="tableHeadingCol1"
														value={styleLabel('col1')}
														onChange={(e) => setStyleLabel('col1', e.target.value)}
														placeholder={styleLabelPlaceholder('col1')}
													/>
												</div>
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-col2`} className="editor-sub-label">
														Column 2
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-col2`}
														name="tableHeadingCol2"
														value={styleLabel('col2')}
														onChange={(e) => setStyleLabel('col2', e.target.value)}
														placeholder={styleLabelPlaceholder('col2')}
													/>
												</div>
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-col3`} className="editor-sub-label">
														Column 3
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-col3`}
														name="tableHeadingCol3"
														value={styleLabel('col3')}
														onChange={(e) => setStyleLabel('col3', e.target.value)}
														placeholder={styleLabelPlaceholder('col3')}
													/>
												</div>
											</div>
										</div>
									)}

									{styleBody === 'paired-slots' && (
										<div className="editor-field">
											<div className="editor-label">Slot Headings</div>
											<div className="editor-row-inline mt-sm">
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-slot0`} className="editor-sub-label">
														First Slot
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-slot0`}
														name="pairedSlotLabel0"
														value={styleLabel('slot0')}
														onChange={(e) => setStyleLabel('slot0', e.target.value)}
														placeholder={styleLabelPlaceholder('slot0')}
													/>
												</div>
												<div className="flex-1">
													<label htmlFor={`trait-set-${traitSetID}-slot1`} className="editor-sub-label">
														Second Slot
													</label>
													<input
														type="text"
														id={`trait-set-${traitSetID}-slot1`}
														name="pairedSlotLabel1"
														value={styleLabel('slot1')}
														onChange={(e) => setStyleLabel('slot1', e.target.value)}
														placeholder={styleLabelPlaceholder('slot1')}
													/>
												</div>
											</div>
										</div>
									)}

									{styleBody !== 'pips' && (
										<div className="editor-field">
											<div className="editor-label">Nouns</div>
											<div className="editor-row-inline">
												<div className="flex-1">
													<label htmlFor={`trait-set-noun-singular-${traitSetID}`} className="editor-sub-label">
														Singular
													</label>
													<input
														type="text"
														id={`trait-set-noun-singular-${traitSetID}`}
														name="noun"
														value={noun}
														onChange={(e) => setNoun(e.target.value)}
														placeholder="Trait"
													/>
												</div>
												<div className="flex-1">
													<label htmlFor={`trait-set-noun-plural-${traitSetID}`} className="editor-sub-label">
														Plural
													</label>
													<input
														type="text"
														id={`trait-set-noun-plural-${traitSetID}`}
														name="plural"
														value={plural}
														onChange={(e) => setPlural(e.target.value)}
														placeholder="Traits"
													/>
												</div>
											</div>
										</div>
									)}

									{(traitArrayMode === 'ring' || Boolean(ringNoun)) && (
										<div className="editor-field">
											<label htmlFor={`trait-set-${traitSetID}-ring-noun`}>Ring Die Noun</label>
											<input
												type="text"
												id={`trait-set-${traitSetID}-ring-noun`}
												name="ringNoun"
												value={ringNoun}
												onChange={(e) => setRingNoun(e.target.value)}
												placeholder="Trait"
											/>
										</div>
									)}

									{hasTrackPart && (
										<div className="editor-field">
											<label htmlFor={`trait-set-${traitSetID}-track-label-words`}>Track Label</label>
											<input
												type="text"
												id={`trait-set-${traitSetID}-track-label-words`}
												name="trackLabelWords"
												value={trackLabel}
												onChange={(e) => setTrackLabel(e.target.value)}
												placeholder="Track"
											/>
										</div>
									)}

									{hasCounterTrait && (
										<div className="editor-field">
											<div className="editor-label">Counter Column</div>
											<div className="editor-row-inline mt-sm">
												<label htmlFor={`trait-set-${traitSetID}-counter-label`} className="editor-sub-label">
													Header Label:
												</label>
												<input
													type="text"
													id={`trait-set-${traitSetID}-counter-label`}
													name="counterLabel"
													value={counterLabel}
													onChange={(e) => setCounterLabel(e.target.value)}
													placeholder="Count"
													className="editor-input-short"
												/>
											</div>
										</div>
									)}
								</details>
							)}

							<details className="editor-group" open>
								<summary className={cn('editor-group-title', FOCUS_RING)}>Layout</summary>

								<div className="editor-field">
									<div className="editor-label">Set Header</div>
									<div className="editor-button-group">
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												headerMode === 'sidebar' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={headerMode === 'sidebar'}
											onClick={(e) => {
												e.stopPropagation();
												setHeaderMode('sidebar');
											}}
											title="Sidebar header"
										>
											Sidebar
										</button>
										<button
											type="button"
											className={cn('editor-group-btn transition-colors', headerMode === 'top' && 'active', FOCUS_RING)}
											aria-pressed={headerMode === 'top'}
											onClick={(e) => {
												e.stopPropagation();
												setHeaderMode('top');
											}}
											title="Top bar header"
										>
											Top
										</button>
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												headerMode === 'bottom' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={headerMode === 'bottom'}
											onClick={(e) => {
												e.stopPropagation();
												setHeaderMode('bottom');
											}}
											title="Bottom bar header"
										>
											Bottom
										</button>
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												headerMode === 'none' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={headerMode === 'none'}
											onClick={(e) => {
												e.stopPropagation();
												setHeaderMode('none');
											}}
											title="Remove header"
										>
											<EyeOff className="size-[1em]" aria-hidden="true" /> None
										</button>
									</div>
									<div className="editor-button-group mt-sm">
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												headerAlign === 'left' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={headerAlign === 'left'}
											onClick={(e) => {
												e.stopPropagation();
												setHeaderAlign('left');
											}}
											title="Align left"
										>
											Left
										</button>
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												headerAlign === 'center' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={headerAlign === 'center'}
											onClick={(e) => {
												e.stopPropagation();
												setHeaderAlign('center');
											}}
											title="Align center"
										>
											Center
										</button>
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												headerAlign === 'right' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={headerAlign === 'right'}
											onClick={(e) => {
												e.stopPropagation();
												setHeaderAlign('right');
											}}
											title="Align right"
										>
											Right
										</button>
									</div>
								</div>

								<div className="editor-field">
									<div className="editor-label">Vertical Align</div>
									<div className="editor-button-group">
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												verticalAlign === 'top' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={verticalAlign === 'top'}
											onClick={(e) => {
												e.stopPropagation();
												setVerticalAlign('top');
											}}
										>
											Top
										</button>
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												verticalAlign === 'center' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={verticalAlign === 'center'}
											onClick={(e) => {
												e.stopPropagation();
												setVerticalAlign('center');
											}}
										>
											Center
										</button>
										<button
											type="button"
											className={cn(
												'editor-group-btn transition-colors',
												verticalAlign === 'bottom' && 'active',
												FOCUS_RING,
											)}
											aria-pressed={verticalAlign === 'bottom'}
											onClick={(e) => {
												e.stopPropagation();
												setVerticalAlign('bottom');
											}}
										>
											Bottom
										</button>
									</div>
								</div>

								<TraitSetEditorLayout />

								<TraitSetEditorRing />

								{allowsTraitColumns && styleBody !== 'pips' && (
									<div className="editor-field">
										<label htmlFor={`trait-set-${traitSetID}-columns`}>Columns</label>
										<select
											id={`trait-set-${traitSetID}-columns`}
											name="traitColumns"
											value={traitColumns}
											onChange={(e) => setTraitColumns(Number(e.target.value))}
										>
											<option value={1}>1 Column</option>
											<option value={2}>2 Columns</option>
											<option value={3}>3 Columns</option>
										</select>
									</div>
								)}

								{styleBody === 'die-rows' && (
									<div className="editor-field">
										<div className="editor-label">Label Position</div>
										<div className="editor-button-group">
											<button
												type="button"
												className={cn(
													'editor-group-btn transition-colors',
													labelPosition === 'horizontal' && 'active',
													FOCUS_RING,
												)}
												aria-pressed={labelPosition === 'horizontal'}
												onClick={(e) => {
													e.stopPropagation();
													setLabelPosition('horizontal');
												}}
											>
												Horizontal
											</button>
											<button
												type="button"
												className={cn(
													'editor-group-btn transition-colors',
													labelPosition === 'vertical' && 'active',
													FOCUS_RING,
												)}
												aria-pressed={labelPosition === 'vertical'}
												onClick={(e) => {
													e.stopPropagation();
													setLabelPosition('vertical');
												}}
											>
												Vertical
											</button>
										</div>
									</div>
								)}
							</details>
						</div>
					</div>
				</div>

				{!standalone && <TraitSetEditorConfirm />}
			</aside>
		</TraitSetEditorProvider>
	);
}

export default TraitSetEditor;
