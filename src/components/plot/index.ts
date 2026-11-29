export { renderAxes } from './axes.ts'
export { renderAnnotations } from './annotations.ts'
export { renderPlotCrossbar, removePlotCrossbar, setPlotCrossbar } from './crossbar.ts'
export {
  datasetIdentifier,
  datasetMatchesIdentifier,
  extractLinearParams,
  formatLinearExpr,
  getDatasetRawMinMax,
  getProcessedDataset,
  getRawDatasetCoords,
  invalidateDatasetCache,
  isSeriesLegendText,
} from './dataset.ts'
export { drawPlot, updatePlotVisual } from './drawPlot.ts'
export {
  buildGroupDragItems,
  capturePointerForDrag,
  getActiveDrag,
  initPlotDragListeners,
  isGroupDragActive,
  setActiveGroupDrag,
  startGroupDrag,
  startPlotDrag,
} from './drag.ts'
export type { GroupDragItem } from './drag.ts'
export { getSelectableObjects, hitTestAxisArea, hitTestAxisTitleMargin, hitTestGraph, isInsidePlotArea } from './hitTest.ts'
export { renderLegend } from './legend.ts'
export {
  addDatasetToPlot,
  clearAllPlots,
  createDefaultPlot,
  createPlot,
  getNextAutoRenewColor,
  loadSmpProject,
  removeDatasetFromAllPlots,
  removeDatasetFromPlot,
  setupPlotFileDrop,
  setPlotFileDropHandler,
  wirePlotInteractions,
} from './lifecycle.ts'
export { isMaskingMode, isReadValueMode, isTrimmingMode, setMaskingMode, setReadValueMode, setTrimmingMode } from './modes.ts'
export {
  alignSelectedObjects,
  clearMarqueeSelection,
  clearObjectSelection,
  copySelectedObjects,
  cutSelectedObjects,
  deleteSelectedObjects,
  duplicateSelectedObjects,
  getExplicitSelectedPlotSvg,
  getMultiSelectedSvgs,
  getPlotDisplayMode,
  getPlotSvgFromElement,
  getSelectedAnnotationIndex,
  getSelectedLegendIndex,
  getSelectedObjects,
  getSelectedPlotSvg,
  hasObjectClipboard,
  isMultiSelected,
  isObjectSelected,
  nudgeSelectedObjects,
  pasteClipboardObjects,
  reorderSelectedObjects,
  setLastSelectedPlotSvg,
  setMarqueeSelection,
  setObjectSelection,
  setPlotDisplayMode,
  setSelectedAnnotationIndex,
  setSelectedLegendIndex,
  setSelectedPlotSvg,
  subscribeSelectionState,
  syncPlotDisplayMode,
  toggleObjectSelection,
  updateSelectionBorder,
} from './selection.ts'
export type { AlignMode, SelectableObject } from './selection.ts'
export { renderSeries } from './series.ts'
export {
  SMP_SCALE,
  canClearAxis,
  captureWorkspaceDigest,
  clearPlotScale,
  computeVisiblePlotCenterMm,
  ensureSmpDoc,
  exportPlotToSmpDoc,
  getAllPlotSvgs,
  getPlotBaseScale,
  getPlotDatasets,
  getPlotLimits,
  getPlotSmpDoc,
  getSvgRectForSmpDoc,
  setAxisSync,
  getTargetPlotSvgs,
  hasIndependentRAxis,
  hasIndependentUAxis,
  makeDefaultPlotDoc,
  setPlotBaseScale,
  setPlotSmpDoc,
  setPlotSmpMeta,
  syncDocGeometry,
} from './smpDoc.ts'
export {
  activeSvgs,
  allDatasets,
  autoScaleSvgs,
  getPlotOverlay,
  incBoxCount,
  resetBoxCount,
  svgBaseScaleMap,
  svgCrossbarMap,
  svgDataMap,
  svgOverlayMap,
  svgSmpDocMap,
  svgSmpMetaMap,
  syncPlotOverlay,
} from './state.ts'
export {
  BORDER_TOL,
  PLOT_MARGIN,
  createOverlayEl,
  createSVGElement,
  distToSeg,
  hitsRectBorder,
  snapToGridThreshold,
  starPoints,
} from './svg.ts'
export { initSelectionLayer, requestSelectionLayerRender } from './selectionLayer.ts'
export type { PlotRenderContext } from './svg.ts'
export { createSeriesIcon, createSeriesSymbol, getLineDashArray } from './symbols.ts'
export {
  getActiveTransDrag,
  isPropertyTabMode,
  renderDatasetTransformOverlays,
  setPropertyDialogTarget,
} from './transform.ts'