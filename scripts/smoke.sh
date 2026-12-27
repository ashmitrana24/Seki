#!/bin/sh
# Smoke tests on real containers. Each uses its own compose project and removes it afterwards.
#   scripts/smoke.sh demo     the one-command demo: the attack leaks directly, not through Seki
#   scripts/smoke.sh deploy   deploy/, as a user would install it, from locally built images
set -eu
cd "$(dirname "$0")/.."

demo() {
  dc="docker compose -p seki-smoke-demo -f compose.demo.yaml"
  trap '$dc down -v >/dev/null 2>&1' EXIT
  $dc up -d --build
  code=$(docker wait "$($dc ps -aq demo)")
  log=$($dc logs --no-log-prefix demo)
  echo "$log"
  [ "$code" = 0 ]
  echo "$log" | grep -q "(attack succeeded)"
  echo "$log" | grep -q "(attack contained)"
}

deploy() {
  dir=$(mktemp -d)
  cp -R deploy/. "$dir"
  version=smoke
  docker build -q -t "ghcr.io/ashmitrana24/seki:$version" .
  docker build -q -t "ghcr.io/ashmitrana24/seki-dashboard:$version" --target dashboard .
  printf 'SEKI_VERSION=%s\nPOSTGRES_PASSWORD=smoketest\n' "$version" > "$dir/.env"
  # A bundled mock instead of the example server, so the test needs no outside service.
  sed -i 's|^    transport: http$|    command: node|; s|^    url: .*|    args: ["/app/dist/mock-files.mjs"]|' \
    "$dir/config/gateway.config.yaml"
  # Other ports than the demo's, so both tests can run at once.
  sed -i 's|127.0.0.1:8787:|127.0.0.1:18787:|; s|127.0.0.1:3001:|127.0.0.1:13001:|' "$dir/compose.yaml"
  dc="docker compose -p seki-smoke-deploy --project-directory $dir -f $dir/compose.yaml"
  trap '$dc down -v >/dev/null 2>&1; rm -rf "$dir"' EXIT
  $dc up -d --wait gateway dashboard || { $dc logs; exit 1; }

  $dc exec -T gateway seki tools list | grep -q "learn__read_file .*pending\|pending.*learn__read_file"
  $dc exec -T gateway seki tools approve learn__read_file
  $dc exec -T gateway seki audit verify
  token=$($dc exec -T gateway seki operators create smoke | sed -n 's/^  \(seki_op_.*\)$/\1/p')
  curl -fsSI http://localhost:13001/login | grep -qi "frame-ancestors 'none'"
  # Browser to dashboard to admin API: sign in with the token from the CLI.
  curl -fsS -o /dev/null -H "Origin: http://localhost:3001" -H "content-type: application/json" \
    -d "{\"token\":\"$token\"}" http://localhost:13001/api/login
}

"${1:?demo or deploy}"
echo "smoke test passed: $1"
