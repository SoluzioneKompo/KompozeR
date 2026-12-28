<script setup lang="ts">
/**
 * Full-bleed drawing of the unit standing on the floor, scaled to the room left
 * free by the panel (the container's CSS padding), with zoom controls.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { POST_WIDTH_MM, type AssemblyGeometry, type AssemblyPiece } from '@/utils/cadAssembly';
import { formatCm } from '@/utils/cadFormat';
import CadIcon from '@/components/configurator/CadIcon.vue';

/** Smallest area shown (mm), so that small units keep a believable size. */
const MIN_VIEW_WIDTH_MM = 1200;
const MIN_VIEW_HEIGHT_MM = 1300;
/** Height (mm) of the outline standing in for a column without shelves. */
const EMPTY_COLUMN_HEIGHT_MM = 900;
/** Room below the floor line for the column labels (px). */
const LABELS_HEIGHT_PX = 44;
const MIN_LABEL_WIDTH_PX = 38;
const MIN_LABEL_HEIGHT_PX = 8;
const MAX_ZOOM = 4;

const props = defineProps<{
  assembly: AssemblyGeometry;
  activeColumnIndex: number | null;
  activeSpineIndex: number | null;
  /** Shown instead of the drawing until there are columns to draw. */
  emptyMessage: string;
}>();
const emit = defineEmits<{ 'select-column': [columnIndex: number] }>();

const { t } = useI18n();

const viewport = ref<HTMLElement | null>(null);
const box = ref({ width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 });
const zoom = ref(1);

function measure(): void {
  const element = viewport.value;
  if (!element) return;
  const style = getComputedStyle(element);
  box.value = {
    width: element.clientWidth,
    height: element.clientHeight,
    top: parseFloat(style.paddingTop),
    right: parseFloat(style.paddingRight),
    bottom: parseFloat(style.paddingBottom),
    left: parseFloat(style.paddingLeft),
  };
}

let observer: ResizeObserver | null = null;
onMounted(() => {
  measure();
  observer = new ResizeObserver(measure);
  if (viewport.value) observer.observe(viewport.value);
});
onBeforeUnmount(() => observer?.disconnect());

const hasColumns = computed(() => props.assembly.columnLabels.length > 0);

/** Pixel layout: every drawn element is derived from this scale and origin. */
const layout = computed(() => {
  const { width, height, top, right, bottom, left } = box.value;
  const svgWidth = width * zoom.value;
  const svgHeight = height * zoom.value;
  const freeWidth = Math.max(1, svgWidth - left - right);
  const freeHeight = Math.max(1, svgHeight - top - bottom - LABELS_HEIGHT_PX);
  const scale = Math.min(
    freeWidth / Math.max(props.assembly.totalWidthMm, MIN_VIEW_WIDTH_MM),
    freeHeight / Math.max(props.assembly.totalHeightMm, MIN_VIEW_HEIGHT_MM),
  );
  return {
    svgWidth,
    svgHeight,
    scale,
    originX: left + (freeWidth - props.assembly.totalWidthMm * scale) / 2,
    floorY: svgHeight - bottom - LABELS_HEIGHT_PX,
  };
});

const pieces = computed(() => {
  const { scale, originX, floorY } = layout.value;
  const { spineLeftXMm } = props.assembly;
  /**
   * Feet, uprights and terminals carry their own height, written to the right of
   * the post. Posts are split at every shelf of both neighbouring columns, so
   * the text never crosses a shelf.
   */
  const hasLabel = (piece: AssemblyPiece): boolean => {
    if (piece.kind === 'shelf' || (piece.topMm - piece.bottomMm) * scale < MIN_LABEL_HEIGHT_PX) return false;
    const nextSpineXMm = spineLeftXMm[spineLeftXMm.indexOf(piece.xMm) + 1];
    return nextSpineXMm == null || (nextSpineXMm - piece.xMm - POST_WIDTH_MM) * scale >= MIN_LABEL_WIDTH_PX;
  };
  return props.assembly.pieces.map((piece) => ({
    kind: piece.kind,
    x: originX + piece.xMm * scale,
    y: floorY - piece.topMm * scale,
    width: piece.widthMm * scale,
    height: (piece.topMm - piece.bottomMm) * scale,
    label: hasLabel(piece) ? formatCm(piece.topMm - piece.bottomMm) : '',
  }));
});

