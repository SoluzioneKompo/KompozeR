<script setup lang="ts">
/** Progress indicator for the configurator wizard. */
import { useI18n } from 'vue-i18n';

defineProps<{ currentIndex: number }>();

const { t } = useI18n();
const steps = ['category', 'columns', 'design', 'finalize'] as const;
</script>

<template>
  <section class="stepper">
    <article
      v-for="(step, index) in steps"
      :key="step"
      class="step"
      :class="{ 'step--done': currentIndex > index, 'step--active': currentIndex === index }"
    >
      <span class="step__index">{{ index + 1 }}</span>
      <span class="step__label">{{ t(`cad.steps.${step}`) }}</span>
    </article>
  </section>
</template>
