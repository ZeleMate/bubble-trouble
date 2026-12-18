import sys, glob, os
from PIL import Image
import numpy as np
src, out = sys.argv[1], sys.argv[2]
def down(p, n=40):
    a = np.asarray(Image.open(p).convert('RGBA'), float) / 255
    k = a.shape[0] // n
    al = a[..., 3:]; pm = a[..., :3] * al
    pm = pm.reshape(n, k, n, k, 3).mean((1, 3)); al = al.reshape(n, k, n, k, 1).mean((1, 3))
    c = pm / np.maximum(al, 1e-4)
    # 1996 sprites have hard edges; a dark rim keeps them crisp on a busy floor
    edge = (al < .98) & (al >= .45)
    c = np.where(edge, c * .62, c)
    b = np.array([[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]]) / 16 - .5
    c = np.round((c + np.tile(b, (n//4, n//4))[..., None] * .045) * 23) / 23
    return Image.fromarray((np.dstack([np.clip(c, 0, 1), (al[..., 0] >= .45) * 1.0]) * 255).astype('uint8'), 'RGBA')
os.makedirs(out, exist_ok=True)
names = sorted(os.path.basename(p)[:-4] for p in glob.glob(src + '/*.png'))
for n in names: down(f'{src}/{n}.png').save(f'{out}/{n}.png')
rows = [[f'pip_swim_{d}_{f}' for f in range(8)] for d in range(8)] + [[f'pip_idle_6_{f}' for f in range(8)], [f'pip_push_0_{f}' for f in range(4)] + [f'pip_push_6_{f}' for f in range(4)], [f'pip_die_{f}' for f in range(8)]] + [[f'urchin_{d}_{f}' for f in range(8)] for d in (0, 6)]
S = 80; sh = Image.new('RGB', (8*S, len(rows)*S), '#0a3340')
for y, r in enumerate(rows):
    for x, n in enumerate(r):
        i = Image.open(f'{out}/{n}.png').resize((S, S), 0); sh.paste(i, (x*S, y*S), i)
sh.save(out + '/../contact.png')
