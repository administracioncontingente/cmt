/**
 * Google Apps Script para conectar Google Forms (o su Google Sheet de respuestas)
 * con el endpoint /api/webhooks/google-forms.
 *
 * Pasos en el Google Sheet de respuestas:
 * 1. Extensiones -> Apps Script
 * 2. Pega este código y ajusta FORM_TYPE ("INSCRIPCION" o "DEVOLUCION") y WEBHOOK_SECRET.
 * 3. En Activadores (relojito a la izquierda) -> Agregar activador:
 *    - Función: onFormSubmit
 *    - Origen del evento: De una hoja de cálculo
 *    - Tipo de evento: Al enviarse el formulario
 */

const WEBHOOK_URL = 'https://cmt-agsch.vercel.app/api/webhooks/google-forms';
const EVENT_CODE = 'WSJ-2027';
const FORM_TYPE = 'DEVOLUCION'; // Cambiar a 'INSCRIPCION' en la planilla de inscripción
const WEBHOOK_SECRET = 'REEMPLAZAR_POR_GOOGLE_FORMS_WEBHOOK_SECRET';

function onFormSubmit(e) {
  if (!e || !e.namedValues) return;

  const url =
    WEBHOOK_URL +
    '?eventCode=' +
    encodeURIComponent(EVENT_CODE) +
    '&formType=' +
    encodeURIComponent(FORM_TYPE);

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-webhook-secret': WEBHOOK_SECRET,
    },
    payload: JSON.stringify({
      formType: FORM_TYPE,
      namedValues: e.namedValues,
    }),
    muteHttpExceptions: true,
  };

  const res = UrlFetchApp.fetch(url, options);
  Logger.log('Webhook status ' + res.getResponseCode() + ': ' + res.getContentText());
}
