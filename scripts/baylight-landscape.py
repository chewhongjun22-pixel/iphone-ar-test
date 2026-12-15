"""Bake the fictional island of Kestrel Reach. Run with Python, NumPy and Pillow.
The game loads only the baked maps. No network, survey or imagery inputs.
Coordinates are in table radii with north at -z. Heights are packed into RG
at 1:65535, B stores canopy cover. The 3D surface and the inset share one map.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[1] / "web" / "baylight"
N = 2049
rng = np.random.default_rng(70233)
axis = np.linspace(-1, 1, N, dtype=np.float32)
x, z = np.meshgrid(axis, axis)
sites = [(-.505, .052), (.01, -.245), (.492, .046)]


def sat(a):
    return np.clip(a, 0., 1.)


def smooth(a, b, v):
    t = sat((v-a)/(b-a))
    return t*t*(3-2*t)


def noise(n, m=None):
    raw = rng.uniform(-1, 1, (m or n, n)).astype(np.float32)
    return np.asarray(Image.fromarray(raw).resize((N, N), Image.Resampling.BICUBIC))


def fractal(f, k, falloff=.5):
    return sum(noise(f*2**i)*falloff**i for i in range(k))


def mound(a, b, width, depth, tilt=0):
    return np.exp(-(((u-a+(w-b)*tilt)/width)**2+((w-b)/depth)**2))


def blend(a, b, t):
    c = t[..., None]
    return np.asarray(a, dtype=np.float32)*(1-c) + np.asarray(b, dtype=np.float32)*c


# Warped folds with a chain of higher, weathered summits and one low coast.
u = x + .072*fractal(7, 7)
w = z + .074*fractal(8, 7)
fold = (mound(-.35, -.52, .225, .49, .55)*.79 + mound(.25, -.65, .35, .17, -.65)*.89 +
        mound(.69, -.29, .19, .55, -.44)*.83 + mound(.81, .36, .21, .36, .54)*.49 +
        mound(.235, .24, .123, .28, .42)*.24 + mound(-.28, .19, .152, .285, -.3)*.29 +
        mound(-.73, -.51, .13, .25)*.35)
rough = (np.abs(fractal(12, 8, .52))*.20 + np.abs(fractal(22, 7))*.079)
shelf = (.635+.09*np.sin(u*7+w*2)+.075*fractal(7, 6)-w-.16*u*u)
west = (u+.756-.055*np.cos(w*13)-.09*w)
shore = np.minimum(shelf, west) + .012*fractal(35, 6)
height = np.maximum(.002, .049+fractal(8, 8)*.020+fold*(.25-.38*rough))
height *= smooth(-.02, .535, shore)**.65
height += np.minimum(shore, .0)*.32
# Low, slightly terraced overlooks. Leave the surrounding valleys intact.
clear = np.zeros_like(x)
for a, b in sites:
    pad = height[round((b+1)*1024), round((a+1)*1024)]
    r = np.hypot(x-a, z-b)
    footprint = smooth(.095, .027, r)
    height += (pad-height)*footprint
    clear = np.maximum(clear, smooth(1.16, .69, np.hypot((x-a)/.084, (z-b-.073)/.148)))

# A few ribbons of road through valleys, with smaller access spurs.
roads = Image.new("L", (N, N))
pen = ImageDraw.Draw(roads)


def road(p, width=3):
    p = np.array([p[0], *p, p[-1]])
    curve = []
    for i in range(1, len(p)-2):
        a, b, c, d = p[i-1:i+3]
        for t in np.arange(0, 1, .055):
            u, v = (2*b + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (-a+3*b-3*c+d)*t**3)*.5
            curve.append((int((1+u)*1024), int((1+v)*1024)))
    pen.line(curve, 245, width, joint="curve")


road([(-.66,-.86),(-.64,-.59),(-.57,-.4),(-.61,-.28),(-.55,-.14),(-.55,.03),
      (-.44,.12),(-.46,.29),(-.31,.36),(-.14,.32),(-.03,.43),(.17,.46),
      (.38,.42),(.51,.29),(.68,.27),(.71,.22),(.84,.21),(.96,-.17)], 5)
road([(-.77,-.12),(-.55,-.14),(-.405,-.19),(-.34,-.12),(-.22,-.13),(-.09,-.19),
      (.01,-.245),(.21,-.20),(.29,-.11),(.46,-.09),(.49,.046),(.43,.14),(.51,.29)], 4)
road([(-.14,.32),(-.119,.22),(-.166,.105),(-.07,.02),(.005,-.095),(.01,-.245),
      (-.06,-.34),(-.025,-.51),(.055,-.54),(.039,-.64),(.16,-.74),(.09,-1)], 4)
road([(-.64,-.59),(-.523,-.542),(-.475,-.445),(-.379,-.415),(-.337,-.304),
      (-.28,-.255),(-.22,-.13),(-.252,-.02),(-.395,-.012),(-.505,.052),(-.55,.03)])
road([(.21,-.20),(.217,-.27),(.37,-.31),(.409,-.441),(.48,-.49),(.535,-.66),(.812,-.77)])
road([(.005,-.095),(.115,-.08),(.183,.021),(.371,.02),(.492,.046),(.62,.009),(.699,-.119),(.77,-.106),(.96,-.17)])
road([(-.07,.02),(-.048,.091),(.07,.195),(.05,.285),(.17,.46),(.13,.54),(.154,.68)])
road([(-.6,.29),(-.46,.29),(-.41,.42),(-.218,.438),(-.03,.43)])
road([(.29,-.11),(.371,.02),(.354,.158),(.43,.14)])
road([(-.46,.29),(-.32,.18),(-.28,.11),(-.166,.105)], 2)
road([(-.55,-.14),(-.646,-.083),(-.642,.068),(-.574,.15),(-.44,.12)], 2)
for a, b, angle in [(-.52,.22,.31), (-.06,.396,-.19), (.47,.194,.51), (-.602,-.209,-.16)]:
    for k in range(-3, 4):
        for dx, dz in [(0, 1), (1, 0)]:
            road([(a+t*(dx+angle*dz)+k*.021*(dz-angle*dx),
                   b+t*(dz-angle*dx)+k*.021*(dx+angle*dz)) for t in [-.066, .066]], 2)
asphalt = np.asarray(roads.filter(ImageFilter.GaussianBlur(.67)))/np.float32(255)
verge = np.asarray(roads.filter(ImageFilter.GaussianBlur(4.7)))/np.float32(120)
flat = np.asarray(Image.fromarray(height).resize((134, 134)).resize((N, N), Image.Resampling.BICUBIC))
height += (flat-height)*sat(verge*.9)*smooth(.0, .013, height)
print("Elevation", height.min(), height.max(), flush=True)
del u, w, rough, fold, flat, shelf, west

# Soft hillshade, cast shadows and multi-scale occlusion in the albedo.
gy, gx = np.gradient(height, 2/(N-1))
slope = np.hypot(gx, gy)
sun = (.74*gx + .26*gy + .66)/np.sqrt(1+slope*slope)
horizon = np.zeros_like(height)
occlusion = np.zeros_like(height)
for d in (3, 6, 12, 24, 48, 85, 132, 196, 288):
    up = np.roll(height, (round(.35*d), d), axis=(0, 1))
    horizon = np.maximum(horizon, (up-height)*1024/d)
    if d < 100:
        for a,b in [(d,0),(-d,0),(0,d),(0,-d)]:
            occlusion += sat((np.roll(height,(a,b),axis=(0,1))-height)*1024/d)*.027
shadow = smooth(.76, 1.07, horizon)
light = (.66+.69*sat(sun))*(1-shadow*.31)*(1-occlusion*.53)
talus = fractal(72, 5, .62)
lichen = fractal(19, 7, .62)
grain = rng.normal(0, 1, height.shape).astype(np.float32)
rock = smooth(.59, 1.56, slope+height*1.59+.24*talus+.05*grain)
wood = (smooth(-.52, .67, fractal(12, 8, .64)+.70)*smooth(.002, .022, height)
        *smooth(.262, .106, height)*(1-rock)*(1-.93*clear)*(1-sat(verge*3)))
grass = blend([72,98,57], [159,145,91], sat(.49+.28*lichen+.12*talus))
leaf = blend([21,53,40], [82,109,62], sat(.59+.23*talus+.21*lichen+.17*grain))
stone = blend([77,80,68], [201,190,166], sat(.57+.22*talus+.22*noise(289,583)+.12*grain))
color = blend(blend(grass, leaf, wood), stone, rock)
color = blend(color, [214,198,161], smooth(.009,.0008,height))
color *= (light*(1+.078*grain+.043*talus))[..., None]
color = blend(color, [185,174,144], sat(verge*.81))
color = blend(color, [222,216,196], asphalt*.92)
for a,b in sites:
    # The ground under each lighthouse falls in its shadow.
    s = sat(((x-a)*.88+(z-b)*.37)/.052)
    d = np.hypot(x-a-.047*s, z-b-.02*s)
    color *= (1-.49*smooth(.012,.004,d))[...,None]
# Turquoise shallows, reef break, offshore blue. The overlay stays fixed to
# this texture in both cameras, so a pan never makes the water slide.
sea = blend([18,51,69], [46,141,140], sat(1+height*19+.063*talus+.025*grain)**2)
breakers = smooth(-.010, -.0001, height+.0022*noise(377)+.0012*grain)
sea = blend(sea, [202,237,225], breakers*.83)
sea += (noise(120,790)*3+grain*2.6)[..., None]
color = blend(sea, color, smooth(-.0001,.0007,height))
# Discard the portion the table cuts away.
color[x*x+z*z>1.04] = [44,65,62]
Image.fromarray(np.clip(color,0,255).astype(np.uint8)).resize((2048,2048)).save(OUT/"reach.webp", quality=87,method=5)
quant = (np.maximum(0,height[::4,::4])*65535).round().astype(np.uint16)
maps = np.stack([quant//256, quant%256, np.round(255*wood[::4,::4])],axis=2)
maps[(x*x+z*z)[::4,::4]>1.04] = 0
Image.fromarray(maps.astype(np.uint8)).save(OUT/"relief.png", optimize=True)
print("Baked reach.webp and relief.png")

# Small alpha-tested tree imposter atlas for the ground camera. Generate
# branching skeletons, clumps and flecks of reflected sunlight once offline.
from math import sin, cos, pi
import random

r = random.Random(91)
atlas = Image.new("RGBA", (1536, 512))
painter = ImageDraw.Draw(atlas)
for kind in range(3):
    cx = kind*512+256
    crowns = []

    def branch(a, b, direction, size, level):
        c, d = a+size*sin(direction), b-size*cos(direction)
        painter.line((a,b,c,d), fill=(75,61,43), width=max(1, int((level+1)**1.55)))
        if level <= 2:
            crowns.append((c,d,r.uniform(15,34),r.random()))
        if level:
            for off in (-.58, .06, .65):
                branch(c,d,direction*.8+off+r.uniform(-.32,.32),size*r.uniform(.61,.81),level-1)

    if kind == 0:
        painter.line((cx,512,cx,53), fill=(77,63,43), width=14)
        for tier in range(24):
            y = 428-tier*16
            for _ in range(9):
                dx = r.uniform(-1,1)*(.35*y+6)
                dy = r.uniform(-20,18)+abs(dx)*.154
                painter.line((cx,y,cx+dx,y+dy),fill=(54,53,36),width=4)
                crowns.append((cx+dx,y+dy,12+.071*y,r.random()))
    elif kind == 1:
        branch(cx,512,.02,133,4)
    else:
        for _ in range(8):
            branch(cx,512,r.uniform(-.83,.83),90,3)

    for a,b,size,depth in sorted(crowns,key=lambda t:t[-1]):
        base = [(46,72,48),(76,92,46),(104,103,52)][kind]
        light = (.63+r.random()*.49+(cx-a)/610+(400-b)/1120)*(.86+.2*depth)
        for j in range(153):
            dx = r.uniform(-1,1)
            dy = r.uniform(-1,1)
            if dx*dx+dy*dy>1: continue
            x1 = a+dx*size
            y1 = b+dy*size*.86
            if abs(x1-cx)>245 or y1<5: continue
            shade = light*r.uniform(.64,1.19)*(.98-.34*dy-.25*dx)
            col = tuple(max(8,min(240,int(v*shade))) for v in base)
            radius = r.uniform(1,5.6)
            painter.ellipse((x1-radius,y1-radius*.83,x1+radius,y1+radius*.83),fill=col)
atlas.save(OUT/"canopy.webp",quality=86,method=5)

# Ground-level fine grain and individual blades. Wrap the detail tile at
# both seams, with an irregular mix of grit, litter and grass filaments.
G = 768
patch = Image.new("L", (G,G), 130)
p = ImageDraw.Draw(patch)
for i in range(71000):
    a, b = r.randrange(G), r.randrange(G)
    t = r.random()*2*pi
    length = r.uniform(1,11)
    dx, dy = length*cos(t), length*sin(t)
    mood = r.randrange(60,185)
    p.line((a,b,a+dx,b+dy),fill=mood-26,width=2)
    p.line((a+1,b-1,a+dx+1,b+dy-1),fill=mood+43,width=1)
fine = rng.normal(0, 14, (G,G)).astype(np.float32)
for size in (7,22,55,123):
    layer = rng.normal(0,10,(size,size)).astype(np.float32)
    field = Image.fromarray(np.pad(layer,2,mode="wrap")).resize((G+4*G//size,G+4*G//size),Image.Resampling.BICUBIC)
    start = 2*G//size
    fine += np.asarray(field)[start:start+G,start:start+G]
grain = np.clip(fine+np.asarray(patch)-9,10,242)
Image.fromarray(grain.astype(np.uint8)).save(OUT/"floor.webp",quality=77)

tufts = Image.new("RGBA",(1024,256))
p = ImageDraw.Draw(tufts)
for k in range(4):
    for j in range(146):
        half = r.uniform(.23,1.)
        a,b = k*256+128+r.uniform(-42,42),255
        theta = r.uniform(-.61,.61) + (a%256-128)*.006
        col = [(99,95,52),(155,145,89),(118,133,64),(121,108,74)][k]
        light = r.uniform(.66,1.52)
        spread = r.uniform(1.5,4.7)
        for m in range(9):
            f = m/9
            c = a+half*(2+theta*(4.8+18*f))
            d = b-half*(1-f*.48)*34
            if abs(c-128-k*256)>125:break
            rgb = tuple(int(v*light*(.46+.75*f)) for v in col)
            p.line((a,b,c,d),fill=rgb,width=max(1,int(spread*(1-f))))
            a,b=c,d
tufts.resize((512,128),Image.Resampling.LANCZOS).save(OUT/"tufts.webp",quality=85)
