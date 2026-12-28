<script setup lang="ts">
/**
 * Room with the unit in it, plus the view buttons. The unit is shown in 3D; the
 * flat drawing takes over when WebGL or the 3D code is not available.
 */
import { computed, defineAsyncComponent, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Category } from '@/types/cad';
import type { AssemblyGeometry } from '@/utils/cadAssembly';
import CadDrawing from '@/components/configurator/CadDrawing.vue';
import CadIcon from '@/components/configurator/CadIcon.vue';

const props = defineProps<{
  assembly: AssemblyGeometry;
  category: Category | null;
  depthMm: number | null;
  activeColumnIndex: number | null;
  activeSpineIndex: number | null;
  /** Shown until there are columns to draw. */
  emptyMessage: string;
}>();
const emit = defineEmits<{ 'select-column': [columnIndex: number] }>();

const { t } = useI18n();

const isFlat = ref(false);
const CadScene = defineAsyncComponent({
  loader: () => import('@/components/configurator/CadScene.vue'),
  onError: (_error, _retry, fail) => {
    isFlat.value = true;
    fail();
  },
});

interface StageView {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
}
const view = ref<StageView | null>(null);
const hasColumns = computed(() => props.assembly.columnLabels.length > 0);
</script>

<template>
  <section class="cad-stage" :aria-label="t('cad.schema.title')">
    <CadDrawing
      v-if="isFlat"
      ref="view"
      :assembly="assembly"
      :active-column-index="activeColumnIndex"
      :active-spine-index="activeSpineIndex"
      @select-column="emit('select-column', $event)"
    />
    <CadScene
      v-else
      ref="view"
      :assembly="assembly"
      :category="category"
      :depth-mm="depthMm"
      :active-column-index="activeColumnIndex"
      :active-spine-index="activeSpineIndex"
      @select-column="emit('select-column', $event)"
      @unsupported="isFlat = true"
    />

    <p v-if="!hasColumns" class="cad-stage__empty">{{ emptyMessage }}</p>

    <div v-if="hasColumns" class="cad-tools">
      <button type="button" class="cad-round" :aria-label="t('cad.schema.zoomIn')" :title="t('cad.schema.zoomIn')" @click="view?.zoomIn()">
        <CadIcon name="plus" />
      </button>
      <button type="button" class="cad-round" :aria-label="t('cad.schema.zoomOut')" :title="t('cad.schema.zoomOut')" @click="view?.zoomOut()">
        <CadIcon name="minus" />
      </button>
      <button type="button" class="cad-round" :aria-label="t('cad.schema.zoomFit')" :title="t('cad.schema.zoomFit')" @click="view?.fit()">
        <CadIcon name="fit" />
      </button>
    </div>
  </section>
</template>
