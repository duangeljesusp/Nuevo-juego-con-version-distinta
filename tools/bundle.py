"""Genera un solo archivo HTML jugable sin internet (Alas-de-Eternia-3D.html).
Uso:  npm i three@0.170.0 esbuild  (una vez, en una carpeta de trabajo)
      npx esbuild js/render3d.js --bundle --format=iife --minify --outfile=/tmp/r3.bundle.js
      python3 tools/bundle.py /tmp/r3.bundle.js salida.html

Todos los archivos de assets/ (modelos .glb, texturas .jpg, cielo .hdr) se incrustan en base64
dentro de window.__ASSETS = {"ruta/relativa": "data:...;base64,..."}. El motor los decodifica con
atob + Blob/createImageBitmap o GLTFLoader.parseAsync, sin fetch (funciona con CSP connect-src 'none').
"""
import re, sys, os, base64, json

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bundle, out = sys.argv[1], sys.argv[2]
rd = lambda p: open(os.path.join(root, p), encoding='utf-8').read()
h = rd('index.html')
h = h.replace('<link rel="stylesheet" href="css/style.css">', '<style>\n' + rd('css/style.css') + '\n</style>')
for f in ['data', 'engine', 'roster', 'ui', 'game']:
    h = h.replace(f'<script src="js/{f}.js"></script>', '<script>\n' + rd(f'js/{f}.js') + '\n</script>')

MIME = {'.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.hdr': 'application/octet-stream'}
assets = {}
adir = os.path.join(root, 'assets')
for dp, _, files in os.walk(adir):
    for fn in sorted(files):
        ext = os.path.splitext(fn)[1].lower()
        if ext not in MIME: continue
        full = os.path.join(dp, fn)
        rel = os.path.relpath(full, adir).replace(os.sep, '/')
        if rel.startswith('legacy/'): continue  # modelos antiguos: solo de respaldo en línea
        assets[rel] = 'data:%s;base64,%s' % (MIME[ext], base64.b64encode(open(full, 'rb').read()).decode())
models = '<script>window.__ASSETS=%s;</script>\n' % json.dumps(assets, separators=(',', ':'))
r3 = open(bundle, encoding='utf-8').read().replace('</script', '<\\/script')
h = re.sub(r'<script type="importmap">.*?</script>\s*<script type="module" src="js/render3d.js"></script>',
           lambda m: models + '<script>\n' + r3 + '\n</script>', h, flags=re.S)
h = h.replace(' · Necesita internet para cargar el motor 3D.', '')
open(out, 'w', encoding='utf-8').write(h)
print('ok', out, len(h), 'bytes,', len(assets), 'recursos')
