"""Original, generated road scene. No source recording, image or network access."""
import sys
from pathlib import Path
from fractions import Fraction
import av
from PIL import Image, ImageDraw


def scene(x, width=640, height=360):
    img = Image.new('RGB', (640, 360), '#cce3eb')
    d = ImageDraw.Draw(img)
    for z in range(0, 640, 28):
        d.rectangle((z, 110 + z % 31, z+27, 210), '#8e9ea7')
        d.rectangle((z+3, 141, z+12, 153), '#6c777e')
    d.rectangle((0, 171, 640, 205), '#677c52')
    d.rectangle((0, 201, 640, 218), '#bdbab3')
    d.rectangle((0, 219, 640, 360), '#4d4e52')
    for z in range(0, 640, 100):
        d.rectangle((z, 299, z+56, 304), '#e4e3dc')
    d.line((0, 328, 640, 328), fill='#dfc090', width=4)
    d.ellipse((x+1, 250, x+221, 270), fill='#353537')
    d.polygon([(x,241),(x+5,213),(x+19,207),(x+47,199),(x+72,167),(x+93,163),
               (x+134,165),(x+152,173),(x+179,199),(x+212,210),(x+218,221),
               (x+218,246),(x+207,250),(x+7,250)], '#ba1f28', '#6c1515')
    d.polygon([(x+55,198),(x+76,172),(x+102,170),(x+102,198)],'#243744','#11141d')
    d.polygon([(x+108,198),(x+108,170),(x+134,172),(x+146,178),(x+168,199)],'#304550','#121b24')
    d.line((x+8,213,x+211,215), '#eb6463', 2)
    d.line((x+103,201,x+103,246), '#80242e', 1)
    d.line((x+61,208,x+75,208), '#b0b5b9', 3)
    d.line((x+116,208,x+128,208), '#b0b5b9', 3)
    d.rectangle((x+194,219,x+216,226),'#e8e3c6')
    d.rectangle((x+4,216,x+18,225),'#f59252')
    d.rectangle((x+5,240,x+212,247),'#72121a')
    for p in (x+42, x+175):
        for r, color in ((23,'#55151d'),(20,'#14171b'),(13,'#929697'),(10,'#40444b'),(4,'#b6bac1')):
            d.ellipse((p-r,246-r,p+r,246+r),color)
        for a,b in ((9,9),(-9,9),(0,12),(12,0)):
            d.line((p-a,246-b,p+a,246+b),'#b3b3b2',2)
    return img.resize((width,height))


def fixture(name, moving=True, portrait=False, irregular=False):
    name.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(name),'w') as out:
        track = out.add_stream('libx264', rate=10)
        track.codec_context.width,track.codec_context.height = ((360,640) if portrait else (640,360))
        track.codec_context.pix_fmt = 'yuv420p'
        track.time_base = track.codec_context.time_base = Fraction(1,10000)
        track.codec_context.options = {'preset':'veryfast','crf':'17','bf':'0','g':'10'}
        for i in range(60):
            f = av.VideoFrame.from_image(scene(18 + (i*6 if moving else 0), track.codec_context.width, track.codec_context.height))
            f.time_base = Fraction(1,10000)
            f.pts = 1000*i + (230 if irregular and i%2 else 0) + (2 if irregular and i==31 else 0)
            for pkt in track.encode(f):
                out.mux(pkt)
        for pkt in track.encode():
            out.mux(pkt)


def generate(root):
    if root.exists() and list(root.iterdir()):
        raise ValueError('Use a new folder for generated fixtures.')
    fixture(root/'01 行驶.mp4', irregular=True)
    fixture(root/'子目录'/'02 停车.mp4', moving=False)
    (root/'子目录'/'03 空文件.mp4').touch()
    (root/'说明.txt').write_text('Generated test input',encoding='utf-8')


if __name__ == '__main__':
    generate(Path(sys.argv[1]))
