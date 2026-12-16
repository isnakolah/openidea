#!/bin/sh
# Builds the startup hook the IDE loads into .NET web projects it starts. Commit the result.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out" bin obj' EXIT
dotnet build -c Release -nologo -v quiet -o "$out" OpenIdea.RequestTrace.csproj
cp "$out/OpenIdea.RequestTrace.dll" .
