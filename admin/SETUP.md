# Puesta en marcha de TusAPP Admin — etapa inicial

Esta etapa usa el proyecto Firebase existente de GimAPP solo para Firebase Authentication y para leer el documento de autorización del administrador. No usa ni modifica datos de gimnasios, clientes, turnos o pagos.

## 1. Autorizar el dominio de TusAPP

En Firebase Console, abrir el proyecto **gimapp-67719**:

1. Authentication → Settings / Configuración → Authorized domains / Dominios autorizados.
2. Agregar el dominio de GitHub Pages: `tusapp-web.github.io`.
3. Guardar.

Agregar solo el nombre del dominio, sin `https://`, sin ruta `/TussAPP` y sin barra final. Si en el futuro se usa un dominio propio, también se agrega ese dominio.

## 2. Activar el proveedor Google

En Authentication → Sign-in method / Método de acceso, confirmar que **Google** esté habilitado. Mantener como correo de soporte el que corresponda al propietario del proyecto.

## 3. Desplegar la regla Firestore

El archivo `apps/gimapp/firestore.rules` contiene una regla nueva para `platformAdmins/{uid}`. Antes de desplegar, comparar el archivo completo con las reglas actualmente publicadas en el proyecto `gimapp-67719`. No desplegar una versión antigua ni reemplazar reglas recientes por accidente.

Después de confirmar que el archivo contiene todas las reglas vigentes de GimAPP, desplegar únicamente Firestore Rules desde el entorno Firebase configurado para el proyecto correcto. No desplegar Hosting ni otras funciones como parte de este paso.

## 4. Obtener el UID de la cuenta administradora

1. Abrir Authentication → Users.
2. Iniciar sesión una vez desde la página TusAPP Admin con la cuenta Google que será administradora.
3. Buscar esa cuenta en la lista de usuarios de Authentication y copiar su **UID**.

No usar el correo como ID del documento; el documento debe tener el UID exacto.

## 5. Crear el registro autorizado

En Firestore Database del proyecto `gimapp-67719`, crear la colección:

`platformAdmins`

Crear un documento con ID igual al UID del paso anterior. Campos:

- `enabled` — boolean — `true`
- `displayName` — string — nombre que se mostrará en el panel (opcional)

El cliente web no tiene permiso para crear, editar ni borrar este registro. La habilitación se hace manualmente desde Firebase Console.

## 6. Verificación

Abrir:

`https://tusapp-web.github.io/TussAPP/admin/`

- Una cuenta sin documento habilitado debe quedar fuera.
- La cuenta cuyo UID tiene `enabled: true` debe entrar al panel inicial.
- El panel de esta etapa es informativo: todavía no concede planes ni procesa pagos.

## Importante

No agregar claves privadas, archivos de cuenta de servicio ni credenciales de servidor al repositorio o al JavaScript del navegador. Para gestionar planes en los Firebase de otras aplicaciones se necesitará una operación de servidor con permisos mínimos, y cada aplicación deberá validar la autorización de forma segura.
