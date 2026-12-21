"""Online, per-file motion grouping. No face features, OCR or identity matching."""
from __future__ import annotations
import math
from collections import defaultdict, deque
from dataclasses import dataclass, field
from statistics import median

PEOPLE = {1}
WHEELS = {2, 4}
MOTORS = {3, 6, 8}
# Category 9 denotes an ambiguous two-wheeler.

def area(b):
    return max(0., b[2] - b[0]) * max(0., b[3] - b[1])


def intersection(a, b):
    return max(0., min(a[2], b[2])-max(a[0], b[0])) * max(0., min(a[3], b[3])-max(a[1], b[1]))


def iou(a, b):
    both = intersection(a, b)
    return both / max(.0000001, area(a) + area(b) - both)


def union(a, b):
    return min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])


@dataclass(slots=True)
class Point:
    t: float
    box: tuple
    scores: dict
    change: float

    @property
    def x(self):
        return (self.box[0] + self.box[2]) * .5

    @property
    def y(self):
        return (self.box[1] + self.box[3]) * .5

    @property
    def w(self):
        return self.box[2] - self.box[0]

    @property
    def h(self):
        return self.box[3] - self.box[1]

    @property
    def confidence(self):
        return max(self.scores.values())

    @property
    def family(self):
        if 3 in self.scores or 6 in self.scores or 8 in self.scores:
            return 3
        return 2 if 2 in self.scores or 4 in self.scores else 1

    @property
    def quality(self):
        edge = min(self.box[0], self.box[1], 1 - self.box[2], 1 - self.box[3]) < .009
        return (self.confidence + .07 * (len(self.scores)-1)) * (self.w * self.h) ** .19 * (.79 if edge else 1.)


def redundant(p, a):
    # Most boxes in crowded scenes are disjoint. Only compute areas once.
    l,u,r,b = p.box
    x,y,X,Y = a.box
    if x >= r or X <= l or y >= b or Y <= u:
        return False
    overlap=(min(r,X)-max(x,l))*(min(b,Y)-max(y,u))
    psize=(r-l)*(b-u)
    asize=(X-x)*(Y-y)
    return (overlap > .40 * (psize + asize - overlap) or
            (overlap > .80 * min(psize,asize) and abs(p.x-a.x) < .35*max(a.w,p.w)))


def candidates(t, detections):
    groups = {1: [], 2: [], 3: []}
    for label, score, l, u, r, b, *motion in detections:
        if score < .145 or r <= l or b <= u:
            continue
        p = Point(t, (l, u, r, b), {label: score}, motion[0] if motion else -1)
        items = groups[p.family]
        if any(redundant(p,a) for a in items):
            continue
        items.append(p)
    # Match a rider to at most one overlapping two-wheeler. Keep pedestrians
    # alongside a parked bike separate if only one of the two is changing.
    pairs = []
    for p in groups[1]:
        for bike in groups[2]:
            d = bike.y - p.y
            overlap = intersection(p.box, bike.box) / min(area(p.box), area(bike.box))
            if (overlap < .09 or abs(p.x-bike.x) > .52 * max(bike.w, p.w)
                    or d < -.12 * p.h or d > .85 * p.h or not .22 <= bike.h / p.h <= 2.3):
                continue
            if min(p.change, bike.change) >= 0 and min(p.change, bike.change) < .045 < max(p.change, bike.change) / 4:
                continue
            pairs.append((overlap + p.confidence * .4 + bike.confidence * .4, p, bike))
    output, taken = [], set()
    for _, p, b in sorted(pairs, key=lambda a: -a[0]):
        if id(p) in taken or id(b) in taken:
            continue
        taken.update((id(p), id(b)))
        output.append(Point(t, union(p.box, b.box), p.scores | b.scores, max(p.change, b.change)))
    for group in groups.values():
        output.extend(p for p in group if id(p) not in taken)
    return [p for p in output if p.confidence >= .18]


def motion(a, b):
    dx, dy = abs(a.x - b.x), abs(a.y - b.y)
    w, h = (a.w + b.w) * .5, (a.h + b.h) * .5
    # Normalise to object size, with a floor for subpixel jitter at the horizon.
    return math.hypot(dx / max(w, .029), dy / max(h, .045))


