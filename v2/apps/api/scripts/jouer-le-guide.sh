# À charger dans une étape de GitHub Actions :  . apps/api/scripts/jouer-le-guide.sh
#
# `jouer <nom>` tape un bloc de commandes du guide v2/BASCULE.md, tel qu'il y est
# écrit, dans l'interpréteur de l'étape : les variables qu'il pose (API, BASE, V1…)
# restent donc disponibles pour les blocs suivants, comme chez la personne qui suit
# le guide.
jouer() {
  node "$(dirname "${BASH_SOURCE[0]}")/commande-du-guide.mjs" "$1" > "$RUNNER_TEMP/bloc-du-guide.sh" || return 99
  # shellcheck disable=SC1091
  . "$RUNNER_TEMP/bloc-du-guide.sh"
}
