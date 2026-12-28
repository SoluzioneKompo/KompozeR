<script setup lang="ts">
/** Generic cancel/confirm dialog. */
defineProps<{ title: string; message: string; cancelLabel: string; confirmLabel: string }>();
const emit = defineEmits<{ cancel: []; confirm: [] }>();
</script>

<template>
  <div class="modal-overlay" @click.self="emit('cancel')">
    <article class="modal-card modal-card--narrow">
      <h3>{{ title }}</h3>
      <p>{{ message }}</p>
      <div class="actions-row">
        <button class="btn btn--light" @click="emit('cancel')">{{ cancelLabel }}</button>
        <button class="btn btn--primary" @click="emit('confirm')">{{ confirmLabel }}</button>
      </div>
    </article>
  </div>
</template>
