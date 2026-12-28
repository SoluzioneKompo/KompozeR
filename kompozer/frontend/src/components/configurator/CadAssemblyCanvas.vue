<script setup lang="ts">
/** Scaled 2D front view of the assembled unit, with zoom controls. */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AssemblyGeometry } from '@/utils/cadAssembly';
import { formatCm } from '@/utils/cadFormat';

const props = defineProps<{ assembly: AssemblyGeometry }>();

const { t } = useI18n();

const ASSEMBLY_BASE_SCALE_PX_PER_MM = 0.6;
const assemblyZoom = ref(1);
const canvasScrollRef = ref<HTMLElement | null>(null);

/** True-scale width (px) of the assembly drawing at zoom 1. */
const assemblyBaseWidthPx = computed(() => Math.max(200, props.assembly.totalWidthMm * ASSEMBLY_BASE_SCALE_PX_PER_MM));
/** Rendered width (px) after applying the current zoom level. */
const assemblyFrameWidthPx = computed(() => assemblyBaseWidthPx.value * assemblyZoom.value);
const assemblyZoomPercent = computed(() => Math.round(assemblyZoom.value * 100));

function zoomIn(): void {
  assemblyZoom.value = Math.min(3, Math.round((assemblyZoom.value + 0.25) * 100) / 100);
}

function zoomOut(): void {
  assemblyZoom.value = Math.max(0.1, Math.round((assemblyZoom.value - 0.25) * 100) / 100);
}

function zoomReset(): void {
  assemblyZoom.value = 1;
}

/** Shrinks (or grows) the drawing so the whole width fits the visible panel without horizontal scrolling. */
function zoomFit(): void {
  const containerWidth = canvasScrollRef.value?.clientWidth ?? 0;
  if (containerWidth <= 0) {
    return;
  }
  assemblyZoom.value = Math.max(0.1, Math.round((containerWidth / assemblyBaseWidthPx.value) * 100) / 100);
}
</script>

<template>
  <section class="canvas-section">
    <header class="canvas-section__header">
      <div>
        <h3>{{ t('cad.schema.title') }}</h3>
        <p class="mini muted">{{ t('cad.schema.subtitle') }}</p>
      </div>
      <div class="assembly-zoom-controls">
        <button
          type="button"
          class="btn btn--light btn--small"
          :aria-label="t('cad.schema.zoomOut')"
          @click="zoomOut"
        >&minus;</button>
        <button
          type="button"
          class="btn btn--light btn--small assembly-zoom-percent"
          :aria-label="t('cad.schema.zoomReset')"
          @click="zoomReset"
        >{{ assemblyZoomPercent }}%</button>
        <button
          type="button"
          class="btn btn--light btn--small"
          :aria-label="t('cad.schema.zoomIn')"
          @click="zoomIn"
        >+</button>
        <button
          type="button"
          class="btn btn--light btn--small"
          @click="zoomFit"
        >{{ t('cad.schema.zoomFit') }}</button>
      </div>
    </header>

    <div class="canvas-scroll" ref="canvasScrollRef">
      <div class="assembly-frame" :style="{ width: `${assemblyFrameWidthPx}px` }">
        <svg
          class="assembly-svg"
          :viewBox="`0 0 ${assembly.totalWidthMm} ${assembly.totalHeightMm}`"
          preserveAspectRatio="xMinYMax meet"
          role="img"
          :aria-label="t('cad.schema.title')"
        >
          <rect
            v-for="(piece, idx) in assembly.pieces"
            :key="`piece-${idx}`"
            :class="`assembly-piece assembly-piece--${piece.kind}`"
            :x="piece.xMm"
            :y="assembly.totalHeightMm - piece.topMm"
            :width="piece.widthMm"
            :height="piece.topMm - piece.bottomMm"
          />
          <text
            v-for="piece in assembly.pieces.filter((p) => p.kind === 'shelf')"
            :key="`label-${piece.xMm}-${piece.bottomMm}`"
            class="assembly-label"
            :x="piece.xMm + piece.widthMm / 2"
            :y="assembly.totalHeightMm - piece.topMm - 4"
            text-anchor="middle"
          >{{ formatCm(piece.bottomMm) }}</text>
        </svg>

        <div class="assembly-column-labels">
          <span
            v-for="label in assembly.columnLabels"
            :key="`col-label-${label.index}`"
            class="assembly-column-label"
            :style="{ left: `${(label.centerXMm / assembly.totalWidthMm) * 100}%` }"
          >
            {{ t('cad.designStep.columnLabel', { n: label.index + 1 }) }} - {{ formatCm(label.shelfWidthMm) }}
          </span>
        </div>
      </div>
    </div>
  </section>
</template>
