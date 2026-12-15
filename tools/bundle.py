"""Genera un solo archivo HTML jugable sin internet (Alas-de-Eternia-3D.html).
Uso:  npm i three@0.170.0 esbuild  (una vez, en una carpeta de trabajo)
      npx esbuild js/render3d.js --bundle --format=iife --minify --outfile=/tmp/r3.bundle.js
      python3 tools/bundle.py /tmp/r3.bundle.js salida.html
"""
import re, sys, os, base64

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bundle, out = sys.argv[1], sys.argv[2]
rd = lambda p: open(os.path.join(root, p), encoding='utf-8').read()
h = rd('index.html')
h = h.replace('<link rel="stylesheet" href="css/style.css">', '<style>\n' + rd('css/style.css') + '\n</style>')
for f in ['data', 'engine', 'ui', 'game']:
    h = h.replace(f'<script src="js/{f}.js"></script>', '<script>\n' + rd(f'js/{f}.js') + '\n</script>')
b64 = lambda f: 'data:model/gltf-binary;base64,' + base64.b64encode(open(os.path.join(root, 'assets', f), 'rb').read()).decode()
models = '<script>window.__MODELS={soldier:"%s",michelle:"%s"};</script>\n' % (b64('Soldier.glb'), b64('Michelle.glb'))
r3 = open(bundle, encoding='utf-8').read().replace('</script', '<\\/script')
h = re.sub(r'<script type="importmap">.*?</script>\s*<script type="module" src="js/render3d.js"></script>',
           lambda m: models + '<script>\n' + r3 + '\n</script>', h, flags=re.S)
h = h.replace(' · Necesita internet para cargar el motor 3D.', '')
open(out, 'w', encoding='utf-8').write(h)
print('ok', out, len(h))
