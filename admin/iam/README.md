# IAM de TusAPP Admin — configuración de la cuenta runtime

La cuenta de servicio dedicada ya fue creada por el usuario:

`tusapp-admin-runtime@punto-electro-f3b73.iam.gserviceaccount.com`

Este directorio contiene dos roles personalizados y un script que los crea/actualiza y asigna a esa cuenta. No crea claves JSON, no modifica reglas Firestore y no otorga roles Owner/Editor/Datastore User.

## Permisos por proyecto

- **TusAPP (`punto-electro-f3b73`)**: leer, consultar, crear y actualizar entidades de TusAPP Admin.
- **GimAPP (`gimapp-67719`)**: leer, consultar y actualizar entidades existentes; no permite crear ni borrar documentos.

Los permisos de Firestore IAM no se pueden limitar por colección. El script agrega condiciones IAM para restringir cada binding a la base de datos `(default)` de su proyecto, siguiendo el mecanismo oficial de acceso por base de datos. Esto evita que el rol se extienda a otras bases de datos futuras, pero **no separa colecciones dentro de `(default)`**: en GimAPP, la cuenta runtime conserva permisos de lectura/consulta y actualización sobre cualquier documento de esa base. El código de TusAPP Admin solo usa rutas de gimnasios y campos de plan, pero esta limitación técnica debe considerarse antes de aplicar el permiso. El proyecto TusAPP queda dedicado íntegramente a TusAPP según la decisión del usuario.

## Aplicar desde Google Cloud Shell

1. Abrí [Google Cloud Shell](https://console.cloud.google.com/?cloudshell=true).
2. Cloná el repositorio y entrá a la rama de integración:
   ```bash
   git clone https://github.com/TusAPP-web/TussAPP.git
   cd TussAPP
   git fetch origin
   git checkout integration/gimapp-team-plan-capacity
   ```
3. Ejecutá:
   ```bash
   bash admin/iam/setup-roles.sh
   ```
4. El script muestra la cuenta activa y pide escribir `APLICAR` antes de realizar cambios. Los bindings quedan condicionados a `projects/{proyecto}/databases/(default)`; no abarcan otras bases de datos.

La persona que lo ejecuta necesita permisos para crear/actualizar roles IAM personalizados y agregar bindings de proyecto en ambos proyectos. Si el script informa falta de permisos, no concedas Owner por comodidad: compartí el error exacto para identificar el permiso faltante.

## Después de aplicar

- Confirmar que los dos roles aparecen en IAM de sus respectivos proyectos.
- Confirmar que la cuenta runtime tiene ambos roles.
- Luego se puede desplegar la función desde el proyecto TusAPP. Si el despliegue indica falta de `iam.serviceAccounts.actAs`, otorgar `roles/iam.serviceAccountUser` sobre **esta cuenta dedicada** a la identidad que despliega, no sobre todas las cuentas del proyecto.
