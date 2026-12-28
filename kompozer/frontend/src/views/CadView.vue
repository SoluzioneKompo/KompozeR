<script setup lang="ts">
/** CAD configurator page: wires the CAD composables to the drawing and the configuration panel. */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useCad } from '@/composables/useCad';
import { useCadCatalog } from '@/composables/useCadCatalog';
import { useCadCollab } from '@/composables/useCadCollab';
import { useCadDesignState } from '@/composables/useCadDesignState';
import { useCadEditor } from '@/composables/useCadEditor';
import { useCadNextOptions } from '@/composables/useCadNextOptions';
import { useCadSteps } from '@/composables/useCadSteps';
import CadBomModal from '@/components/configurator/CadBomModal.vue';
import CadCategoryStep from '@/components/configurator/CadCategoryStep.vue';
import CadCollabModal from '@/components/configurator/CadCollabModal.vue';
import CadColumnsStep from '@/components/configurator/CadColumnsStep.vue';
import CadConfirmModal from '@/components/configurator/CadConfirmModal.vue';
import CadCreateCard from '@/components/configurator/CadCreateCard.vue';
import CadDepthStep from '@/components/configurator/CadDepthStep.vue';
import CadDesignStep from '@/components/configurator/CadDesignStep.vue';
import CadPanel from '@/components/configurator/CadPanel.vue';
import CadStage from '@/components/configurator/CadStage.vue';
import CadTerminalStep from '@/components/configurator/CadTerminalStep.vue';
import CadTopBar from '@/components/configurator/CadTopBar.vue';
import '@/assets/styles/cad.css';

const { t } = useI18n();
const route = useRoute();

const cad = useCad();
const {
  selected,
  detailLoading,
  createLoading,
  finalizeLoading,
  categoryLoading,
  depthLoading,
  columnPlanLoading,
  designLoading,
  resetLoading,
  error,
  loadDetail,
  createConfiguration,
  createName,
  finalizeSelected,
} = cad;

const nextOptions = useCadNextOptions(cad);
const { selectedGapByColumn, effectiveOptions, refreshAllNextOptions } = nextOptions;

const {
  joinCodeInput,
  joinLoading,
  collabMode,
  collabSessionCode,
  collabStatusLabel,
  collabParticipants,
  isCollabOwner,
  showCollabModal,
  startCollabLoading,
  startCollabSession,
  joinByCode,
  endCollabSession,
  copySessionCode,
  broadcastCollabOperation,
} = useCadCollab({ selected, reloadSelected, refreshAllNextOptions });

const catalog = useCadCatalog(selected);
const { catalogLoading, availableDepths, availableShelfWidths, availableTerminalHeights } = catalog;

const {
  shelfWidthsDraft,
  terminalHeightBySpine,
  showResetConfirm,
  showResetFinalConfirm,
  showResetConfigConfirm,
  saveCategory,
  saveDepth,
  changeColumnCount,
  changeShelfWidth,
  ensureColumnPlan,
  saveTerminalSelection,
  addShelf,
  removeShelf,
  confirmResetStepOne,
  confirmResetStepTwo,
  cancelReset,
  requestConfigReset,
  confirmConfigReset,
  cancelConfigReset,
} = useCadEditor({ cad, catalog, nextOptions, broadcastCollabOperation });

const {
  canFinalize,
  finalizeHint,
  blockedHintFor,
  canEditCategory,
  canEditDepth,
  canEditColumns,
  canEditDesign,
  totalPrice,
  spines,
  shelfRoleFor,
  canvasColumns,
  assembly,
} = useCadDesignState(selected, shelfWidthsDraft, catalog);

const { steps, activeStep, goToStep } = useCadSteps(selected, catalog);

const showBomModal = ref(false);
const activeColumn = ref(0);
const activeSpine = ref(0);

const isFinalized = computed(() => selected.value?.status === 'FINALIZED');
const highlightedColumn = computed(() =>
  activeStep.value === 'columns' || activeStep.value === 'levels' ? activeColumn.value : null,
);
const highlightedSpine = computed(() => (activeStep.value === 'terminals' ? activeSpine.value : null));

/** Keeps the selection inside the unit when columns are removed or another configuration is opened. */
watch(() => canvasColumns.value.length, (count) => {
  activeColumn.value = Math.min(activeColumn.value, Math.max(0, count - 1));
  activeSpine.value = Math.min(activeSpine.value, count);
});
watch(() => selected.value?.id, () => {
  activeColumn.value = 0;
  activeSpine.value = 0;
});

/** A click on the drawing picks a column, and opens the levels unless its width is being edited. */
function selectColumnFromDrawing(columnIndex: number): void {
  activeColumn.value = columnIndex;
  if (activeStep.value !== 'columns') {
    goToStep('levels');
  }
}

function selectGap(heightMm: number): void {
  selectedGapByColumn.value = { ...selectedGapByColumn.value, [activeColumn.value]: heightMm };
}

async function continueToLevels(): Promise<void> {
  if (await ensureColumnPlan()) {
    goToStep('levels');
  }
}

/** Reloads currently selected configuration detail from backend source. */
async function reloadSelected(): Promise<void> {
  if (!selected.value) {
    return;
  }

  await loadDetail(selected.value.id);
}

onMounted(() => {
  const configurationId = route.query['configurationId'];
  if (typeof configurationId === 'string' && configurationId.length > 0) {
    void loadDetail(configurationId);
  }
});
</script>

