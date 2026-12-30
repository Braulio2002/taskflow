#!/usr/bin/env bash
# Revisa lo que no es de un solo servicio: scripts, Dockerfiles, SQL, infraestructura,
# workflows, documentos, claves y fallas de seguridad en el código. CI ejecuta este mismo archivo, así los dos dan la misma respuesta.
# Uso: bash scripts/check-repository.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
# Docker en Windows necesita una ruta como D:/proyecto; "pwd -W" solo existe ahí.
ROOT=$(pwd -W 2> /dev/null || pwd)

SHELLCHECK=koalaman/shellcheck:v0.11.0@sha256:61862eba1fcf09a484ebcc6feea46f1782532571a34ed51fedf90dd25f925a8d
HADOLINT=hadolint/hadolint:v2.14.0@sha256:27086352fd5e1907ea2b934eb1023f217c5ae087992eb59fde121dce9c9ff21e
SQLFLUFF=sqlfluff/sqlfluff:4.0.4@sha256:8abbddca6c8021f6263f150ffc8cf3289b62fe0ace0c44ba7eb4fd39e9697f59
SQUAWK=ghcr.io/sbdchd/squawk:2.75.0@sha256:5c1fddeee26b652888ab773080539962ee39376a40b427be50109d973d167261
ACTIONLINT=rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
GITLEAKS=zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f
SEMGREP=semgrep/semgrep:1.183.0@sha256:2e45517a85e13a9cca14a2a00df6bb48affd66b8ebfae1b0991cd57578362fb0
TRIVY=aquasec/trivy:0.76.1@sha256:790fd66d1697395d8693d1acaa1ea702406a20f109b6fc7bac8db623eca6c06c
TERRAFORM=hashicorp/terraform:1.17.3@sha256:6d6999dfef9c3b8c2e2b34bd13cd8c5f856b17565933d505c62add4893891a0f

LOGS=$(mktemp -d)
trap 'rm -rf "$LOGS"' EXIT

# in_container <imagen> <argumentos>: ejecuta una herramienta sobre el repositorio, sin poder escribir.
# Como root dentro del contenedor, para leer también un clon con los permisos cerrados.
in_container() {
  docker run --rm --user 0:0 --volume "$ROOT:/repo:ro" --workdir /repo "$@"
}

# files <patrón>: los archivos que Git publica o publicaría, y que existen
files() {
  # Con quotePath activo, que es lo normal, Git escribe "gu\303\255a.md" en vez de guía.md y se saltaría sin aviso.
  git -c core.quotePath=false ls-files --cached --others --exclude-standard --deduplicate -- "$@" |
    while IFS= read -r file; do
      if [[ -f "$file" ]]; then printf '%s\n' "$file"; fi
    done
}

