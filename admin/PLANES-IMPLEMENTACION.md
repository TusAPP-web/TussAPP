# TusAPP Admin — gestión inicial de planes

## Qué incorpora esta etapa

- Una función de servidor `setGymPlan` para asignar `free`, `pro` o `gold` a un gimnasio de GimAPP.
- La función exige una sesión autenticada y verifica en el servidor `platformAdmins/{uid}.enabled == true`.
- La actualización se realiza en el proyecto Firebase de GimAPP (`gimapp-67719), no desde el navegador.
- Cada cambio genera un registro en `platformPlanAudit` dentro del Firebase de TusAPP Admin (Punto Electro).
- La función no modifica clientes, turnos, fichas, asistencias ni caja.

## Requisitos externos antes del despliegue

1. En Punto Electro, comprobar que Firestore esté creado y que las reglas actuales permitan a los administradores habilitados consultar su propio documento `platformAdmins/{uid}`. No reemplazar las reglas existentes con un archivo de reglas parcial.
2. Crear el documento `platformAdmins/{UID}` con `enabled: true` para la cuenta administradora. El documento debe crearse desde Firebase Console o un entorno administrativo seguro.
3. Desplegar las Functions usando el proyecto Punto Electro y este archivo de configuración:
   `firebase deploy --config admin/firebase.json --project punto-electro-f3b73 --only functions:tusapp-admin`
4. Identificar la cuenta de servicio que ejecuta la función en Punto Electro y concederle en el proyecto `gimapp-67719` el rol mínimo necesario para leer y actualizar los documentos de gimnasios (Firestore access). No guardar credenciales de servicio en GitHub.
5. Probar primero con el gimnasio de prueba y confirmar el cambio de plan, la restricción de acceso a la función y el registro de auditoría.

## Límite de esta etapa

Esta función es una herramienta administrativa para asignar planes. No representa una compra, no activa un plan por pago y no integra Mercado Pago. La actualización automática después del pago requiere el flujo de checkout, webhook firmado y secretos de Mercado Pago, que no pueden configurarse ni probarse desde este repositorio por sí solos.

## Próxima integración de planes

Antes de habilitar autoservicio, debe definirse y verificarse:
- matriz oficial de funciones FREE / PRO / GOLD;
- precios, moneda, periodicidad y condiciones de renovación;
- identificación segura del propietario del gimnasio entre el Firebase de GimAPP y TusAPP Admin;
- checkout y webhook de Mercado Pago;
- vencimiento, cancelación, reembolso, pago rechazado y período de gracia.

No se debe activar PRO/GOLD únicamente por un parámetro enviado desde el navegador ni por el regreso desde la página de pago.
