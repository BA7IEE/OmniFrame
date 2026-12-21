"""Tests without any local recordings, credentials, or external media."""
import sys
from pathlib import Path
import tempfile
import unittest
from tempfile import TemporaryDirectory
from fixtures import fixture

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'engine'))
from passages import Passages
from media import probe,get_frame,MediaError
from analyze import checkpoint
from render import convert


def passage(frames):
    stream=Passages()
    results=[]
    for i,boxes in enumerate(frames):
        results.extend(stream.advance(i*.2,boxes))
    return results+stream.expire()


class Motion(unittest.TestCase):
    def test_every_class(self):
        for cls in (1,2,3,4,6,8):
            with self.subTest(cls=cls):
                frames=[[[cls,.93,i*.02,.2,.14+i*.02,.48,.5]] for i in range(18)]
                hits=passage(frames)
                self.assertEqual(len(hits),1)
                self.assertEqual(hits[0]['labels'],[cls])

    def test_parked_vehicle_and_standing_person(self):
        frames=[[[3,.97,.4+i%2*.003,.5,.65,.68,.005],[1,.94,.12,.14,.13,.28,.003]] for i in range(40)]
        self.assertEqual(passage(frames),[])

    def test_walker_next_to_parked_car(self):
        frames=[[[3,.98,.17,.50,.48,.7,0],[1,.87,.03+i*.03,.35,.11+i*.03,.7,.6]] for i in range(20)]
        self.assertEqual([e['labels'] for e in passage(frames)],[[1]])

    def test_rider_has_both_search_paths(self):
        frames=[[[1,.91,x,.16,x+.12,.53,.3],[2,.8,x-.02,.36,x+.17,.61,.5]] for x in [i*.04+.1 for i in range(15)]]
        self.assertEqual([e['labels'] for e in passage(frames)],[[1,2]])

    def test_single_flash(self):
        self.assertEqual(passage([[],[[3,.91,.1,.1,.56,.4,.6]],[]]),[])

    def test_mixed_vehicle_classification_is_one_result(self):
        frames=[[[8 if i==7 else 3,.8,i*.03,.12,i*.03+.15,.36,.4]] for i in range(12)]
        hits=passage(frames)
        self.assertEqual(len(hits),1)
        self.assertEqual(hits[0]['labels'],[3])
        self.assertEqual(hits[0]['possible'],[8])

    def test_motion_after_a_pause(self):
        frames=[[[1,.9,i*.03,.2,i*.03+.1,.5,.3]] for i in range(15)]
        hits=passage(frames+[[]]*30+frames)
        self.assertEqual(len(hits),2)
        self.assertLess(hits[0]['end'],hits[1]['start'])

    def test_crowd_does_not_link_across_a_long_occlusion(self):
        # Two unrelated, close paths separated by a full second. Seven
        # stationary neighbours must neither move nor bridge that gap.
        background = [[1,.8,.05+i*.12,.1,.1+i*.12,.26,0] for i in range(7)]
        frames=[]
        for i in range(35):
            if 14 <= i < 20:
                frames.append(background)
                continue
            x = (.15+i*.02) if i<14 else (.42-(i-20)*.02)
            frames.append([[1,.86,x,.4,x+.09,.71,.45]]+background)
        hits=passage(frames)
        self.assertEqual(len(hits),2)
        self.assertTrue(all(h['end']<3 or h['start']>=4 for h in hits))

    def test_crowd_partial_occlusion_still_allows_sustained_motion(self):
        background = [[1,.8,.05+i*.12,.1,.1+i*.12,.26,0] for i in range(7)]
        def walk(step):
            frames=[]
            for i in range(30):
                x = .1 + step*i
                # A partially hidden pedestrian's visible height changes.
                frames.append([[1,.55,x,.4,x+.09,.62+.10*(i%2),.3]]+background)
            return passage(frames)
        hits=walk(.015)
        self.assertEqual(len(hits),1)
        self.assertEqual(hits[0]['labels'],[1])
        self.assertTrue(hits[0]['weak'])
        self.assertEqual(walk(0),[])


class Files(unittest.TestCase):
    def test_user_rotation_changes_frame_and_export_only(self):
        with TemporaryDirectory() as tmp:
            original=Path(tmp)/'source.mp4'
            result=Path(tmp)/'clip.mp4'
            fixture(original)
            before=original.read_bytes()
            raw,t=get_frame(original,1.)
            image,pts=get_frame(original,1.,turn=90)
            self.assertEqual(pts,t)
            self.assertEqual(image.size,(360,640))
            self.assertEqual(image.getpixel((120,160)),raw.getpixel((160,239)))
            convert(dict(path=original,turn=90,out=str(result),start=1.,end=2.),lambda *a,**k:None)
            info=probe(result)
            self.assertEqual((info["width"],info["height"]),(360,640))
            self.assertEqual(before,original.read_bytes())

    def test_journal_truncated_tail(self):
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/"progress"
            path.write_bytes(b'[0,0,[]]\n[2,0.2,[]]\n[4,0.4,')
            observations=[]
            self.assertEqual(checkpoint(path,lambda t,d: observations.append(t)),(.2,2))
            self.assertEqual(observations,[0,.2])
            self.assertTrue(path.read_bytes().endswith(b'\n'))
            with path.open('ab') as out:
                out.write(b'[3,0.1,[]]\n')
            with self.assertRaises(MediaError):
                checkpoint(path,lambda t,d:None)

    def test_variable_frame_timing_and_clip(self):
        with TemporaryDirectory() as tmp:
            src=Path(tmp)/'测试 录像.mp4'
            dst=src.parent/'video.mp4'
            fixture(src,irregular=True)
            raw=src.read_bytes()
            self.assertEqual(probe(src)['frames'],60)
            self.assertAlmostEqual(get_frame(src,2.15)[1],2.123,4)
            convert(dict(path=src,out=str(dst),start=1.2,end=3.2),lambda *args,**kwargs:None)
            self.assertAlmostEqual(probe(dst)['duration'],2,delta=.06)
            self.assertEqual(probe(dst)['frames'],20)
            self.assertEqual(src.read_bytes(),raw)
            with self.assertRaises(MediaError):
                convert(dict(path=src,out=str(src)),lambda *a,**k:None)


if __name__=='__main__':
    unittest.main()