<template>
  <div class="cad-workspace" :class="{ 'cad-workspace--start': !selected }">
    <p v-if="error" class="cad-error" role="alert">{{ error }}</p>

    <p v-if="!selected && detailLoading" class="cad-loading">{{ t('cad.header.loadingDetail') }}</p>
    <CadCreateCard
      v-else-if="!selected"
      v-model:name="createName"
      v-model:join-code="joinCodeInput"
      :create-loading="createLoading"
      :join-loading="joinLoading"
      @create="createConfiguration"
      @join="joinByCode"
    />

    <template v-else>
      <CadStage
        :assembly="assembly"
        :category="selected.category"
        :depth-mm="selected.depthMm"
        :active-column-index="highlightedColumn"
        :active-spine-index="highlightedSpine"
        :empty-message="t(selected.category ? 'cad.schema.emptyDepth' : 'cad.schema.emptyCategory')"
        @select-column="selectColumnFromDrawing"
      />

      <CadTopBar
        :name="selected.name"
        :status="selected.status"
        :collab-active="collabMode === 'shared'"
        :collab-status-label="collabStatusLabel"
        :participant-count="collabParticipants.length"
        :start-loading="startCollabLoading"
        :refresh-loading="detailLoading"
        :can-reset="!!selected.category && !isFinalized"
        :reset-loading="resetLoading"
        @collaborate="startCollabSession"
        @show-session="showCollabModal = true"
        @refresh="reloadSelected"
        @reset="requestConfigReset"
      />

      <CadPanel
        :steps="steps"
        :active-step="activeStep"
        :total-price="totalPrice"
        :finalized="isFinalized"
        :can-finalize="canFinalize"
        :finalize-loading="finalizeLoading"
        :finalize-hint="finalizeHint"
        @select-step="goToStep"
        @open-bom="showBomModal = true"
        @finalize="finalizeSelected"
      >
        <template #category>
          <CadCategoryStep
            :selected="selected.category ?? ''"
            :disabled="!canEditCategory || categoryLoading"
            @select="saveCategory"
          />
        </template>
        <template #depth>
          <CadDepthStep
            :depths="availableDepths"
            :selected="selected.depthMm ?? ''"
            :disabled="!canEditDepth || depthLoading"
            @select="saveDepth"
          />
        </template>
        <template #columns>
          <CadColumnsStep
            :widths="shelfWidthsDraft"
            :available-widths="availableShelfWidths"
            :active-column="activeColumn"
            :catalog-loading="catalogLoading"
            :disabled="!canEditColumns"
            :saving="columnPlanLoading"
            @count-change="changeColumnCount"
            @width-change="changeShelfWidth"
            @select-column="activeColumn = $event"
            @continue="continueToLevels"
          />
        </template>
        <template #levels>
          <CadDesignStep
            :columns="canvasColumns"
            :active-column="activeColumn"
            :options="effectiveOptions(activeColumn)"
            :selected-gap="selectedGapByColumn[activeColumn] ?? null"
            :blocked-hint="blockedHintFor(activeColumn)"
            :shelf-role-for="shelfRoleFor"
            :disabled="!canEditDesign"
            :saving="designLoading"
            @select-column="activeColumn = $event"
            @select-gap="selectGap"
            @add="addShelf(activeColumn)"
            @remove="removeShelf(activeColumn)"
          />
        </template>
        <template #terminals>
          <CadTerminalStep
            :spines="spines"
            :active-spine="activeSpine"
            :available-heights="availableTerminalHeights"
            :height-by-spine="terminalHeightBySpine"
            :disabled="!canEditDesign || designLoading"
            @select-spine="activeSpine = $event"
            @select="saveTerminalSelection"
          />
        </template>
      </CadPanel>
    </template>

    <CadBomModal
      v-if="showBomModal"
      :items="selected?.bom ?? []"
      :total-price="totalPrice"
      @close="showBomModal = false"
    />
    <CadCollabModal
      v-if="showCollabModal"
      :session-code="collabSessionCode"
      :is-owner="isCollabOwner"
      @close="showCollabModal = false"
      @copy="copySessionCode"
      @end="endCollabSession"
    />
    <CadConfirmModal
      v-if="showResetConfirm"
      :title="t('cad.resetConfirm.title')"
      :message="t('cad.resetConfirm.message')"
      :cancel-label="t('cad.resetConfirm.cancel')"
      :confirm-label="t('cad.resetConfirm.continue')"
      @cancel="cancelReset"
      @confirm="confirmResetStepOne"
    />
    <CadConfirmModal
      v-if="showResetFinalConfirm"
      :title="t('cad.resetFinalConfirm.title')"
      :message="t('cad.resetFinalConfirm.message')"
      :cancel-label="t('cad.resetFinalConfirm.cancel')"
      :confirm-label="t('cad.resetFinalConfirm.confirm')"
      @cancel="cancelReset"
      @confirm="confirmResetStepTwo"
    />
    <CadConfirmModal
      v-if="showResetConfigConfirm"
      :title="t('cad.resetConfig.confirmTitle')"
      :message="t('cad.resetConfig.confirmMessage')"
      :cancel-label="t('cad.resetConfig.cancel')"
      :confirm-label="t('cad.resetConfig.confirm')"
      @cancel="cancelConfigReset"
      @confirm="confirmConfigReset"
    />
  </div>
</template>
