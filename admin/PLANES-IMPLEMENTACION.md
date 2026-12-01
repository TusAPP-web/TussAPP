# TusAPP Admin — gestión inicial de planes

## Qué incorpora esta etapa

- Una función de servidor `listGimappGyms` que devuelve solo ID, nombre y plan actual (hasta 200 gimnasios por llamada).
- Una función de servidor `setGymPlan` para asignar `free`, `pro` o `gold` a un gimnasio de GimAPP.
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
4. Identificar la cuenta de ejecución de las Cloud Functions de segunda generación en Punto Electro. Por defecto es la cuenta de servicio de Compute Engine: `PROJECT_NUMBER-compute@developer.gserviceaccount.com`, donde `PROJECT_NUMBER` es el número (no el ID) del proyecto Punto Electro. **No usar** `firebase-adminsdk-fbsvc@...`: es el agente de Firebase que vimos en IAM, no la identidad de ejecución. En el proyecto GimAPP (`gimapp-67719`), crear un rol IAM personalizado para lectura/listado y actualización, sin crear ni borrar entidades, y asignarlo a esa cuenta. Permisos base requeridos por las operaciones actuales: `datastore.entities.get`, `datastore.entities.list`, `datastore.entities.update`, `datastore.databases.get` (transacciones), `datastore.databases.getMetadata`, `appengine.applications.get`, `resourcemanager.projects.get` y `resourcemanager.projects.list`. Google documenta los permisos de transacción, consulta y actualización en [Firestore IAM](https://cloud.google.com/datastore/docs/access/iam). No conceder `roles/datastore.user` por defecto: incluye permisos de crear y borrar entidades. No guardar credenciales de servicio en GitHub.
5. Desplegar las reglas actualizadas de GimAPP (protegen el plan frente a cambios desde el cliente) sin reemplazar otras reglas: `firebase deploy --config apps/gimapp/firebase.json --project gimapp-67719 --only firestore:rules`.
6. Al cambiar un gimnasio de GOLD/FREE a PRO, la función valida que no haya más de 3 cuentas activas o invitaciones vigentes (incluido el dueño). Si supera el límite, rechaza el cambio y no desactiva ni borra cuentas; primero hay que resolverlo desde la gestión del equipo.
7. Probar primero con el gimnasio de prueba y confirmar el cambio de plan, la restricción de acceso a la función y el registro de auditoría.

## Límite de esta etapa

Esta etapa permite que un administrador autorizado de TusAPP Admin asigne, modifique o revoque manualmente FREE, PRO o GOLD. La función verifica el rol en el servidor, registra el cambio en la suscripción central, sincroniza el plan local de GimAPP y deja auditoría. No es un checkout, no verifica pagos y no integra Mercado Pago.

El propietario del gimnasio no solicita ni modifica su plan desde GimAPP en esta etapa. La pantalla Planes de GimAPP solo informa el plan vigente y remite las consultas al administrador de TusAPP.

La función de listado necesita permiso de consulta y lectura de datos del proyecto GimAPP. La función de cambio no permite crear ni borrar documentos y valida el administrador en cada llamada. Los permisos IAM de Firestore se asignan al proyecto, no a una ruta concreta; el código limita las operaciones a `gyms/{gymId}`.

## Próxima integración de planes

Antes de habilitar autoservicio, debe definirse y verificarse:
- matriz oficial de funciones FREE / PRO / GOLD;
- precios, moneda, periodicidad y condiciones de renovación. La preferencia recuperada es cobrar en pesos argentinos, equivalentes al dólar oficial actualizado; falta definir la fuente exacta de cotización, momento de actualización y reglas de redondeo;
- identificación segura del propietario del gimnasio entre el Firebase de GimAPP y TusAPP Admin;
- checkout y webhook de Mercado Pago;
- vencimiento, cancelación, reembolso, pago rechazado y período de gracia.

No se debe activar PRO/GOLD únicamente por un parámetro enviado desde el navegador ni por el regreso desde la página de pago.
