"""Refine the western bay of Schwarzsee before packing the 2 m mask."""
import json
from pathlib import Path


def refine_shore(water):
    # Only remove the spur where both map sources disagree with the
    # inferred water level. Rasterize the federal ring at cell centres.
    ref = json.loads(Path(__file__).with_name('schwarzsee-shore.json').read_text())
    assert ref['id'] == 'CH0092780000'
    ring = [(e - 2586000, 1171000 - n) for e, n in ref['ring']]
    assert ring[0] == ring[-1]
    for z in range(3199, 3226, 2):
        crossings = [a + (z-b)*(c-a)/(d-b)
                     for (a, b), (c, d) in zip(ring, ring[1:])
                     if (b > z) != (d > z)]
        for x in range(1655, 1674, 2):
            if sum(edge > x for edge in crossings) % 2 == 0:
                water[(z//2)*3000+x//2] = 0
    return water
