"""Local DEM readers. Keep GIS dependencies out of the offline fixture."""
import math


def ascii_grid(path, np):
    # An ESRI ASCII grid has no embedded CRS. The recipe declares LV95.
    with path.open(encoding='ascii') as stream:
        header = {}
        for _ in range(6):
            key, value = stream.readline().split()
            header[key.lower()] = float(value)
        rows, cols = header['nrows'], header['ncols']
        if not (rows.is_integer() and cols.is_integer() and
                0 < rows <= 3000 and 0 < cols <= 3000 and header['cellsize'] == 2):
            raise ValueError(f'{path} must have a 2 m grid of at most 3000 × 3000')
        data = np.loadtxt(stream, ndmin=2, comments=None)
    if data.shape != (rows, cols) or (data == header['nodata_value']).any():
        raise ValueError(f'{path} has missing samples or an incorrect grid shape')
    return header['xllcorner'], header['yllcorner'] + 2*rows, data


def geotiff(path):
    try:
        import rasterio
    except ImportError:
        raise ValueError('GeoTIFF input requires rasterio') from None
    with rasterio.open(path, driver='GTiff') as src:
        t = src.transform
        if (src.count != 1 or not src.crs or src.crs.to_epsg() != 2056
                or (t.a, t.b, t.d, t.e) != (2, 0, 0, -2)
                or src.width > 3000 or src.height > 3000
                or src.scales[0] != 1 or src.offsets[0] != 0):
            raise ValueError(f'{path} must be a single-band north-up 2 m LV95 tile in metres')
        values = src.read(1, masked=True, out_dtype='float64')
        return t.c, t.f, values.filled(float('nan'))


def mosaic(paths, origin, height_offset=0):
    try:
        import numpy as np
    except ImportError:
        raise ValueError('local DEM conversion requires NumPy') from None
    west, north = origin
    if isinstance(height_offset, bool) or height_offset not in (0, 2000):
        raise ValueError('heightOffset must be 0 or 2000 metres')
    maximum = 4800 if height_offset else 3276.7
    # Relative samples can be negative down to -20000 dm.
    missing = -32768
    grid = np.full((3000, 3000), missing, dtype='<i2')
    for path in paths:
        if not path.is_file():
            raise ValueError(f'missing local tile {path}')
        if path.suffix.lower() == '.asc':
            x, y, values = ascii_grid(path, np)
        elif path.suffix.lower() in ('.tif', '.tiff'):
            x, y, values = geotiff(path)
        else:
            raise ValueError(f'expected .asc, .tif or .tiff for {path}')
        col, row = (x-west)/2, (north-y)/2
        if not all(math.isfinite(i) and i >= 0 and i == int(i) for i in (col, row)):
            raise ValueError(f'{path} outside pack or misaligned to the 2 m grid')
        h, w = values.shape
        region = grid[int(row):int(row)+h, int(col):int(col)+w]
        if region.shape != values.shape or (region != missing).any():
            raise ValueError(f'{path} outside pack or overlapping another input')
        if not np.isfinite(values).all() or values.min() < 0 or values.max() > maximum:
            raise ValueError(f'{path} has missing or out-of-range heights (0–{maximum} m)')
        region[:] = np.rint(values*10) - height_offset*10
    if (grid == missing).any():
        raise ValueError('DEM tiles do not cover the full 6 km square')
    return grid


def delta_rows(grid):
    # Subtract in a wider type so an abrupt seam cannot wrap silently.
    for row in grid:
        encoded = row.astype('int32')
        encoded[1:] -= encoded[:-1]
        if encoded.min() < -32768 or encoded.max() > 32767:
            raise ValueError('height row start or delta exceeds signed 16-bit range')
        yield encoded.astype('<i2').tobytes()
