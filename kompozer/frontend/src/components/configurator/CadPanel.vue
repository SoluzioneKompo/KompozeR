<script setup lang="ts">
/**
 * Configuration panel: price, steps, and the final action.
 *
 * Only the active step is open. Wide screens list the steps as an accordion with
 * a summary each; narrow ones show them as tabs. Each step's controls come from
 * the slot named after its key.
 */
import { nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { CadStep, CadStepKey } from '@/composables/useCadSteps';
import { formatPrice } from '@/utils/cadFormat';
import CadIcon from '@/components/configurator/CadIcon.vue';

const props = defineProps<{
  steps: CadStep[];
  activeStep: CadStepKey;
  totalPrice: number;
  finalized: boolean;
  canFinalize: boolean;
  finalizeLoading: boolean;
  /** Why the unit cannot be finalized yet; empty when it can. */
  finalizeHint: string;
}>();
const emit = defineEmits<{ 'select-step': [key: CadStepKey]; 'open-bom': []; finalize: [] }>();

const { t } = useI18n();
const tabs = ref<HTMLElement | null>(null);

/** Keeps the active tab in view when the step changes on its own. */
watch(
  () => props.activeStep,
  async () => {
    await nextTick();
    const active = tabs.value?.querySelector<HTMLElement>('[aria-current="step"]');
    if (tabs.value && active) {
      tabs.value.scrollTo({ left: active.offsetLeft - (tabs.value.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' });
    }
  },
);
</script>

<template>
  <section class="cad-panel" :aria-label="t('cad.panel.title')">
    <div class="cad-panel__price">
      <strong>{{ formatPrice(totalPrice) }}</strong>
      <button type="button" class="cad-link" @click="emit('open-bom')">{{ t('cad.bom.open') }}</button>
    </div>

    <nav ref="tabs" class="cad-tabs" :aria-label="t('cad.panel.title')">
      <button
        v-for="step in steps"
        :key="step.key"
        type="button"
        class="cad-tab"
        :aria-current="step.key === activeStep ? 'step' : undefined"
        :disabled="!step.reachable"
        @click="emit('select-step', step.key)"
      >
        {{ t(`cad.steps.${step.key}`) }}
      </button>
    </nav>

    <div class="cad-panel__body">
      <div v-for="(step, index) in steps" :key="step.key" class="cad-step" :class="{ 'cad-step--active': step.key === activeStep }">
        <h2 class="cad-step__heading">
          <button
            type="button"
            class="cad-step__head"
            :aria-expanded="step.key === activeStep"
            :disabled="!step.reachable"
            @click="emit('select-step', step.key)"
          >
            <span class="cad-step__index" :class="{ 'cad-step__index--done': step.done }">
              <CadIcon v-if="step.done" name="check" />
              <template v-else>{{ index + 1 }}</template>
            </span>
            <span class="cad-step__label">{{ t(`cad.steps.${step.key}`) }}</span>
            <span class="cad-step__summary">{{ step.summary }}</span>
          </button>
        </h2>
        <div v-if="step.key === activeStep" class="cad-step__content">
          <slot :name="step.key" />
        </div>
      </div>
    </div>

    <footer class="cad-panel__footer">
      <RouterLink v-if="finalized" class="cad-cta" :to="{ name: 'cart' }">{{ t('cad.finalizeStep.goToCart') }}</RouterLink>
      <template v-else>
        <p v-if="finalizeHint" id="cad-finalize-hint" class="cad-hint">{{ finalizeHint }}</p>
        <button
          type="button"
          class="cad-cta"
          :disabled="!canFinalize || finalizeLoading"
          :aria-describedby="finalizeHint ? 'cad-finalize-hint' : undefined"
          @click="emit('finalize')"
        >
          {{ finalizeLoading ? t('cad.finalizeStep.finalizing') : t('cad.finalizeStep.finalizeButton') }}
        </button>
      </template>
    </footer>
  </section>
</template>
