# TusAPP Admin — gestión inicial de planes

## Qué incorpora esta etapa

- Una función de servidor `listGimappGyms` que devuelve solo ID, nombre y plan actual (hasta 200 gimnasios por llamada).
- Una función de servidor `setGymPlan` para asignar `free`, `pro` o `gold` a un gimnasio de GimAPP.
- Una solicitud de mejora desde la pestaña Planes de GimAPP (solo el propietario autenticado puede solicitar FREE→PRO/GOLD o PRO→GOLD).
- Funciones de TusAPP Admin para listar solicitudes y aprobar/rechazar. La aprobación sincroniza la suscripción central y el plan local; el rechazo guarda el motivo y auditoría.
- Guarda el plan central en `platformSubscriptions/gimapp__{gymId}` y sincroniza el campo `gyms/{gymId}.plan` como espejo que GimAPP ya utiliza.
- La función exige una sesión autenticada y verifica en el servidor `platformAdmins/{uid}.enabled == true`.
- La actualización se realiza en el proyecto Firebase de GimAPP (`gimapp-67719`), no desde el navegador.
- Cada cambio genera un registro en `platformPlanAudit` dentro del Firebase de TusAPP Admin (Punto Electro). El registro central queda con `syncStatus: synced` solo después de actualizar el espejo de GimAPP.
- La función no modifica clientes, turnos, fichas, asistencias ni caja.

## Requisitos externos antes del despliegue

1. En Punto Electro, comprobar que Firestore esté creado y que las reglas actuales permitan a los administradores habilitados consultar su propio documento `platformAdmins/{uid}`. No reemplazar las reglas existentes con un archivo de reglas parcial.
2. Crear el documento `platformAdmins/{UID}` con `enabled: true` para la cuenta administradora. El documento debe crearse desde Firebase Console o un entorno administrativo seguro.
3. Desplegar las Functions usando el proyecto Punto Electro y este archivo de configuración:
   `firebase deploy --config admin/firebase.json --project punto-electro-f3b73 --only functions:tusapp-admin`
4. Identificar la cuenta de servicio que ejecuta la función en Punto Electro. En `gimapp-67719`, crear un rol IAM personalizado para lectura/listado y actualización, sin crear ni borrar entidades. Permisos base requeridos por las operaciones actuales: `datastore.entities.get`, `datastore.entities.list`, `datastore.entities.update`, `datastore.databases.get` (transacciones), `datastore.databases.getMetadata`, `appengine.applications.get`, `resourcemanager.projects.get` y `resourcemanager.projects.list`. Google documenta los permisos de transacción, consulta y actualización en [Firestore IAM](https://cloud.google.com/datastore/docs/access/iam). No conceder `roles/datastore.user` por defecto: incluye `datastore.entities.*` (también crear y borrar) y es de alcance de proyecto. No guardar credenciales de servicio en GitHub.
5. Desplegar las reglas actualizadas de GimAPP (incluyen las solicitudes de plan) sin reemplazar otras reglas: `firebase deploy --config apps/gimapp/firebase.json --project gimapp-67719 --only firestore:rules`.
6. Probar primero con el gimnasio de prueba y confirmar el cambio de plan, la restricción de acceso a la función y el registro de auditoría.

## Límite de esta etapa

Esta etapa permite solicitudes de mejora desde GimAPP y su aprobación/rechazo desde TusAPP Admin. La aprobación es administrativa: no representa una compra, no verifica un pago y no integra Mercado Pago. La actualización automática después del pago requiere el flujo de checkout, webhook firmado y secretos de Mercado Pago, que no pueden configurarse ni probarse desde este repositorio por sí solos.

La función de listado necesita permiso de consulta y lectura de datos del proyecto GimAPP. La función de cambio no permite crear ni borrar documentos y valida el administrador en cada llamada. Aun con un rol personalizado, los permisos IAM de Firestore se asignan al proyecto, no a una ruta concreta; el código limita las operaciones a `gyms/{gymId}`.

## Solicitudes de mejora sin cobro (etapa actual)

- La solicitud se guarda en `gyms/{gymId}/planChangeRequests/{ownerUid}` con estado `pending`.
- TusAPP Admin muestra `pending` y `reviewing`; puede aprobar o rechazar, con motivo opcional.
- Al aprobar, el servidor registra `grantType: plan_request_approval`, actualiza la suscripción central y sincroniza el plan local.
- Al rechazar, se conserva el estado y se registra la decisión en `platformPlanAudit`.
- Mercado Pago queda fuera de esta etapa, tal como se decidió previamente. No se cobra ni se activa por un pago simulado.
- En esta etapa, la aprobación de TusAPP Admin activa el plan como una autorización administrativa; el sistema no comprueba un pago. El administrador debe aprobar únicamente cuando corresponda (por ejemplo, autorización manual o promoción).

## Próxima integración de planes

Antes de habilitar autoservicio, debe definirse y verificarse:
- matriz oficial de funciones FREE / PRO / GOLD;
- precios, moneda, periodicidad y condiciones de renovación. La preferencia recuperada es cobrar en pesos argentinos, equivalentes al dólar oficial actualizado; falta definir la fuente exacta de cotización, momento de actualización y reglas de redondeo;
- identificación segura del propietario del gimnasio entre el Firebase de GimAPP y TusAPP Admin;
- checkout y webhook de Mercado Pago;
- vencimiento, cancelación, reembolso, pago rechazado y período de gracia.

No se debe activar PRO/GOLD únicamente por un parámetro enviado desde el navegador ni por el regreso desde la página de pago.
