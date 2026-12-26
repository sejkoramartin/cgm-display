#!/bin/sh
# Builds the Windows installer on Linux: apt install mono-mcs binutils-mingw-w64-x86-64
# (and the libmono-*4.0-cil packages for the libraries below). Needs "npm run build" first.
set -e
cd "$(dirname "$0")"
mkdir -p ../dist
x86_64-w64-mingw32-windres --preprocessor=cat -O res app.rc ../dist/app.res
mcs -nologo -optimize+ -target:winexe -platform:x64 -sdk:4.5 -win32res:../dist/app.res \
  -resource:../install/worker.js,worker.js \
  -r:System.Windows.Forms,System.Drawing,System.Web.Extensions,System.IO.Compression,System.IO.Compression.FileSystem \
  -out:../dist/CGM-Display-instalace.exe Program.cs Cloudflare.cs Texts.cs "$@"
rm ../dist/app.res
