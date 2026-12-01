# Estado actual de planes en GimAPP

Este documento registra únicamente comportamientos encontrados en el código y en los cambios ya fusionados. No constituye una nueva definición comercial de FREE, PRO o GOLD.

## Fuente central y espejo de la aplicación

- TusAPP Admin registra el plan central en `platformSubscriptions/gimapp__{gymId}` dentro de Punto Electro.
- GimAPP sigue leyendo `gyms/{gymId}.plan` como espejo local, porque sus reglas y controles actuales ya consultan ese campo.
- Al crear un gimnasio, Firestore exige que el plan inicial sea `free`.
- Las reglas de Firestore impiden que el propietario cambie el plan desde el cliente.
- La función de TusAPP Admin actualiza el registro central y sincroniza el campo local. El estado central queda `syncStatus: synced` únicamente cuando la sincronización finaliza.

## Funciones que ya tienen una condición de plan

| Función | FREE | PRO / GOLD | Evidencia de implementación |
|---|---|---|---|
| Asignar, cambiar o quitar horarios desde la ficha del cliente | Disponible para el propietario | Disponible | PR #5, ficha de cliente |
| Gestión directa de clientes desde vacantes/calendario | No disponible | Disponible | PR #5 y validaciones del panel |
| Enlace de WhatsApp desde el teléfono del cliente | No disponible | Disponible | PR #3 y PR #4 |

## Solicitud de mejora implementada en esta etapa

- El propietario puede solicitar PRO o GOLD desde la pestaña Planes.
- Solo se permite una solicitud en curso por propietario y gimnasio.
- Los estados son pendiente, en revisión, aprobada o rechazada.
- La aprobación la realiza TusAPP Admin; el plan se sincroniza centralmente y en el documento local que GimAPP consulta.
- La solicitud no cobra ni activa el plan antes de la aprobación.

## Lo que todavía no está implementado como autoservicio

- La pantalla **Planes** de GimAPP muestra el plan actual, permite solicitar PRO/GOLD y muestra el estado de la solicitud.
- No hay checkout ni activación automática por pago.
- No hay precios ni periodicidad configurados.
- No hay vencimiento, renovación, cancelación, reembolso ni período de gracia.
- No se encontró una matriz central de capacidades que permita agregar nuevas aplicaciones sin modificar su código.

## Criterio para la siguiente etapa

No agregar ni quitar funciones de un plan por iniciativa. Primero se debe confirmar la matriz comercial definitiva. La etapa actual permite al propietario solicitar una mejora y al administrador autorizado aprobarla o rechazarla; la aprobación cambia el valor del plan que GimAPP ya consulta.
