#!/bin/sh
# Builds the Windows installer on Linux.
# Needs: apt install mono-mcs binutils-mingw-w64-x86-64 curl, and "npm run build" first.
set -e
cd "$(dirname "$0")"
mkdir -p ../dist
# Microsoft's own reference libraries. Mono's have extra methods that Windows doesn't know,
# so a program built with them compiles here and then fails there.
REF=../dist/net45
FROM=https://raw.githubusercontent.com/mono/reference-assemblies/main/v4.5
mkdir -p $REF
for dll in mscorlib System System.Core System.Windows.Forms System.Drawing System.Web.Extensions System.IO.Compression System.IO.Compression.FileSystem; do
  [ -s $REF/$dll.dll ] || curl -sSfL -o $REF/$dll.dll $FROM/$dll.dll
done
x86_64-w64-mingw32-windres --preprocessor=cat -O res app.rc ../dist/app.res
mcs -nologo -optimize+ -langversion:7 -target:winexe -platform:x64 -noconfig -nostdlib -win32res:../dist/app.res \
  -resource:../install/worker.js,worker.js \
  -r:$REF/mscorlib.dll,$REF/System.dll,$REF/System.Core.dll,$REF/System.Windows.Forms.dll,$REF/System.Drawing.dll \
  -r:$REF/System.Web.Extensions.dll,$REF/System.IO.Compression.dll,$REF/System.IO.Compression.FileSystem.dll \
  -out:../dist/CGM-Display-instalace.exe Program.cs Cloudflare.cs Texts.cs "$@"
rm ../dist/app.res
