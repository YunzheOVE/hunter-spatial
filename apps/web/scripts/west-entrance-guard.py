"""West Building's subway stair guard, modeled from the entrance photo."""

import math


def add_guard(box, prism, center, along, outward):
    """Build the raised granite surround, glass panels and their metal trim."""
    def points(side, corners):
        return [center + along * u + outward * (side * v) for u, v in corners]

    down = along.cross(outward)

    def glass_panel(start, end, side):
        span = end - start
        direction = span.normalized()
        normal = down.cross(direction) * side
        middle = (start + end) / 2
        box(middle, direction, normal, span.length, 0.035, 0.49, 1.49, "guard_glass", embed=0.0175)
        box(middle, direction, normal, span.length, 0.055, 1.48, 1.53, "guard_trim", embed=0.0275)
        panels = math.ceil(span.length / 1.5)
        for i in range(1, panels):
            box(start + span * (i / panels), direction, normal, 0.032, 0.052, 0.49, 1.49, "guard_trim", embed=0.026)

    # Both long sides share the same central run and angled returns.
    corners = [(-3.92, 1.88), (-2.78, 2.55), (2.78, 2.55), (3.92, 1.88)]
    for side in (-1, 1):
        rail = points(side, corners)
        inside = points(side, [(-3.92, 1.75), (-2.75, 2.47), (2.75, 2.47), (3.92, 1.75)])
        outside = points(side, [(-4.16, 1.93), (-2.93, 3.03), (2.93, 3.03), (4.16, 1.93)])
        plinth = inside + outside[::-1]
        prism(plinth, 0.09, 0.45, "curb")
        prism(plinth, 0.45, 0.51, "curb_cap")

        # Cover the gap between the angled guard and the straight stair opening.
        stair_edge = points(side, [(3.92, 1.74), (-3.92, 1.74)])
        prism(inside + stair_edge, 0.02, 0.09, "curb")
        for start, end in zip(rail, rail[1:]):
            glass_panel(start, end, side)
        for point in rail:
            box(point, along, outward, 0.05, 0.05, 0.49, 1.52, "guard_trim", embed=0.025)

    # Only the closed end crosses the stair width. Leave the sidewalk end open.
    end = center - along * 3.92
    box(end, outward, -along, 3.76, 0.25, 0.09, 0.45, "curb", embed=0.12)
    box(end, outward, -along, 3.76, 0.25, 0.45, 0.51, "curb_cap", embed=0.12)
    glass_panel(end - outward * 1.88, end + outward * 1.88, 1)

    # The large white name is printed across the middle glass, above the plinth.
    front_corner = points(1, corners)[-2]
    return center + outward * 2.58, front_corner - along * 0.38 + outward * 0.045
