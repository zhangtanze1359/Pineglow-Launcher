import struct, sys, io

def read7bit(f):
    result = 0; shift = 0
    while True:
        b = f.read(1)
        if not b: raise EOFError
        result |= (b[0] & 0x7F) << shift
        if not (b[0] & 0x80): return result
        shift += 7

def try_parse(data, off, n):
    f = io.BytesIO(data[off:])
    try:
        major, minor = struct.unpack('<ii', f.read(8))
        if not (1 <= major <= 6 and 0 <= minor <= 5):
            return None
        f.read(32)
        deps_off, deps_sz, rc_off, rc_sz = struct.unpack('<qqqq', f.read(32))
        if major >= 3:
            f.read(8)
        count = struct.unpack('<i', f.read(4))[0]
        if not (1 <= count <= 3000):
            return None
        entries = []
        for _ in range(count):
            eoff, size, csize = struct.unpack('<qqq', f.read(24))
            comp = f.read(1)[0]
            if comp > 4:
                return None
            ln = read7bit(f)
            if not (0 < ln < 300):
                return None
            name = f.read(ln)
            if len(name) != ln or not all(32 <= c < 127 for c in name):
                return None
            if not (0 <= eoff < n and 0 <= size <= n):
                return None
            entries.append((name.decode(), eoff, size, csize, comp))
        if f.tell() != n - off:
            return None
        return {'ver': (major, minor), 'count': count, 'entries': entries,
                'deps': (deps_off, deps_sz), 'consumed': f.tell()}
    except Exception:
        return None

def parse(path):
    data = open(path, 'rb').read()
    n = len(data)
    best = None
    for off in range(max(0, n - 500000), n - 40):
        v = struct.unpack_from('<i', data, off)[0]
        if not (1 <= v <= 6):
            continue
        r = try_parse(data, off, n)
        if r is not None:
            r['path'] = path; r['size'] = n; r['header_off'] = off
            return r
    return {'path': path, 'error': 'header not found', 'size': n}

a = parse(sys.argv[1])
b = parse(sys.argv[2])
for tag, r in (('A', a), ('B', b)):
    if 'error' in r:
        print(tag, 'ERROR', r['error']); continue
    print(f"{tag} {r['path']} filesize={r['size']} header@{r['header_off']} ver={r['ver']} count={r['count']}")
if 'entries' in a and 'entries' in b:
    da = {e[0]: e for e in a['entries']}
    db = {e[0]: e for e in b['entries']}
    print('only in A:', sorted(set(da) - set(db)))
    print('only in B:', sorted(set(db) - set(da)))
    def total(d):
        return sum((e[3] if e[3] else e[2]) for e in d.values())
    print(f'sum payload A={total(da)} B={total(db)} delta={total(da)-total(db)}')
    print('differing entries: name | A(off,size,csize,comp) | B(off,size,csize,comp)')
    for name in sorted(set(da) & set(db)):
        ea, eb = da[name], db[name]
        if ea[2:] != eb[2:]:
            print(' ', name, '|', ea[1:], '|', eb[1:])
