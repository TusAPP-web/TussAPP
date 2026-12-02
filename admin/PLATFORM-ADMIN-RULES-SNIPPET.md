# Reglas completas para TusAPP Admin

Las reglas actuales publicadas en el proyecto TusAPP (`punto-electro-f3b73`) fueron revisadas por el usuario. La versión completa preparada para desplegar está en [`firestore.rules`](./firestore.rules).

**No agregues solamente un match de administrador mientras permanezca la regla general** `allow read, write: if request.auth != null;`: Firestore combina permisos coincidentes con OR, por lo que una regla más específica que deniegue no anula una regla general que permita.

El archivo completo mantiene el acceso autenticado actual a los demás documentos, pero excluye la colección `platformAdmins` de esa regla general usando el primer segmento de ruta (`collection != 'platformAdmins'`). En esa colección:
- cada UID puede leer únicamente su propio documento si `enabled == true`;
- `list`, `create`, `update` y `delete` están denegados al cliente;
- la cuenta administradora se provisiona desde Firebase Console.

Para desplegar solo estas reglas (sin desplegar Functions), desde la raíz del repositorio ejecutá:

```bash
firebase deploy --config admin/firebase.json --project punto-electro-f3b73 --only firestore:rules
```

Este archivo es el conjunto completo de reglas para el proyecto TusAPP según las reglas que el usuario compartió. No lo despliegues en el proyecto GimAPP.
