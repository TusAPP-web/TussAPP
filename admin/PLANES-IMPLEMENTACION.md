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
4. Crear en Punto Electro una cuenta de servicio dedicada llamada `tusapp-admin-runtime` (correo exacto: `tusapp-admin-runtime@punto-electro-f3b73.iam.gserviceaccount.com`). El código de TusAPP Admin ya está configurado para ejecutarse con esta identidad. No usar `firebase-adminsdk-fbsvc@...`: es el agente de Firebase, no una identidad de ejecución; tampoco dar acceso cruzado a la cuenta predeterminada de Compute Engine, que puede ser compartida por otras funciones.
5. En Punto Electro, asignar a la cuenta dedicada un rol IAM personalizado para que TusAPP Admin lea el documento de administrador y cree/actualice suscripciones y auditorías. Permisos base: `datastore.entities.get`, `datastore.entities.list`, `datastore.entities.create`, `datastore.entities.update`, `datastore.databases.get`, `datastore.databases.getMetadata`, `appengine.applications.get`, `resourcemanager.projects.get` y `resourcemanager.projects.list`.
6. En GimAPP (`gimapp-67719`), crear otro rol IAM personalizado de lectura/listado y actualización, sin crear ni borrar entidades, y asignarlo a esa misma cuenta dedicada. Permisos base: `datastore.entities.get`, `datastore.entities.list`, `datastore.entities.update`, `datastore.databases.get`, `datastore.databases.getMetadata`, `appengine.applications.get`, `resourcemanager.projects.get` y `resourcemanager.projects.list`. Google documenta los permisos de transacción, consulta y actualización en [Firestore IAM](https://cloud.google.com/datastore/docs/access/iam). No conceder `roles/datastore.user` por defecto si se puede usar el rol personalizado. No crear claves de servicio ni guardar credenciales en GitHub.
7. Si el despliegue informa que falta `iam.serviceAccounts.actAs`, conceder al usuario que despliega el rol `roles/iam.serviceAccountUser` sobre la cuenta dedicada de TusAPP Admin; no sobre todas las cuentas del proyecto.
8. Desplegar las reglas actualizadas de GimAPP (protegen el plan frente a cambios desde el cliente) sin reemplazar otras reglas: `firebase deploy --config apps/gimapp/firebase.json --project gimapp-67719 --only firestore:rules`.
9. Al cambiar un gimnasio de GOLD/FREE a PRO, la función valida que no haya más de 3 cuentas activas o invitaciones vigentes (incluido el dueño). Si supera el límite, rechaza el cambio y no desactiva ni borra cuentas; primero hay que resolverlo desde la gestión del equipo.
10. Probar primero con el gimnasio de prueba y confirmar el cambio de plan, la restricción de acceso a la función y el registro de auditoría.

**Alcance de IAM en Punto Electro:** los permisos de Firestore IAM se aplican al proyecto/base de datos, no a una colección específica. El rol de TusAPP Admin en Punto Electro permitirá a la cuenta dedicada leer y crear/actualizar entidades en esa base, aunque el código solo usa `platformAdmins`, `platformSubscriptions` y `platformPlanAudit`. Si ese proyecto conserva datos privados o de otra aplicación que no querés que TusAPP Admin pueda leer/modificar, no otorgues el rol allí: primero hay que separar TusAPP Admin en un proyecto Firebase propio. En GimAPP el rol también es de alcance de proyecto, pero se limita a lectura/listado y actualización de entidades; no permite crear ni borrar.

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
