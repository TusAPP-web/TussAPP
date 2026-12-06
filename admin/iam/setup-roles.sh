#!/usr/bin/env bash
set -euo pipefail

TUSAPP_PROJECT="punto-electro-f3b73"
GIMAPP_PROJECT="gimapp-67719"
RUNTIME_SA="tusapp-admin-runtime@punto-electro-f3b73.iam.gserviceaccount.com"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

command -v gcloud >/dev/null || { echo "ERROR: gcloud CLI no está instalado."; exit 1; }
gcloud auth list --filter=status:ACTIVE --format="value(account)" | grep -q . || {
  echo "ERROR: iniciá sesión primero con gcloud auth login."; exit 1;
}

echo "Cuenta activa:"
gcloud auth list --filter=status:ACTIVE --format="value(account)"
echo
echo "Este script agregará permisos de Firestore para la cuenta:"
echo "  ${RUNTIME_SA}"
echo "  TusAPP: lectura + consulta + crear/actualizar documentos"
echo "  GimAPP: lectura + consulta + actualizar documentos (sin crear/borrar)"
echo
read -r -p "Confirmá escribiendo APLICAR: " CONFIRM
[[ "${CONFIRM}" == "APLICAR" ]] || { echo "Cancelado; no se hicieron cambios."; exit 0; }

ensure_role() {
  local project="$1" role_id="$2" role_file="$3"
  if gcloud iam roles describe "${role_id}" --project="${project}" >/dev/null 2>&1; then
    gcloud iam roles update "${role_id}" --project="${project}" --file="${role_file}"
  else
    gcloud iam roles create "${role_id}" --project="${project}" --file="${role_file}"
  fi
}

ensure_role "${TUSAPP_PROJECT}" "tusappAdminRuntime" "${SCRIPT_DIR}/tusapp-admin-runtime.yaml"
ensure_role "${GIMAPP_PROJECT}" "gimappPlanManager" "${SCRIPT_DIR}/gimapp-plan-manager.yaml"

gcloud projects add-iam-policy-binding "${TUSAPP_PROJECT}" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="projects/${TUSAPP_PROJECT}/roles/tusappAdminRuntime" \
  --condition="expression=resource.name == 'projects/${TUSAPP_PROJECT}/databases/(default)',title=TusAPP default Firestore database,description=Limit runtime access to the default Firestore database"

gcloud projects add-iam-policy-binding "${GIMAPP_PROJECT}" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="projects/${GIMAPP_PROJECT}/roles/gimappPlanManager" \
  --condition="expression=resource.name == 'projects/${GIMAPP_PROJECT}/databases/(default)',title=GimAPP default Firestore database,description=Limit runtime access to the default Firestore database"

echo
echo "Permisos IAM agregados. No se crearon claves ni se modificaron reglas Firestore."
