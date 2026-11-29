#!/usr/bin/env bash
# Prosi Codexa o review PR-a w tym repo: dodaje komentarz „@codex review” – i nic więcej.
#   scripts/codex-review.sh <numer PR>
# Agent (Claude) ma zgodę na uruchamianie tylko tego skryptu (.claude/settings.json), więc treść
# komentarza i repozytorium są tu zaszyte na stałe, a argument to wyłącznie numer.
set -euo pipefail
pr="${1:-}"
if [[ $# -ne 1 || ! "$pr" =~ ^[0-9]{1,6}$ ]]; then
	echo "Użycie: $0 <numer PR>" >&2
	exit 2
fi
# Tylko pull requesty (endpoint komentarzy przyjąłby też zwykłe issue – review Codexa).
if ! gh api "repos/swider8814/proem-quiz/pulls/${pr}" --jq '.number' >/dev/null 2>&1; then
	echo "#${pr} to nie jest pull request w swider8814/proem-quiz" >&2
	exit 3
fi
gh api "repos/swider8814/proem-quiz/issues/${pr}/comments" -f body='@codex review' --jq '.html_url'
