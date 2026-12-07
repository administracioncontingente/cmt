import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

interface LocationConsentModalProps {
  visible: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

export function LocationConsentModal({
  visible,
  onAccept,
  onDecline,
}: LocationConsentModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDecline}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>SEGURIDAD Y COORDINACIÓN AGSCH</Text>
          </View>

          <Text style={styles.title}>
            Compartir ubicación del participante
          </Text>

          <ScrollView style={styles.bodyScroll}>
            <Text style={styles.paragraph}>
              Portal AGSCH recopila datos de ubicación para permitir que el equipo
              organizador del evento pueda ubicarte en terreno cuando presione el
              botón <Text style={styles.bold}>Geolocalizar</Text> en caso de
              emergencias médicas, traslados o coordinación de unidades.
            </Text>

            <Text style={styles.paragraph}>
              Para responder automáticamente incluso cuando la aplicación no está
              abierta en pantalla, puedes otorgar el permiso{' '}
              <Text style={styles.bold}>&ldquo;Permitir siempre&rdquo;</Text>. Si
              prefieres no otorgarlo en segundo plano, igual recibirás una
              notificación para enviar tu ubicación con un toque.
            </Text>

            <Text style={styles.paragraph}>
              Puedes pausar o desactivar el envío de ubicación en cualquier
              momento desde el botón <Text style={styles.bold}>GPS</Text> en la
              barra superior de la app.
            </Text>
          </ScrollView>

          <View style={styles.actions}>
            <Pressable style={styles.secondaryBtn} onPress={onDecline}>
              <Text style={styles.secondaryBtnText}>Ahora no</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={onAccept}>
              <Text style={styles.primaryBtnText}>Continuar y configurar</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 21, 88, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderTopWidth: 5,
    borderTopColor: '#FEB135',
    padding: 22,
    maxHeight: '85%',
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF8E1',
    borderColor: '#FEB135',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 10,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#001558',
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    color: '#001558',
    marginBottom: 12,
  },
  bodyScroll: {
    marginBottom: 18,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 20,
    color: '#334155',
    marginBottom: 12,
  },
  bold: {
    fontWeight: '800',
    color: '#001558',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  primaryBtn: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#001558',
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
