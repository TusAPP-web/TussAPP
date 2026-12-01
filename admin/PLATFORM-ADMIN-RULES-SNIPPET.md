# Regla mínima para TusAPP Admin

Este fragmento es para **integrar dentro de las reglas actuales de Firestore del proyecto Punto Electro** (`punto-electro-f3b73`). No es un archivo completo de reglas y no debe desplegarse como reemplazo.

```firestore
match /platformAdmins/{uid} {
  allow get: if request.auth != null
    && request.auth.uid == uid
    && resource.data.enabled == true;
  allow list: if false;
  allow create, update, delete: if false;
}
```

El panel necesita leer únicamente su propio documento `platformAdmins/{UID}`. La función de servidor verifica el mismo documento con Admin SDK, que no depende de estas reglas del cliente.

**Antes de publicar:** revisar todas las reglas existentes. Firestore combina permisos con OR; un `allow read, write: if true` en otra coincidencia también daría acceso. No modificar ni reemplazar reglas de Punto Electro sin comparar con la versión publicada.
