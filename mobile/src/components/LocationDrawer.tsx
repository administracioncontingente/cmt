import React from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import type { LocationPermissionLevel } from '../locationService';
import type {
  StoredLocationSnapshot,
  StoredParticipantMeta,
} from '../storage';

interface LocationDrawerProps {
  visible: boolean;
  onClose: () => void;
  participant: StoredParticipantMeta | null;
  sharingEnabled: boolean;
  permissionLevel: LocationPermissionLevel;
  pushReady: boolean;
  lastLocation: StoredLocationSnapshot | null;
  sendingNow: boolean;
  onToggleSharing: (nextValue: boolean) => void;
  onRequestPermissions: () => void;
  onSendLocationNow: () => void;
}

function getPermissionDescription(level: LocationPermissionLevel): string {
  switch (level) {
    case 'ALWAYS':
      return 'Permitir siempre (responde en primer y segundo plano)';
    case 'WHEN_IN_USE':
      return 'Solo mientras se usa (respaldo con notificación push)';
    case 'DENIED':
      return 'Denegado en el sistema (requiere habilitar en Ajustes)';
    default:
      return 'Pendiente de configurar';
  }
}

function formatSnapshotDate(ts?: string): string {
  if (!ts) return 'Sin registros aún';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Sin registros aún';
  return d.toLocaleString('es-CL', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function LocationDrawer({
  visible,
  onClose,
  participant,
  sharingEnabled,
  permissionLevel,
  pushReady,
  lastLocation,
  sendingNow,
  onToggleSharing,
  onRequestPermissions,
  onSendLocationNow,
}: LocationDrawerProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropDismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Ubicación del Participante</Text>
              <Text style={styles.subtitle}>
                {participant
                  ? `${participant.firstName} ${participant.lastName} • ${participant.rut}`
                  : 'Inicia sesión en el portal para vincular tu dispositivo'}
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeBtnText}>Cerrar</Text>
            </Pressable>
          </View>

          <View style={styles.switchCard}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.cardLabel}>Compartir ubicación on-demand</Text>
              <Text style={styles.cardDesc}>
                Permite responder cuando el equipo del contingente solicite tus
                coordenadas desde Nómina.
              </Text>
            </View>
            <Switch
              value={sharingEnabled}
              onValueChange={onToggleSharing}
              trackColor={{ false: '#CBD5E1', true: '#001558' }}
              thumbColor={sharingEnabled ? '#FEB135' : '#FFFFFF'}
            />
          </View>

          <View style={styles.infoGrid}>
            <View style={styles.infoBox}>
              <Text style={styles.infoLabel}>Permiso GPS del teléfono</Text>
              <Text style={styles.infoValue}>
                {getPermissionDescription(permissionLevel)}
              </Text>
              {permissionLevel !== 'ALWAYS' && (
                <View style={styles.permActionRow}>
                  <Pressable
                    style={styles.smallOutlineBtn}
                    onPress={onRequestPermissions}
                  >
                    <Text style={styles.smallOutlineBtnText}>
                      {permissionLevel === 'WHEN_IN_USE'
                        ? 'Activar "Permitir siempre"'
                        : 'Solicitar permiso GPS'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={styles.smallOutlineBtn}
                    onPress={() => void Linking.openSettings()}
                  >
                    <Text style={styles.smallOutlineBtnText}>Abrir Ajustes</Text>
                  </Pressable>
                </View>
              )}
            </View>

            <View style={styles.infoBox}>
              <Text style={styles.infoLabel}>Notificaciones Push</Text>
              <Text style={styles.infoValue}>
                {pushReady
                  ? 'Conectado (recibe solicitudes en primer y segundo plano)'
                  : 'Sin token push (funciona con la app abierta o en dispositivo físico)'}
              </Text>
            </View>

            <View style={styles.infoBox}>
              <Text style={styles.infoLabel}>Última ubicación enviada</Text>
              <Text style={styles.monoValue}>
                {lastLocation
                  ? `${lastLocation.lat.toFixed(6)}, ${lastLocation.lon.toFixed(6)}`
                  : 'Ninguna enviada desde esta app'}
              </Text>
              <Text style={styles.infoSub}>
                {formatSnapshotDate(lastLocation?.timestamp)}
              </Text>
            </View>
          </View>

          <Pressable
            disabled={!participant || sendingNow}
            style={[
              styles.primaryBtn,
              (!participant || sendingNow) && styles.primaryBtnDisabled,
            ]}
            onPress={onSendLocationNow}
          >
            {sendingNow ? (
              <ActivityIndicator color="#FEB135" />
            ) : (
              <Text style={styles.primaryBtnText}>
                Compartir mi ubicación ahora
              </Text>
            )}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 4,
    borderTopColor: '#001558',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 30,
    gap: 14,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    color: '#001558',
  },
  subtitle: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
  },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  closeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#001558',
  },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F5F6F8',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  cardLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#001558',
  },
  cardDesc: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
  },
  infoGrid: {
    gap: 10,
  },
  infoBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
  },
  infoLabel: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    color: '#64748B',
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  monoValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#001558',
    fontVariant: ['tabular-nums'],
  },
  infoSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  permActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  smallOutlineBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFBF0',
    borderWidth: 1,
    borderColor: '#FEB135',
  },
  smallOutlineBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#001558',
  },
  primaryBtn: {
    backgroundColor: '#001558',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnDisabled: {
    opacity: 0.55,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
});
