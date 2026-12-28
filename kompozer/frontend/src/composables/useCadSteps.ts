/** Which configurator steps are reachable, done, and open, with a short summary of each choice. */
import { computed, ref, watch, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ConfigurationDto } from '@/types/cad';
import type { useCadCatalog } from '@/composables/useCadCatalog';
import { formatCm } from '@/utils/cadFormat';
import { categoryLabel } from '@/utils/catalogGrouping';

export type CadStepKey = 'category' | 'depth' | 'columns' | 'levels' | 'terminals';

export interface CadStep {
  key: CadStepKey;
  reachable: boolean;
  done: boolean;
  summary: string;
}

export function useCadSteps(
  selected: Ref<ConfigurationDto | null>,
  { depthRequired, catalogLoading }: Pick<ReturnType<typeof useCadCatalog>, 'depthRequired' | 'catalogLoading'>,
) {
  const { t } = useI18n();
  const activeStep = ref<CadStepKey>('category');

  const steps = computed((): CadStep[] => {
    const config = selected.value;
    const hasCategory = !!config?.category;
    const hasDepth = config?.depthMm != null;
    const plan = config?.columnPlan ?? null;
    const shelfCount = (config?.columnDesigns ?? []).reduce((sum, design) => sum + design.levelsMm.length, 0);
    const terminalHeights = [...new Set((config?.terminalSelections ?? []).map(({ heightMm }) => heightMm))].sort((a, b) => a - b);

    const all: CadStep[] = [
      {
        key: 'category',
        reachable: true,
        done: hasCategory,
        summary: config?.category ? categoryLabel(config.category) : '',
      },
      {
        key: 'depth',
        reachable: hasCategory,
        done: hasDepth,
        summary: config?.depthMm != null ? formatCm(config.depthMm) : '',
      },
      {
        key: 'columns',
        reachable: hasCategory && !catalogLoading.value && (hasDepth || !depthRequired.value),
        done: plan != null,
        summary: plan ? t('cad.summary.columns', { n: plan.columnCount }, plan.columnCount) : '',
      },
      {
        key: 'levels',
        reachable: plan != null,
        done: shelfCount > 0,
        summary: shelfCount > 0 ? t('cad.summary.shelves', { n: shelfCount }, shelfCount) : '',
      },
      {
        key: 'terminals',
        reachable: shelfCount > 0,
        done: terminalHeights.length > 0,
        summary: terminalHeights.map(formatCm).join(', '),
      },
    ];
    return all.filter((step) => step.key !== 'depth' || depthRequired.value || hasDepth);
  });

  /** First step still to be filled in, stopping at the levels: from there on the user moves freely. */
  function firstOpenStep(): CadStepKey {
    const open = steps.value.find((step) => !step.done)?.key ?? 'levels';
    return open === 'terminals' ? 'levels' : open;
  }

  function goToStep(key: CadStepKey): void {
    if (steps.value.some((step) => step.key === key && step.reachable)) {
      activeStep.value = key;
    }
  }

  /**
   * Moves on by itself when a choice settles (category, depth), when another
   * configuration is opened, or when the current step stops being reachable.
   * Which step comes after the category is known only once the catalog is loaded.
   */
  let moveOn = true;
  watch(
    [
      () => selected.value?.id,
      () => selected.value?.category,
      () => selected.value?.depthMm,
      depthRequired,
      () => steps.value.some((step) => step.key === activeStep.value && step.reachable),
      catalogLoading,
    ],
    (next, previous) => {
      moveOn ||= next.slice(0, 5).some((value, index) => value !== previous?.[index]);
      if (moveOn && !catalogLoading.value) {
        activeStep.value = firstOpenStep();
        moveOn = false;
      }
    },
    { immediate: true },
  );

  return { steps, activeStep, goToStep };
}
