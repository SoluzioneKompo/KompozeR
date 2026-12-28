<script setup lang="ts" generic="T extends string | number">
/** Single-choice row of pill buttons, used wherever the catalog offers a handful of sizes. */
defineProps<{
  options: Array<{ value: T; label: string; title?: string }>;
  selected: T | null;
  label: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ select: [value: T] }>();
</script>

<template>
  <div class="cad-pills" role="group" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="cad-pill"
      :class="{ 'cad-pill--selected': option.value === selected }"
      :aria-pressed="option.value === selected"
      :aria-label="option.title"
      :title="option.title"
      :disabled="disabled"
      @click="emit('select', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>
