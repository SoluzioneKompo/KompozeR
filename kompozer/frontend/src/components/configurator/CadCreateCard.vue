<script setup lang="ts">
/** Landing card: create a configuration or join a shared session by code. */
import { useI18n } from 'vue-i18n';

const name = defineModel<string>('name', { required: true });
const joinCode = defineModel<string>('joinCode', { required: true });
defineProps<{ createLoading: boolean; joinLoading: boolean }>();
const emit = defineEmits<{ create: []; join: [] }>();

const { t } = useI18n();
</script>

<template>
  <section class="create-card">
    <h3>{{ t('cad.create.title') }}</h3>
    <p class="muted">{{ t('cad.create.hint') }}</p>
    <div class="actions-row">
      <label class="field" style="flex: 1; min-width: 220px;">
        <span class="field__label">{{ t('cad.create.nameLabel') }}</span>
        <input v-model="name" class="field__input" type="text" :placeholder="t('cad.create.namePlaceholder')" />
      </label>
      <button class="btn btn--primary" :disabled="createLoading" @click="emit('create')">
        {{ createLoading ? t('cad.create.creating') : t('cad.create.createButton') }}
      </button>
    </div>

    <div class="actions-row" style="margin-top: var(--space-3);">
      <label class="field" style="flex: 1; min-width: 220px;">
        <span class="field__label">{{ t('cad.create.joinCodeLabel') }}</span>
        <input
          v-model="joinCode"
          class="field__input"
          type="text"
          :placeholder="t('cad.create.joinCodePlaceholder')"
          maxlength="6"
          style="text-transform: uppercase;"
        />
      </label>
      <button class="btn btn--light" :disabled="joinLoading" @click="emit('join')">
        {{ joinLoading ? t('cad.create.joining') : t('cad.create.joinButton') }}
      </button>
    </div>
  </section>
</template>
