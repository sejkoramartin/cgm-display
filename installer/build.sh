#!/bin/sh
# Builds the Windows installer on Linux.
# Needs: apt install mono-mcs binutils-mingw-w64-x86-64 curl, and "npm run build" first.
set -e
cd "$(dirname "$0")"
mkdir -p ../dist
# Microsoft's own reference libraries. Mono's have extra methods that Windows doesn't know,
# so a program built with them compiles here and then fails there.
REF=../dist/net45
# A fixed version, checked against reference.sha256.
FROM=https://raw.githubusercontent.com/mono/reference-assemblies/02349172cfa5732cdf2c6c5aa5d1dd2315213b70/v4.5
mkdir -p $REF
for dll in mscorlib System System.Core System.Windows.Forms System.Drawing System.Web.Extensions System.IO.Compression System.IO.Compression.FileSystem; do
  [ -s $REF/$dll.dll ] || curl -sSfL --retry 6 --retry-all-errors -o $REF/$dll.dll $FROM/$dll.dll
done
(cd $REF && sha256sum -c --quiet ../../installer/reference.sha256)
# The version lives only in package.json.
VERSION=$(sed -n 's/^ *"version": "\([0-9.]*\)".*/\1/p' ../package.json | head -1)
sed "s/1,0,0,0/$(echo $VERSION | tr . ,),0/; s/1\.0\.0/$VERSION/" app.rc > ../dist/app.rc
cp app.manifest icon.ico ../dist/
(cd ../dist && x86_64-w64-mingw32-windres --preprocessor=cat -O res app.rc app.res)
printf '[assembly: System.Reflection.AssemblyVersion("%s.0")]\n' "$VERSION" > ../dist/Version.cs
mcs -nologo -optimize+ -langversion:7 -target:winexe -platform:x64 -noconfig -nostdlib -win32res:../dist/app.res \
  -resource:../install/worker.js,worker.js \
  -r:$REF/mscorlib.dll,$REF/System.dll,$REF/System.Core.dll,$REF/System.Windows.Forms.dll,$REF/System.Drawing.dll \
  -r:$REF/System.Web.Extensions.dll,$REF/System.IO.Compression.dll,$REF/System.IO.Compression.FileSystem.dll \
  -out:../dist/CGM-Display-instalace.exe Program.cs Cloudflare.cs Texts.cs ../dist/Version.cs "$@"
rm ../dist/app.res ../dist/app.rc ../dist/app.manifest ../dist/icon.ico ../dist/Version.cs
echo "Built version $VERSION"
