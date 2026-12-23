#!/bin/bash
# Local instance: PORT=8091 ./start.sh (default 8091; 8090 is used by the minigames page on this Mac).
# DEV_STATIC=1 serves the frontend straight from the source tree (edit & reload, no rebuild).
cd "$(dirname "$0")"
export JAVA_HOME=${JAVA_HOME:-/Library/Java/JavaVirtualMachines/temurin-8.jdk/Contents/Home}
PORT=${PORT:-8091}
pkill -f "java .*-jar run\.jar" 2>/dev/null && sleep 2
# run a copy: rebuilding target/ while the JVM runs would otherwise break lazy class loading
cp ../server/target/known-universe.jar run.jar
export KU_DATA=./data
# optional local administrator (KU_ADMIN_USER / KU_ADMIN_PASSWORD, 12+ characters), never committed anywhere
[ -f admin.env ] && set -a && . ./admin.env && set +a
EXTRA=""
[ -n "$DEV_STATIC" ] && EXTRA="--spring.web.resources.static-locations=file:$(cd ../server/src/main/resources/static && pwd)/"
nohup "$JAVA_HOME/bin/java" -Xmx384m -jar run.jar --server.port=$PORT $EXTRA > app.log 2>&1 &
echo "started: http://localhost:$PORT/  (log: run-local/app.log)"
