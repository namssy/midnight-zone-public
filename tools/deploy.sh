#!/usr/bin/env bash
# 배포 스크립트: 커밋된 소스(HEAD)를 서버에 맞추고 그 자리에서 이미지를 빌드해 띄운다.
#
#   tools/deploy.sh <ssh 호스트> <서버의 프로젝트 폴더> [--dry-run]
#   예: tools/deploy.sh my-server /home/me/midnight-zone
#
# - 추적 중인 파일만 올라간다. 커밋하지 않은 변경은 배포되지 않는다.
# - 서버 폴더를 HEAD와 똑같이 맞춘다 (저장소에서 지운 파일은 서버에서도 지운다).
#   서버에만 있는 .env와 data/는 건드리지 않는다.
# - 올라간 커밋은 서버 폴더의 .deployed 파일에 남는다.
# - --dry-run: 서버에서 바뀔 파일 목록만 보여 주고 끝낸다.
set -euo pipefail

if [[ $# -lt 2 ]]; then
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
fi
host=$1
dir=$2
dry_run=${3:-}

cd "$(git rev-parse --show-toplevel)"
revision=$(git rev-parse --short HEAD)
branch=$(git rev-parse --abbrev-ref HEAD)
if [[ -n $(git status --porcelain) ]]; then
  echo "주의: 커밋하지 않은 변경이 있다. 배포에는 포함되지 않는다 (HEAD $revision 기준)." >&2
fi

export_dir=$(mktemp -d)
trap 'rm -rf "$export_dir"' EXIT
git archive HEAD | tar -x -C "$export_dir"
printf '%s %s %s\n' "$revision" "$branch" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$export_dir/.deployed"

# 내용이 같은 파일은 다시 보내지 않는다 (git archive는 수정 시각을 커밋 시각으로 맞춰 놓아서 시각으로는 비교할 수 없다).
rsync_options=(-rlpz --checksum --delete --exclude=/.env --exclude=/data/)
if [[ $dry_run == --dry-run ]]; then
  echo "서버에서 바뀔 파일 ($host:$dir, HEAD $revision):"
  rsync "${rsync_options[@]}" --dry-run --itemize-changes "$export_dir/" "$host:$dir/"
  exit 0
fi

echo "소스 동기화: $revision ($branch) → $host:$dir"
rsync "${rsync_options[@]}" "$export_dir/" "$host:$dir/"

echo "이미지 빌드와 재시작"
# shellcheck disable=SC2029  # $dir은 일부러 로컬에서 펼친다
ssh "$host" "cd '$dir' && docker compose up -d --build"

echo "상태 확인"
for _ in $(seq 1 30); do
  status=$(ssh "$host" "docker inspect --format '{{.State.Health.Status}}' midnight-zone" 2>/dev/null || true)
  if [[ $status == healthy ]]; then
    echo "배포 완료: $revision ($branch), 컨테이너 healthy"
    exit 0
  fi
  sleep 2
done
echo "컨테이너가 healthy 상태가 되지 않았다 (마지막 상태: ${status:-알 수 없음}). 'docker logs midnight-zone'을 확인한다." >&2
exit 1