const columns = computed(() => {
  const { scale, originX, floorY } = layout.value;
  const heightMm = Math.max(props.assembly.totalHeightMm, EMPTY_COLUMN_HEIGHT_MM);
  return props.assembly.columnLabels.map((column) => ({
    index: column.index,
    x: originX + (column.centerXMm - column.widthMm / 2) * scale,
    y: floorY - heightMm * scale,
    width: column.widthMm * scale,
    height: heightMm * scale,
    centerX: originX + column.centerXMm * scale,
    isEmpty: column.isEmpty,
    widthLabel: column.widthMm * scale >= MIN_LABEL_WIDTH_PX ? formatCm(column.shelfWidthMm) : '',
  }));
});

const activeSpine = computed(() => {
  const xMm = props.activeSpineIndex == null ? undefined : props.assembly.spineLeftXMm[props.activeSpineIndex];
  if (xMm == null) return null;
  const { scale, originX, floorY } = layout.value;
  const heightMm = Math.max(props.assembly.totalHeightMm, EMPTY_COLUMN_HEIGHT_MM);
  const pad = 5;
  return {
    x: originX + xMm * scale - pad,
    y: floorY - heightMm * scale - pad,
    width: POST_WIDTH_MM * scale + pad * 2,
    height: heightMm * scale + pad,
  };
});

async function setZoom(value: number): Promise<void> {
  zoom.value = Math.min(MAX_ZOOM, Math.max(1, value));
  await nextTick();
  const element = viewport.value;
  if (!element) return;
  const { left, right, width } = box.value;
  const target = columns.value.find((column) => column.index === props.activeColumnIndex);
  element.scrollLeft = target
    ? target.centerX - (left + width - right) / 2
    : (element.scrollWidth - element.clientWidth) / 2;
  element.scrollTop = element.scrollHeight;
}
</script>

<template>
  <section class="cad-stage" :aria-label="t('cad.schema.title')">
    <div ref="viewport" class="cad-stage__viewport">
      <svg
        v-if="box.width > 0"
        class="cad-stage__svg"
        :width="layout.svgWidth"
        :height="layout.svgHeight"
        role="img"
        :aria-label="t('cad.schema.title')"
      >
        <rect class="cad-floor" x="0" :y="layout.floorY" :width="layout.svgWidth" :height="layout.svgHeight - layout.floorY" />
        <template v-if="hasColumns">
          <g
            v-for="column in columns"
            :key="`column-${column.index}`"
            class="cad-column"
            :class="{ 'cad-column--active': column.index === activeColumnIndex, 'cad-column--empty': column.isEmpty }"
            @click="emit('select-column', column.index)"
          >
            <rect class="cad-column__area" :x="column.x" :y="column.y" :width="column.width" :height="column.height" />
            <text class="cad-column__number" :x="column.centerX" :y="layout.floorY + 18" text-anchor="middle">{{ column.index + 1 }}</text>
            <text class="cad-column__width" :x="column.centerX" :y="layout.floorY + 34" text-anchor="middle">{{ column.widthLabel }}</text>
          </g>
          <g class="cad-pieces">
            <template v-for="(piece, index) in pieces" :key="`piece-${index}`">
              <rect
                class="cad-piece"
                :class="`cad-piece--${piece.kind}`"
                :x="piece.x"
                :y="piece.y"
                :width="piece.width"
                :height="piece.height"
              />
              <text v-if="piece.label" class="cad-piece__label" :x="piece.x + piece.width + 5" :y="piece.y + piece.height / 2" dominant-baseline="central">{{ piece.label }}</text>
            </template>
          </g>
          <rect v-if="activeSpine" class="cad-spine-highlight" v-bind="activeSpine" rx="4" />
        </template>
      </svg>
      <p v-if="!hasColumns" class="cad-stage__empty">{{ emptyMessage }}</p>
    </div>

    <div v-if="hasColumns" class="cad-tools">
      <button type="button" class="cad-round" :aria-label="t('cad.schema.zoomIn')" :title="t('cad.schema.zoomIn')" :disabled="zoom >= MAX_ZOOM" @click="setZoom(zoom + 0.5)">
        <CadIcon name="plus" />
      </button>
      <button type="button" class="cad-round" :aria-label="t('cad.schema.zoomOut')" :title="t('cad.schema.zoomOut')" :disabled="zoom <= 1" @click="setZoom(zoom - 0.5)">
        <CadIcon name="minus" />
      </button>
      <button type="button" class="cad-round" :aria-label="t('cad.schema.zoomFit')" :title="t('cad.schema.zoomFit')" :disabled="zoom === 1" @click="setZoom(1)">
        <CadIcon name="fit" />
      </button>
    </div>
  </section>
</template>
