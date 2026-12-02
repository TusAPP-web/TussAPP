# Puesta en marcha de TusAPP Admin — etapa inicial

TusAPP Admin usa el proyecto Firebase que originalmente se llamaba **Punto Electro** (`punto-electro-f3b73`), ahora destinado íntegramente a TusAPP. El usuario confirmó que no necesita conservar datos de Punto Electro. GimAPP conserva su proyecto separado; el plan se actualiza únicamente desde Cloud Functions con permisos IAM, nunca directamente desde el navegador.

## Estado de configuración confirmado

- Google Authentication: habilitado en Punto Electro.
- Dominio autorizado: `tusapp-web.github.io`.
- Configuración web de Punto Electro: guardada en `admin/firebase-config.js`.
- TusAPP Admin lee los datos básicos de gimnasios y el plan vigente para administrar FREE/PRO/GOLD desde el backend.
- No accede a fichas de clientes, asistencias, turnos, caja ni procesa pagos.

## 1. Authentication

En Firebase Console, proyecto **Punto Electro**:

1. Authentication → Método de acceso.
2. Confirmar que Google esté habilitado.
3. Authentication → Configuración → Dominios autorizados.
4. Confirmar `tusapp-web.github.io`.

El proyecto queda dedicado a TusAPP. Antes de deshabilitar cualquier método de autenticación antiguo, revisar si alguna función de TusAPP todavía lo utiliza; no eliminar usuarios ni configuraciones heredadas sin comprobar su uso.

## 2. Firestore: reglas preparadas

Las reglas actuales de TusAPP que compartió el usuario permiten leer y escribir todos los documentos a cualquier usuario autenticado. La regla general debe excluir la colección `platformAdmins`; de lo contrario, una regla específica que deniegue operaciones no las bloquea, porque Firestore combina los permisos coincidentes con OR.

Se agregó el archivo completo `admin/firestore.rules`. Mantiene el acceso autenticado actual a los demás documentos y protege `platformAdmins/{uid}`:
- el administrador solo puede leer su propio documento habilitado;
- el cliente no puede listar, crear, modificar ni borrar administradores;
- el registro se provisiona desde Firebase Console.

El archivo está conectado a `admin/firebase.json`. Para publicar **solo las reglas** desde la raíz del repositorio, ejecutá en Google Cloud Shell o en un entorno con Firebase CLI autenticado:

```bash
firebase deploy --config admin/firebase.json --project punto-electro-f3b73 --only firestore:rules
```

Este comando no despliega las Cloud Functions. No despliegues `apps/gimapp/firestore.rules` en Punto Electro ni despliegues `admin/firestore.rules` en GimAPP.

## 3. Crear la cuenta administradora

1. Abrir `https://tusapp-web.github.io/TussAPP/admin/`.
2. Iniciar sesión con Google.
3. Si la cuenta aún no está habilitada, el panel cerrará la sesión; el usuario puede quedar registrado en Authentication.
4. En el proyecto TusAPP (`punto-electro-f3b73`) → Authentication → Usuarios, copiar el UID de esa cuenta.

## 4. Autorizar el UID en Firestore

En Firestore del proyecto Punto Electro, crear la colección:

`platformAdmins`

Crear un documento cuyo ID sea exactamente el UID de la cuenta. Campos:

- `enabled` — boolean — `true`
- `displayName` — string — nombre visible (opcional)

Este registro se crea manualmente desde Firebase Console. El navegador no puede crearlo ni modificarlo.

## 5. Verificación

Abrir:

`https://tusapp-web.github.io/TussAPP/admin/`

- Una cuenta sin documento habilitado debe quedar fuera.
- La cuenta cuyo UID tiene `enabled: true` debe entrar al panel de administración.
- Desde el panel se pueden asignar, cambiar o revocar FREE/PRO/GOLD de GimAPP manualmente, una vez desplegadas las funciones y configurados los permisos IAM.
- Cada administrador habilitado tiene actualmente el mismo permiso para gestionar planes. Habilitá solo personas de confianza; los roles administrativos más granulares quedan para una etapa posterior.
- No hay checkout, verificación de pago ni login/cuenta pública para visitantes del catálogo.

## Seguridad y alcance

La configuración web de Firebase es pública y está pensada para el navegador. No incluir claves privadas, credenciales de cuentas de servicio ni secretos de OAuth en el repositorio.

TusAPP Admin autentica solo a administradores autorizados. El catálogo público no requiere login. Los propietarios de las apps no solicitan upgrades desde TusAPP en esta etapa.

La integración actual administra GimAPP mediante un backend seguro y permisos IAM. El proyecto Firebase `punto-electro-f3b73` queda dedicado a TusAPP Admin y no requiere migración. TurnAPP, ComprAPP y las futuras apps deberán incorporarse por separado con validación de autorización en cada aplicación; no es necesario migrarlas a un único Firebase.


## Gestión inicial de planes (nueva etapa)

La consola permite asignar, modificar o revocar FREE, PRO o GOLD manualmente desde TusAPP Admin. En esta etapa los propietarios no solicitan upgrades desde GimAPP. Antes de usarla, seguí todos los requisitos y el procedimiento de despliegue de [`PLANES-IMPLEMENTACION.md`](./PLANES-IMPLEMENTACION.md).

La función se ejecuta en el proyecto Firebase Punto Electro y actualiza GimAPP mediante la cuenta de servicio dedicada `tusapp-admin-runtime@punto-electro-f3b73.iam.gserviceaccount.com`. Antes del primer despliegue, la cuenta de servicio debe tener los dos roles personalizados. La cuenta ya fue creada; aplicá los roles siguiendo [`admin/iam/README.md`](./iam/README.md) desde Google Cloud Shell. El código ya está configurado para usarla; no otorgues acceso cruzado a la cuenta predeterminada de Compute Engine ni a `firebase-adminsdk-fbsvc@...`. No otorgues permisos de escritura al navegador ni despliegues las reglas de GimAPP sobre Punto Electro.
