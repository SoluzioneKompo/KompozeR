<script setup lang="ts">
/** CAD configurator page: wires the CAD composables to the configurator components. */
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useCad } from '@/composables/useCad';
import { useCadCatalog } from '@/composables/useCadCatalog';
import { useCadCollab } from '@/composables/useCadCollab';
import { useCadDesignState } from '@/composables/useCadDesignState';
import { useCadEditor } from '@/composables/useCadEditor';
import { useCadNextOptions } from '@/composables/useCadNextOptions';
import { formatDate } from '@/utils/cadFormat';
import CadAssemblyCanvas from '@/components/configurator/CadAssemblyCanvas.vue';
import CadBomModal from '@/components/configurator/CadBomModal.vue';
import CadCategoryStep from '@/components/configurator/CadCategoryStep.vue';
import CadCollabModal from '@/components/configurator/CadCollabModal.vue';
import CadCollabStrip from '@/components/configurator/CadCollabStrip.vue';
import CadColumnsStep from '@/components/configurator/CadColumnsStep.vue';
import CadConfirmModal from '@/components/configurator/CadConfirmModal.vue';
import CadCreateCard from '@/components/configurator/CadCreateCard.vue';
import CadDepthStep from '@/components/configurator/CadDepthStep.vue';
import CadDesignStep from '@/components/configurator/CadDesignStep.vue';
import CadFinalizeStep from '@/components/configurator/CadFinalizeStep.vue';
import CadHeader from '@/components/configurator/CadHeader.vue';
import CadStepper from '@/components/configurator/CadStepper.vue';
import CadTerminalStep from '@/components/configurator/CadTerminalStep.vue';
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
const { selectedGapByColumn, effectiveOptions, hasBridgeOption, refreshAllNextOptions } = nextOptions;

const {
  joinCodeInput,
  joinLoading,
  collabMode,
  collabSessionCode,
  collabOwnerDisconnected,
  collabStatusLabel,
  isCollabOwner,
  showCollabModal,
  startCollabLoading,
  startCollabSession,
  joinByCode,
  endCollabSession,
  copySessionCode,
  resetCollabState,
  broadcastCollabOperation,
} = useCadCollab({ selected, reloadSelected, refreshAllNextOptions });

const catalog = useCadCatalog(selected);
const { catalogLoading, availableDepths, depthRequired, availableShelfWidths, availableTerminalHeights } = catalog;

const {
  categoryDraft,
  depthDraft,
  columnCountDraft,
  shelfWidthsDraft,
  terminalHeightBySpine,
  showResetConfirm,
  showResetFinalConfirm,
  showResetConfigConfirm,
  submitCategory,
  submitDepth,
  onColumnCountChange,
  saveColumnPlan,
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
  currentStepIndex,
  canFinalize,
  canEditCategory,
  canEditDepth,
  canEditColumns,
  canEditDesign,
  columnsReachable,
  designReachable,
  totalPrice,
  spines,
  isQuadro,
  shelfRoleFor,
  canvasColumns,
  assembly,
} = useCadDesignState(selected, shelfWidthsDraft, catalog);

const showBomModal = ref(false);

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
  <div class="cad-workspace">
    <CadHeader
      :has-selection="!!selected"
      :can-refresh="!!selected && !detailLoading"
      :can-reset="!!selected?.category && selected.status !== 'FINALIZED'"
      :reset-loading="resetLoading"
      :total-price="totalPrice"
      @refresh="reloadSelected"
      @reset="requestConfigReset"
      @open-bom="showBomModal = true"
    />

    <CadCollabStrip
      v-if="selected"
      :mode="collabMode"
      :status-label="collabStatusLabel"
      :session-code="collabSessionCode"
      :is-owner="isCollabOwner"
      :owner-disconnected="collabOwnerDisconnected"
      :start-loading="startCollabLoading"
      @start="startCollabSession"
      @end="endCollabSession"
      @leave="resetCollabState"
      @show-code="showCollabModal = true"
    />

    <p v-if="error" class="error" role="alert" aria-live="assertive">{{ error }}</p>

    <div class="cad-layout">
      <main class="center-panel">
        <p v-if="detailLoading" class="placeholder">{{ t('cad.header.loadingDetail') }}</p>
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
          <CadStepper :current-index="currentStepIndex" />

          <section class="meta-row">
            <div><span class="muted">{{ t('cad.meta.configuration') }}</span><strong>{{ selected.name }}</strong></div>
            <div><span class="muted">{{ t('cad.meta.status') }}</span><strong>{{ selected.status }}</strong></div>
            <div><span class="muted">{{ t('cad.meta.lastUpdate') }}</span><strong>{{ formatDate(selected.updatedAt) }}</strong></div>
          </section>

          <section class="controls-section">
            <CadCategoryStep
              v-model="categoryDraft"
              :disabled="!canEditCategory || categoryLoading"
              :saving="categoryLoading"
              @submit="submitCategory"
            />
            <CadDepthStep
              v-if="selected.category && depthRequired"
              v-model="depthDraft"
              :depths="availableDepths"
              :disabled="!canEditDepth || depthLoading"
              :saving="depthLoading"
              @submit="submitDepth"
            />
            <CadColumnsStep
              v-if="columnsReachable"
              v-model:shelf-widths="shelfWidthsDraft"
              :column-count="columnCountDraft"
              :available-widths="availableShelfWidths"
              :catalog-loading="catalogLoading"
              :disabled="!canEditColumns"
              :saving="columnPlanLoading"
              @count-change="onColumnCountChange"
              @widths-change="saveColumnPlan"
            />
            <CadDesignStep
              v-if="designReachable"
              v-model:selected-gaps="selectedGapByColumn"
              :columns="canvasColumns"
              :is-quadro="isQuadro"
              :disabled="!canEditDesign || designLoading"
              :options-for="effectiveOptions"
              :has-bridge-option="hasBridgeOption"
              :shelf-role-for="shelfRoleFor"
              @add="addShelf"
              @remove="removeShelf"
            />
            <CadTerminalStep
              v-if="designReachable"
              :spines="spines"
              :available-heights="availableTerminalHeights"
              :height-by-spine="terminalHeightBySpine"
              :disabled="!canEditDesign || designLoading"
              @select="saveTerminalSelection"
            />
            <CadFinalizeStep :can-finalize="canFinalize" :loading="finalizeLoading" @finalize="finalizeSelected" />
          </section>
        </template>
      </main>

      <aside class="schema-panel" v-if="selected">
        <CadAssemblyCanvas :assembly="assembly" />
      </aside>
    </div>

    <CadBomModal
      v-if="showBomModal"
      :items="selected?.bom ?? []"
      :total-price="totalPrice"
      @close="showBomModal = false"
    />
    <CadCollabModal
      v-if="showCollabModal"
      :session-code="collabSessionCode"
      @close="showCollabModal = false"
      @copy="copySessionCode"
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