@dataclass
class Track:
    number: int
    recent: deque = field(default_factory=deque)
    active: bool = False
    start: float = 0.
    end: float = 0.
    best: Point | None = None
    previous: Point | None = None
    votes: dict = field(default_factory=lambda: defaultdict(float))
    peak: dict = field(default_factory=lambda: defaultdict(float))
    count: int = 0
    moves: int = 0
    segment: int = 0
    route: list = field(default_factory=list)
    sent: float = -1.
    vx: float = 0.
    vy: float = 0.
    extent: float = 0.
    first: Point | None = None
    peak_change: float = 0.
    crowded_samples: int = 0

    def cost(self, p, crowded=False):
        a = self.recent[-1]
        dt = p.t - a.t
        # In dense foot traffic an old observation can easily get attached to
        # a different pedestrian. Prefer a new short passage to a false join.
        nearby = crowded and p.family == 1
        if dt > (.75 if nearby else 1.8 if a.family == 1 else 1.1):
            return None
        if (p.family == 3) != (a.family == 3):
            return None
        dx, dy = p.x-a.x, p.y-a.y
        if nearby and (abs(dx)>max(.03,(p.w+a.w)*.5)*1.2 or
                       abs(dy)>max(.025,(p.h+a.h)*.5*.53*(1+max(0,dt-.2)))):
            return None
        ratio = max(p.w / a.w, a.w / p.w, p.h / a.h, a.h / p.h)
        if ratio > (2.1 if nearby else 3.2):
            return None
        # The latest velocity helps retain two independent paths at a crossing.
        scale = min(.54, dt)
        w = max(.038, (a.w + p.w) * .5)
        h = max(.062, (a.h + p.h) * .5)
        d = math.hypot(dx / w, dy / h)
        pred = math.hypot((dx-self.vx*scale) / w, (dy-self.vy*scale) / h)
        dis = min(pred * .78 + d * .22, d + .16)
        if dis > (1.08 if p.family == a.family == 1 else 1.26) + min(.6, dt * 1.2):
            return None
        cost = dis + .28*math.log(ratio) + .27*dt + (.19 if p.family != a.family else 0.) - .28*iou(p.box, a.box)
        return None if nearby and cost >= 1.12 else cost

    def collect(self, p):
        if self.previous and self.previous.t >= p.t:
            return
        self.previous = p
        self.count += 1
        for label, strength in p.scores.items():
            self.votes[label] += strength ** 1.5
            self.peak[label] = max(self.peak[label], strength)
        if self.best is None or p.quality > self.best.quality:
            self.best = p
        if self.first is None:
            self.first = p
        self.extent = max(self.extent, motion(self.first, p))
        self.peak_change = max(self.peak_change, p.change)
        entry = [round(p.t, 5), *[round(x, 5) for x in p.box]]
        if not self.route or p.t - self.route[-1][0] >= .18:
            self.route.append(entry)
            if len(self.route) > 400:
                self.route = self.route[::2]

    def push(self, p, crowded=False):
        if self.recent:
            a = self.recent[-1]
            dt = max(.04, p.t-a.t)
            self.vx = .48 * self.vx + .52 * (p.x-a.x)/dt
            self.vy = .48 * self.vy + .52 * (p.y-a.y)/dt
        while self.recent and p.t - self.recent[0].t > 1.85:
            self.recent.popleft()
        self.recent.append(p)
        if crowded and p.family == 1:
            self.crowded_samples += 1
        if len(self.recent) < 2:
            return
        # Compare with a stable earlier position. Moving boxes need visible
        # changes too. A detector resizing around a parked car is insufficient.
        past = [q for q in self.recent if q is not p and p.t-q.t <= 1.65]
        if not past:
            return
        anchor = max(past, key=lambda q: motion(q, p))
        offset = motion(anchor, p)
        visible = max([q.change for q in self.recent if p.t-q.t <= .45] or [0])
        useful = visible < 0 or visible >= (.017 if p.family == 1 else .028)
        moved = useful and offset >= (.16 if p.family == 1 else .145)
        if moved:
            if not self.active:
                self.active = True
                self.start = anchor.t
            self.moves += 1
            self.end = p.t
            for q in self.recent:
                if q.t >= self.start:
                    self.collect(q)

    def event(self, final=True):
        if not self.active or self.best is None or self.end <= self.start:
            return None
        highest = max(self.peak.values())
        is_motor = bool(self.peak.keys() & MOTORS)
        if highest < .295 or self.extent < (.27 if is_motor else .285):
            return None
        if self.count < 3 and (highest < .39 or self.peak_change < .08 and self.peak_change >= 0):
            return None
        if self.moves < 2 and self.extent < .39:
            return None
        possible = []
        if is_motor:
            labels = [max(self.votes, key=self.votes.get)]
            # A small car may only resolve as a truck for a few larger,
            # clearer frames. Surface credible alternatives without treating
            # them as confirmed classes or duplicating the passage.
            possible = [k for k in sorted(MOTORS) if k not in labels and
                        self.peak.get(k, 0) >= max(.52, highest * .63)]
        else:
            labels = []
            if self.peak.get(1, 0) >= .225:
                labels.append(1)
            bicycle, moto = self.votes.get(2, 0), self.votes.get(4, 0)
            if (bicycle or moto) and (not labels or (max(self.peak.get(2, 0), self.peak.get(4, 0)) >= .22
                                        and max(bicycle, moto) > self.votes.get(1,0)*.085)):
                certain = max(bicycle, moto) > min(bicycle, moto)*1.8 and max(self.peak.get(2, 0), self.peak.get(4, 0)) >= .42
                labels.append((2 if bicycle > moto else 4) if certain else 9)
        if not labels or len(self.route) < 2:
            return None
        # Reject flickering and resizing around fixed locations. Compare the
        # sustained part of a path, without insisting it be a straight line.
        route = self.route
        centers = [((a+c)*.5, (b+d)*.5) for _, a,b,c,d in route]
        n = len(centers)
        w = median(r[3]-r[1] for r in route)
        h = median(r[4]-r[2] for r in route)
        k = min(6, max(1, n//5))
        def middle(points):
            return tuple(median(z) for z in zip(*points))
        pieces = [middle(centers[i:i+k]) for i in range(0, n, k)]
        dx = max(x for x,y in pieces)-min(x for x,y in pieces)
        dy = max(y for x,y in pieces)-min(y for x,y in pieces)
        span = math.hypot(dx,dy)
        norm = math.hypot(dx/max(w,.036),dy/max(h,.052))
        net = math.dist(pieces[0], pieces[-1])
        path = sum(math.dist(a,b) for a,b in zip(centers, centers[1:]))
        if min(span/.026, norm/.44) < 1 and (span < .017 or norm < .35 or highest < .68):
            return None
        uncertain = False
        if (span < .16 or highest < .78) and (net < span*.38 or net < path*.34) and (highest < .78 or n < 20):
            # In a crowd, legs repeatedly appear and disappear behind neighbours.
            # Raw centres zigzag vertically even during a steady crossing. Require
            # a large displacement and consistent progress across median windows
            # before retaining such a path, and keep it explicitly uncertain.
            if (labels != [1] or self.crowded_samples < 10 or n < 10 or highest < .40
                    or span < .10 or norm < 1.3 or net < .70 * span):
                return None
            smooth = sum(math.dist(a,b) for a,b in zip(pieces, pieces[1:]))
            if net < .52 * smooth:
                return None
            uncertain = True
        if span < .10 and highest < .39 and n < 6:
            return None
        if is_motor and highest < .47 and span < .105:
            return None
        # If a box stays attached to one edge, its centre may shift only
        # because the detector is intermittently clipping it there.
        if span < .10 and any(max(abs(r[index]-v) for r in route) < .009 and
                              (dx if index in (2,4) else dy) < .022
                              for index,v in ((1,0),(2,0),(3,1),(4,1))):
            return None
        return dict(key=f"{self.number}-{self.segment}", start=self.start, end=self.end, shot=self.best.t,
                    box=self.best.box, labels=labels, peak=round(highest, 3), route=self.route.copy(),
                    possible=possible, weak=uncertain or highest < .46 or self.count <= 2, final=final)

    def reset(self):
        self.active = False
        self.segment += 1
        self.count = self.moves = 0
        self.previous = self.best = self.first = None
        self.votes.clear()
        self.peak.clear()
        self.extent = self.peak_change = 0.
        self.crowded_samples = 0
        self.route.clear()
        self.sent = -1.


class Tracker:
    def __init__(self):
        self.tracks = []
        self.next_id = 0

    def advance(self, t, detections):
        return self.match(t, candidates(t, detections))

    def match(self, t, points):
        events = self.expire(t)
        pairs = []
        crowded = sum(p.family == 1 for p in points) >= 8
        for k, a in enumerate(self.tracks):
            for j, p in enumerate(points):
                cost = a.cost(p,crowded)
                if cost is not None:
                    pairs.append((cost, k, j))
        matched, assigned = set(), set()
        for _, k, j in sorted(pairs):
            if k in matched or j in assigned:
                continue
            matched.add(k)
            assigned.add(j)
            self.tracks[k].push(points[j],crowded)
        for j, p in enumerate(points):
            if j in assigned:
                continue
            self.next_id += 1
            a = Track(self.next_id)
            a.push(p,crowded)
            self.tracks.append(a)
        for a in self.tracks:
            if a.active and t - a.start >= 3 and (a.sent < 0 or t - a.sent > 3):
                event = a.event(False)
                if event:
                    a.sent = t
                    events.append(event)
        return events

    def expire(self, t=math.inf):
        events, live = [], []
        for a in self.tracks:
            latest = a.recent[-1]
            expired = t-latest.t > (1.8 if latest.family == 1 else 1.1)
            if a.active and (expired or t-a.end > 2.7):
                if event := a.event():
                    events.append(event)
                a.reset()
            if not expired:
                live.append(a)
        self.tracks = live
        return events
