<script setup lang="ts">
/** Mounts the 3D scene. Loaded on demand: it brings three.js with it. */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Category } from '@/types/cad';
import type { AssemblyGeometry } from '@/utils/cadAssembly';
import { CadScene } from '@/scene/cadScene';

const props = defineProps<{
  assembly: AssemblyGeometry;
  category: Category | null;
  depthMm: number | null;
  activeColumnIndex: number | null;
  activeSpineIndex: number | null;
}>();
const emit = defineEmits<{ 'select-column': [columnIndex: number]; unsupported: [] }>();

const { t } = useI18n();

const viewport = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const labels = ref<HTMLElement | null>(null);

let scene: CadScene | null = null;
let observer: ResizeObserver | null = null;

/** The container's CSS padding is the area covered by the panel and the top bar. */
function measure(): void {
  const element = viewport.value;
  if (!element) return;
  const style = getComputedStyle(element);
  scene?.resize(element.clientWidth, element.clientHeight, {
    top: parseFloat(style.paddingTop),
    right: parseFloat(style.paddingRight),
    bottom: parseFloat(style.paddingBottom),
    left: parseFloat(style.paddingLeft),
  });
}

function updateUnit(): void {
  const { assembly, category, depthMm } = props;
  scene?.setUnit(category && depthMm && assembly.columnLabels.length > 0 ? { assembly, category, depthMm } : null);
}

function updateActive(): void {
  scene?.setActive(props.activeColumnIndex, props.activeSpineIndex);
}

onMounted(() => {
  if (!viewport.value || !canvas.value || !labels.value) return;
  try {
    scene = new CadScene(canvas.value, labels.value, (columnIndex) => emit('select-column', columnIndex));
  } catch {
    emit('unsupported');
    return;
  }
  measure();
  updateUnit();
  updateActive();
  observer = new ResizeObserver(measure);
  observer.observe(viewport.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  scene?.dispose();
  scene = null;
});

watch(() => [props.assembly, props.category, props.depthMm], updateUnit);
watch(() => [props.activeColumnIndex, props.activeSpineIndex], updateActive);

defineExpose({
  zoomIn: () => scene?.zoomIn(),
  zoomOut: () => scene?.zoomOut(),
  fit: () => scene?.fit(),
});
</script>

<template>
  <div ref="viewport" class="cad-stage__viewport cad-stage__viewport--scene">
    <canvas ref="canvas" class="cad-stage__canvas" role="img" :aria-label="t('cad.schema.title')" />
    <div ref="labels" class="cad-marks" aria-hidden="true" />
  </div>
</template>
