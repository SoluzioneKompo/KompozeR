/** Collaborative CAD session: create/join/leave, presence, and remote operation sync. */
import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { cadCollabSocket, type CollabFieldPath, type CollabPresencePayload } from '@/services/cadCollabSocket';
import { useAuthStore } from '@/store/authStore';
import { useNotificationStore } from '@/store/notificationStore';
import type { Category, ColumnDesign, ColumnPlan, ConfigurationDto } from '@/types/cad';

interface CadCollabDeps {
  selected: Ref<ConfigurationDto | null>;
  /** Reloads the selected configuration from the backend, when realtime sync is not possible. */
  reloadSelected: () => Promise<void>;
  refreshAllNextOptions: () => Promise<void>;
}

function normalizeSnapshot(snapshot: ConfigurationDto): ConfigurationDto {
  return {
    ...snapshot,
    createdAt: new Date(snapshot.createdAt).toISOString(),
    updatedAt: new Date(snapshot.updatedAt).toISOString(),
  };
}

export function useCadCollab({ selected, reloadSelected, refreshAllNextOptions }: CadCollabDeps) {
  const { t } = useI18n();
  const notifications = useNotificationStore();
  const authStore = useAuthStore();

  const joinCodeInput = ref('');
  const joinLoading = ref(false);

  const collabMode = ref<'solitary' | 'shared'>('solitary');
  const collabSessionCode = ref('');
  const collabConfigurationId = ref('');
  const collabLamport = ref(0);
  const collabParticipants = ref<string[]>([]);
  const collabConnected = ref(false);
  const collabOwnerId = ref('');
  const showCollabModal = ref(false);
  const startCollabLoading = ref(false);

  let removeCollabPresenceListener: (() => void) | null = null;
  let removeCollabOperationListener: (() => void) | null = null;
  let removeCollabErrorListener: (() => void) | null = null;
  let removeCollabConnectionRestoredListener: (() => void) | null = null;
  let removeCollabOwnerDisconnectedListener: (() => void) | null = null;

  function detachCollabListeners(): void {
    removeCollabPresenceListener?.();
    removeCollabOperationListener?.();
    removeCollabErrorListener?.();
    removeCollabConnectionRestoredListener?.();
    removeCollabOwnerDisconnectedListener?.();
    removeCollabPresenceListener = null;
    removeCollabOperationListener = null;
    removeCollabErrorListener = null;
    removeCollabConnectionRestoredListener = null;
    removeCollabOwnerDisconnectedListener = null;
  }

  function applyPresence(payload: CollabPresencePayload): void {
    if (!collabSessionCode.value || payload.sessionCode !== collabSessionCode.value) {
      return;
    }

    if (payload.participants && payload.participants.length > 0) {
      collabParticipants.value = payload.participants;
      return;
    }

    if (payload.event === 'joined') {
      collabParticipants.value = Array.from(new Set([...collabParticipants.value, payload.userId]));
      return;
    }

    collabParticipants.value = collabParticipants.value.filter((userId) => userId !== payload.userId);
  }

  async function syncFromSessionSnapshot(snapshot: ConfigurationDto): Promise<void> {
    selected.value = normalizeSnapshot(snapshot);
    await refreshAllNextOptions();
  }

  function resetCollabState(): void {
    collabMode.value = 'solitary';
    collabSessionCode.value = '';
    collabConfigurationId.value = '';
    collabLamport.value = 0;
    collabParticipants.value = [];
    collabConnected.value = false;
    collabOwnerId.value = '';
    showCollabModal.value = false;
  }

  /** Owner: creates a new collaborative session and shows the code modal. */
  async function startCollabSession(): Promise<void> {
    if (!selected.value) return;

    startCollabLoading.value = true;
    try {
      const res = await fetch(`/api/cad/configurations/${selected.value.id}/collab/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('kompozer_token') ?? ''}`,
        },
      });
      if (!res.ok) throw new Error(t('cad.toasts.httpError', { status: res.status }));
      const data = await res.json() as { sessionCode: string; configurationId: string; participants: string[]; ownerId: string; lamport: number };

      collabSessionCode.value = data.sessionCode;
      collabConfigurationId.value = data.configurationId;
      collabParticipants.value = data.participants;
      collabOwnerId.value = data.ownerId;
      collabLamport.value = data.lamport;
      collabMode.value = 'shared';

      cadCollabSocket.connect();
      await cadCollabSocket.joinSession(data.sessionCode);
      collabConnected.value = cadCollabSocket.isConnected();

      showCollabModal.value = true;
    } catch (err) {
      notifications.addToast('error', err instanceof Error ? err.message : t('cad.toasts.startSessionFailed'));
    } finally {
      startCollabLoading.value = false;
    }
  }

  /** Participant: joins an existing session by entering the code. */
  async function joinByCode(): Promise<void> {
    const code = joinCodeInput.value.trim().toUpperCase();
    if (!code) {
      notifications.addToast('error', t('cad.toasts.invalidCode'));
      return;
    }

    joinLoading.value = true;
    try {
      // A participant joins purely by session code; the owner's configuration id is
      // resolved server-side from the code, so the path id is only a placeholder here.
      const joinPathId = selected.value?.id ?? 'join';
      const res = await fetch(`/api/cad/configurations/${joinPathId}/collab/join/${code}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('kompozer_token') ?? ''}`,
        },
      });
      if (!res.ok) throw new Error(t('cad.toasts.httpError', { status: res.status }));
      const data = await res.json() as { sessionCode: string; configurationId: string; participants: string[]; ownerId: string; lamport: number; snapshot: ConfigurationDto };

      collabSessionCode.value = data.sessionCode;
      collabConfigurationId.value = data.configurationId;
      collabParticipants.value = data.participants;
      collabOwnerId.value = data.ownerId;
      collabLamport.value = data.lamport;
      collabMode.value = 'shared';

      cadCollabSocket.connect();
      await cadCollabSocket.joinSession(data.sessionCode);
      collabConnected.value = cadCollabSocket.isConnected();

      await syncFromSessionSnapshot(data.snapshot);
      joinCodeInput.value = '';
      notifications.addToast('success', t('cad.toasts.sessionJoined', { code: data.sessionCode }));
    } catch (err) {
      notifications.addToast('error', err instanceof Error ? err.message : t('cad.toasts.joinFailed'));
    } finally {
      joinLoading.value = false;
    }
  }

  /** Copies the current session code to clipboard. */
  async function copySessionCode(): Promise<void> {
    if (!collabSessionCode.value) return;
    try {
      await navigator.clipboard.writeText(collabSessionCode.value);
      notifications.addToast('success', t('cad.toasts.codeCopied', { code: collabSessionCode.value }));
    } catch {
      notifications.addToast('error', t('cad.toasts.copyFailed'));
    }
  }

  /**
   * The owner ended the session: the server has already revoked access, so a
   * participant goes back to the start page. The owner's own other tabs keep
   * the configuration open.
   */
  function kickFromSession(): void {
    const isParticipant = !isCollabOwner.value;
    resetCollabState();
    if (isParticipant) {
      selected.value = null;
      notifications.addToast('warning', t('cad.toasts.ownerLeft'));
    }
  }

  /** Owner: closes the current session and goes back to solitary editing. */
  function endCollabSession(): void {
    if (selected.value && collabSessionCode.value) {
      void cadCollabSocket.leaveSession(selected.value.id, collabSessionCode.value);
      resetCollabState();
    }
  }

  async function broadcastCollabOperation(
    fieldPath: CollabFieldPath,
    value: string | Category | ColumnPlan | ColumnDesign[] | null,
    baseVersion: number,
  ): Promise<void> {
    if (!selected.value || !collabSessionCode.value || collabMode.value !== 'shared') {
      return;
    }

    try {
      const output = await cadCollabSocket.applyOperation({
        configurationId: selected.value.id,
        sessionCode: collabSessionCode.value,
        lamport: collabLamport.value + 1,
        baseVersion,
        fieldPath,
        value,
      });

      collabLamport.value = Math.max(collabLamport.value, output.lamport);
    } catch {
      // Collaboration signaling is best-effort: local persistence is handled by REST APIs.
    }
  }

  onMounted(() => {
    cadCollabSocket.connect();

    removeCollabPresenceListener = cadCollabSocket.onPresence((payload) => {
      applyPresence(payload);
    });

    removeCollabOperationListener = cadCollabSocket.onOperationApplied((payload) => {
      const data = payload.data;
      if (!data || data.sessionCode !== collabSessionCode.value) {
        return;
      }

      collabLamport.value = Math.max(collabLamport.value, data.lamport);

      // Skip snapshot sync for own operations — REST already gave us the authoritative state.
      const myUserId = authStore.user?.id ?? '';
      if (myUserId && data.userId === myUserId) {
        return;
      }

      void syncFromSessionSnapshot(data.snapshot);
    });

    removeCollabErrorListener = cadCollabSocket.onError((payload) => {
      const code = payload.error?.code || 'COLLAB_ERROR';
      const message = payload.error?.message || t('cad.toasts.realtimeError');
      if (code === 'COLLAB_OPERATION_STALE' && selected.value && collabSessionCode.value) {
        void cadCollabSocket
          .requestSnapshot(selected.value.id, collabSessionCode.value)
          .then((snapshot) => syncFromSessionSnapshot(snapshot.snapshot))
          .catch(() => {
            void reloadSelected();
          });
      }
      notifications.addToast('error', `${code}: ${message}`);
    });

    removeCollabConnectionRestoredListener = cadCollabSocket.onConnectionRestored(() => {
      collabConnected.value = true;
      if (!selected.value || !collabSessionCode.value) {
        return;
      }

      void cadCollabSocket
        .requestSnapshot(selected.value.id, collabSessionCode.value)
        .then((snapshot) => {
          collabParticipants.value = snapshot.participants;
          collabLamport.value = Math.max(collabLamport.value, snapshot.lamport);
          return syncFromSessionSnapshot(snapshot.snapshot);
        })
        .catch(() => {
          void reloadSelected();
        });
    });

    removeCollabOwnerDisconnectedListener = cadCollabSocket.onOwnerDisconnected((payload) => {
      if (payload.sessionCode !== collabSessionCode.value) return;
      kickFromSession();
    });
  });

  onBeforeUnmount(() => {
    const configurationId = selected.value?.id;
    const sessionCode = collabSessionCode.value;
    if (configurationId && sessionCode) {
      void cadCollabSocket.leaveSession(configurationId, sessionCode);
    }

    detachCollabListeners();
    cadCollabSocket.disconnect();
    resetCollabState();
  });

  watch(
    () => selected.value?.id,
    (configurationId, previousConfigurationId) => {
      // When navigating away from a config, leave any active collaborative session.
      if (
        previousConfigurationId
        && collabSessionCode.value
        && collabConfigurationId.value === previousConfigurationId
        && previousConfigurationId !== configurationId
      ) {
        void cadCollabSocket.leaveSession(previousConfigurationId, collabSessionCode.value);
        resetCollabState();
      }

      if (!configurationId) {
        resetCollabState();
        return;
      }

      // Default: open config in solitary mode — no auto-join.
    },
  );

  const collabStatusLabel = computed(() => {
    if (!selected.value) {
      return t('cad.collab.statusSelectOrCreate');
    }
    if (collabMode.value === 'shared') {
      return collabConnected.value
        ? t('cad.collab.statusActive', { count: collabParticipants.value.length, code: collabSessionCode.value })
        : t('cad.collab.statusReconnecting');
    }
    return t('cad.collab.statusSolitary');
  });

  const isCollabOwner = computed(() =>
    collabMode.value === 'shared' && collabOwnerId.value === (authStore.user?.id ?? ''),
  );

  return {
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
  };
}
