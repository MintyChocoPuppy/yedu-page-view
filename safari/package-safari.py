"""Generate the local book glyph and deterministic Safari archives. Standard library only."""
import binascii, json, struct, sys, zlib, zipfile
from pathlib import Path
root=Path(sys.argv[1])
ext=root/'WebExtension'
manifest=json.loads((ext/'manifest.json').read_text(encoding='utf8'))
def chunk(tag,data):
    return struct.pack('>I',len(data))+tag+data+struct.pack('>I',binascii.crc32(tag+data))
def icon(w):
    # Stylized open book with a folded violet bookmark. Opaque RGB app icons.
    buf=bytearray()
    for j in range(w):
        y=(j+.5)/w
        buf.append(0)
        for i in range(w):
            x=(i+.5)/w
            u=abs(x-.5)
            bg=(32+int(20*(1-y)),25+int(19*(1-y)),50+int(42*(1-y)))
            curve=.38*u-.72*u*u
            frame=min(u-.021,.355-u,y-.265+curve,.792-curve-y)
            color=(245,242,255) if x<.5 else (205,191,251)
            t=max(0,min(1,frame*w+.5))
            if .643<x<.752 and .182<y<.521-abs(x-.6975)*-.68-.04:
                t=1;color=(145,98,232)
            buf.extend(int(a+(b-a)*t) for a,b in zip(bg,color))
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,w,8,2,0,0,0))+
        chunk(b'IDAT',zlib.compress(buf,9))+chunk(b'IEND',b''))
for size,name in manifest['icons'].items():
    n=int(size)
    p=ext/name
    if not p.is_file() or p.stat().st_mtime<Path(__file__).stat().st_mtime:
        p.write_bytes(icon(n))
    assert struct.unpack('>II',p.read_bytes()[16:24])==(n,n)
def bundle(name,files):
    with zipfile.ZipFile(root/name,'w') as archive:
        for file in files:
            info=zipfile.ZipInfo(file.name,(2026,1,1,0,0,0))
            archive.writestr(info,file.read_bytes(),zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(root/name) as check:
        assert check.testzip() is None
        assert all(check.read(p.name)==p.read_bytes() for p in files)
bundle('Folio-iPhone-Userscripts.zip',[root/'Folio.user.js'])
bundle('Folio-Safari-WebExtension.zip',[ext/name for name in ['manifest.json','reader.js','worker.js',*manifest['icons'].values()]])