# on_files <patrón> <argumentos de in_container>: agrega los archivos al final, y falla si no hay ninguno
on_files() {
  local pattern=$1 file
  local found=()
  shift
  while IFS= read -r file; do found+=("$file"); done < <(files "$pattern")
  if ((${#found[@]} == 0)); then
    printf 'no files match %s\n' "$pattern"
    return 1
  fi
  in_container "$@" "${found[@]}"
}

# on_published <imagen> <orden>: ejecuta la orden dentro de una copia de lo que se publica, y de nada más
on_published() {
  files | tar -cf - -T - | docker run --rm --interactive --entrypoint sh "$1" -c "
    mkdir /tmp/files && cd /tmp/files && tar -xf - && $2"
}

scripts() { on_files '*.sh' "$SHELLCHECK" --external-sources; }

dockerfiles() { on_files '*Dockerfile' --entrypoint hadolint "$HADOLINT"; }

sql_style() { in_container "$SQLFLUFF" lint --processes 1 database; }

# Solo la ida: la vuelta de una migración borra tablas a propósito.
sql_safety() {
  local file checked=0 status=0
  while IFS= read -r file; do
    checked=$((checked + 1))
    sed '/^-- migrate:down/,$d' "$file" |
      in_container --interactive --platform linux/amd64 "$SQUAWK" --stdin-filepath "$file" || status=1
  done < <(files 'database/*.sql')
  if ((checked == 0)); then
    printf 'no migrations were found\n'
    return 1
  fi
  return "$status"
}

workflows() { in_container "$ACTIONLINT" -color; }

infrastructure() {
  on_published "$TRIVY" 'trivy config --quiet --exit-code 1 --severity HIGH,CRITICAL .'
}

compose() { docker compose config --quiet; }

# El diseño en AWS: formato y validación, sin credenciales ni estado. Descarga los proveedores que fija
# .terraform.lock.hcl, y falla si el archivo ya no corresponde a lo que piden los .tf.
terraform_design() {
  on_published "$TERRAFORM" 'cd infrastructure/aws && terraform fmt -check -recursive -diff &&
    terraform init -backend=false -input=false -lockfile=readonly -no-color > /tmp/init.log ||
    { cat /tmp/init.log; exit 1; }
    terraform validate -no-color'
}

# Busca fallas de seguridad en el código. Las reglas se descargan, y no se envía nada del proyecto.
# La regla excluida es EXC-006: está en docs/exceptions.md.
code() {
  on_published "$SEMGREP" 'semgrep scan --metrics off --error --quiet --timeout 30 \
    --config p/default --config p/typescript --config p/react --config p/nodejs --config p/python \
    --config p/owasp-top-ten \
    --exclude-rule generic.nginx.security.header-redefinition.header-redefinition .'
}

# Busca claves en los archivos que se publican y también en los commits anteriores.
secrets() {
  on_published "$GITLEAKS" 'gitleaks dir --redact --no-banner --ignore-gitleaks-allow .'
  in_container --env GIT_CONFIG_COUNT=1 --env GIT_CONFIG_KEY_0=safe.directory --env GIT_CONFIG_VALUE_0=/repo \
    "$GITLEAKS" git --redact --no-banner --ignore-gitleaks-allow /repo
}

# referenced_paths <documento>: las rutas que enlaza o nombra, desde la raíz del repositorio
referenced_paths() {
  # Un enlace parte de la carpeta del documento, así que se resuelven "carpeta/../" y "./".
  { grep -oE '\]\([^)#]+' "$1" || true; } | sed 's/^](//' | { grep -v '://' || true; } |
    sed -e "s|^|$(dirname "$1")/|" -e 's|/$||' -e ':a' -e 's|[^/.][^/]*/\.\./||' -e 'ta' -e 's|^\./||'
  # Una ruta escrita en el texto parte de la raíz. Se toma entera y después se mira cómo empieza.
  { grep -oE '[A-Za-z0-9_.:/-]+\.[a-z]+' "$1" || true; } |
    { grep -E '^(\.github|api|contracts|database|docs|infrastructure|scripts|tests|web|worker)/' || true; }
}

# Falla si un documento apunta a algo que no se publica. Se compara con la lista de Git y no con el disco:
# Windows no distingue mayúsculas, y en este equipo puede haber archivos que nadie más tiene.
documents() {
  local file path status=0
  files > "$LOGS/published"
  while IFS= read -r file; do
    while IFS= read -r path; do
      if ! awk -v path="$path" '$0 == path || index($0, path "/") == 1 { found = 1 } END { exit !found }' \
        "$LOGS/published"; then
        printf '%s points to a file that is not published: %s\n' "$file" "$path"
        status=1
      fi
    done < <(referenced_paths "$file")
    if grep -nE '@@[A-Z0-9_]+@@' "$file"; then
      printf '%s still has a value to fill in\n' "$file"
      status=1
    fi
  done < <(files '*.md')
  return "$status"
}

# La versión que anuncia CHANGELOG.md es la de los tres servicios y la del contrato.
versions() {
  local latest file status=0
  latest=$(sed -n 's/^## \[\([0-9.]*\)\].*/\1/p' CHANGELOG.md | head -n 1)
  for file in api/package.json web/package.json worker/pyproject.toml contracts/openapi.json; do
    # La primera "version" de cada archivo es la suya.
    if ! grep -m 1 -E '"?version"? *[:=]' "$file" | grep -qF "\"$latest\""; then
      printf '%s is not at version %s\n' "$file" "$latest"
      status=1
    fi
  done
  return "$status"
}

checks=(scripts dockerfiles sql_style sql_safety workflows infrastructure terraform_design compose code secrets documents versions)
pids=()
for check in "${checks[@]}"; do
  "$check" > "$LOGS/$check" 2>&1 &
  pids+=("$!")
done

failures=0
for i in "${!checks[@]}"; do
  if wait "${pids[$i]}"; then
    printf 'ok    %s\n' "${checks[$i]}"
  else
    printf 'FAIL  %s\n' "${checks[$i]}"
    sed 's/^/      /' "$LOGS/${checks[$i]}"
    failures=$((failures + 1))
  fi
done

if ((failures > 0)); then
  printf '\n%s checks failed\n' "$failures"
  exit 1
fi
printf '\nAll good\n'
