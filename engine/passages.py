"""Consolidate short fragments of the same movement before creating result cards."""
from __future__ import annotations
import math
from collections import deque
from tracker import Tracker, MOTORS, area, iou, candidates


def at(route, t):
    for i, (s, *box) in enumerate(route):
        if s >= t:
            if i == 0 or s == t:
                return box
            previous, *a = route[i-1]
            fraction = (t-previous) / (s-previous)
            return [u+(v-u)*fraction for u, v in zip(a, box)]
    return route[-1][1:]


def distance(a, b):
    dx, dy = (a[0]+a[2]-b[0]-b[2]), (a[1]+a[3]-b[1]-b[3])
    return math.hypot(dx/max(.06,a[2]-a[0]+b[2]-b[0]), dy/max(.09,a[3]-a[1]+b[3]-b[1]))


def direction(route):
    _,l,u,r,b = route[0]
    _,x,y,X,Y = route[-1]
    return ((x+X-l-r)*.5, (y+Y-u-b)*.5)


def aligns(a, b):
    if a["shot"] == b["shot"] and iou(a["box"], b["box"]) > .66:
        return True
    if a["start"] > b["start"]:
        a, b = b, a
    gap = b["start"] - a["end"]
    if gap > 1.55:
        return False
    ar, br = a["route"], b["route"]
    ax, ay = direction(ar)
    bx, by = direction(br)
    similarity = (ax*bx+ay*by) / max(.000001, math.hypot(ax,ay)*math.hypot(bx,by))
    same = bool(set(a["labels"]) & set(b["labels"]))
    same_family = bool(MOTORS.intersection(a["labels"])) == bool(MOTORS.intersection(b["labels"]))
    if gap >= -.02:
        a_last, b_first = ar[-1][1:], br[0][1:]
        close = distance(a_last, b_first)
        if not same_family and gap > .42:
            return False
        if min(len(ar), len(br)) < 5 and gap <= .45 and close < 1.33 and similarity > .42:
            return True
        if similarity < -.1 and (close > .45 or gap > .75):
            return False
        return same_family and close < (.83 if same else .59) and (gap < .96 or same)
    times = [q[0] for q in min((ar, br),key=len) if b["start"]-.01 <= q[0] <= min(a["end"], b["end"])+.01]
    if not times:
        return False
    comparisons = [(at(ar, t), at(br, t)) for t in times]
    overlaps = [iou(x,y) for x,y in comparisons]
    distances = [distance(x,y) for x,y in comparisons]
    strong = sum(v >= .36 for v in overlaps)
    near = sum(d < .73 for d in distances)
    n = len(times)
    short = min(len(ar),len(br)) <= 4
    if short and not same_family and max(a["peak"],b["peak"]) < .9 and similarity > .25 and near/n >= .5:
        return True
    if not same_family:
        return False
    if (strong/n >= .53 and min(distances) < .3) or (near/n >= .65 and min(distances) < .24 and similarity > .15):
        return True
    if short and min(a["peak"], b["peak"]) < .58 and max(a["peak"], b["peak"]) > .65:
        if min(distances) < .66 and sum(d < .99 for d in distances) >= n*.5:
            return True
    if (similarity > .2 and strong/n >= .55) or (similarity > .4 and near/n >= .78 and (short or max(overlaps) >= .29)):
        return True
    if short and near/n >= .45 and min(distances) < .48 and (min(a["peak"],b["peak"]) < .6 or n < 2):
        return True
    return short and similarity > .47 and near >= 1 and min(distances)<.55 and n <= 3


def join(a, b):
    def quality(e):
        return e["peak"] * area(e["box"])**.14 * min(len(e["route"]),10)**.14 * (1.15 if len(e["labels"])>1 else 1)
    pick, other = sorted((a,b),key=quality,reverse=True)
    combined = pick.copy()
    points = {q[0]:q for e in (other,pick) for q in e["route"]}
    path = [points[k] for k in sorted(points)]
    combined.update(start=min(a["start"],b["start"]), end=max(a["end"],b["end"]),
                    route=path[::max(1,math.ceil(len(path)/400))],
                    weak=(a["weak"] and b["weak"]), peak=max(a["peak"],b["peak"]))
    if set(pick["labels"]) & MOTORS and set(other["labels"]) & MOTORS:
        support = set(pick.get("possible", [])) | set(other.get("possible", []))
        if other["peak"] >= max(.52, combined["peak"]*.63):
            support.update(other["labels"])
        combined["possible"] = sorted(support - set(pick["labels"]))
    if len(other["labels"])>1 and len(pick["labels"])==1 and other["peak"]>=.4:
        combined.update(labels=other["labels"],box=other["box"],shot=other["shot"])
    elif bool(MOTORS.intersection(a["labels"])) != bool(MOTORS.intersection(b["labels"])) and len(combined["labels"]) == 1:
        # Glare often looks like a car, then briefly reveals the rider. Preserve
        # both search paths while explicitly flagging the uncertain classification.
        if 1 in a["labels"]+b["labels"] and min(a["peak"], b["peak"])>.5:
            combined.update(labels=[1,9], weak=True)
            person = a if 1 in a["labels"] else b
            combined.update(box=person["box"],shot=person["shot"])
    if not MOTORS.intersection(combined["labels"]):
        combined["possible"] = []
    return combined


class Passages:
    def __init__(self):
        self.tracker = Tracker()
        self.waiting = []
        self.riders = deque()

    def advance(self, t, detections):
        while self.riders and t-self.riders[0].t > 15:
            self.riders.popleft()
        points = candidates(t, detections)
        for p in points:
            if len(p.scores)>1 and p.confidence >= .28 and (p.change < 0 or p.change > .065):
                self.riders.append(p)
        return self._update(t, self.tracker.match(t,points))

    def expire(self):
        return self._update(math.inf, self.tracker.expire())

    def _update(self, t, results):
        # Use settled tracks, so interrupted processing never leaves a duplicate
        # tentative result after resuming from the observations journal.
        for e in results:
            if not e["final"]:
                continue
            if MOTORS.intersection(e["labels"]) and e["peak"]<.78 and e["end"]-e["start"] < 6:
                riders = [p for p in self.riders if e["start"]-.1<=p.t<=e["end"]+.1 and
                          distance(p.box, at(e["route"],p.t))<.8]
                if len(riders)>=2 and riders[-1].t - riders[0].t >= .13:
                    best = max(riders, key=lambda p:p.quality)
                    e.update(labels=[1,9],possible=[],weak=True,shot=best.t,box=best.box)
            self.waiting.append(e)
        output = []
        if not self.waiting or t - min(e["end"] for e in self.waiting) < 3.6:
            return output
        pending = sorted(self.waiting, key=lambda e:e["start"])
        self.waiting = []
        active = [v for track in self.tracker.tracks if track.active and (v:=track.event(False))]
        while pending:
            item = pending.pop(0)
            changed = True
            while changed:
                changed = False
                for j, other in enumerate(pending):
                    if aligns(item, other):
                        item = join(item,pending.pop(j))
                        changed = True
                        break
            if t-item["end"] < 3.6 or any(aligns(item,v) for v in active):
                self.waiting.append(item)
            else:
                output.append(item)
        return output
