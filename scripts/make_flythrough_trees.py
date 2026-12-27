"""Render the silent 12s hero reel on CPU. Requires NumPy, OpenCV and ffmpeg."""
from pathlib import Path
import subprocess
import tempfile

import cv2 as cv
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
VIDEO = ROOT / "assets" / "video"
FPS, W, H = 30, 1280, 720
PEAKS = {93: "3.10", 201: "6.70", 210: "7.00", 221: "7.35"}
Y, X = np.mgrid[:H, :W].astype(np.float32)
X /= W
Y /= H
R = np.hypot(X - .5, (Y - .5) * .69)
cv.ocl.setUseOpenCL(False)
cv.setNumThreads(4)


def ramp(x, lo, hi):
    return np.clip((x - lo) / (hi - lo), 0., 1.)


def smooth(x, lo, hi):
    u = ramp(x, lo, hi)
    return u * u * (3 - 2 * u)


class Shot:
    """Read a retimed clip sequentially; keep only the current frame."""
    def __init__(self, name, start, end):
        self.path = VIDEO / f"{name}.mp4"
        self.cap = cv.VideoCapture(str(self.path))
        self.count = int(self.cap.get(cv.CAP_PROP_FRAME_COUNT))
        if not self.count:
            raise RuntimeError(f"Cannot open {self.path}")
        self.start, self.end, self.index = start, end, -1

    def read(self, t):
        index = round(float(ramp(t, self.start, self.end)) * (self.count - 1))
        while self.index < index:
            ok, self.image = self.cap.read()
            if not ok:
                raise RuntimeError(f"Decode failed: {self.path} frame {index}")
            self.index += 1
        return self.image


def push(image, scale, focus, shutter=0):
    """Integrate a radial shutter along rays converging on the camera target."""
    h, w = image.shape[:2]
    fx, fy = focus
    samples = 1 if shutter < .003 else 20
    if samples > 1:
        total = np.zeros((H, W, 3), np.float32)
    for k in range(samples):
        s = scale * np.exp(-shutter * k / samples)
        matrix = np.array([[w / (W*s), 0, w*fx*(1-1/s)],
                           [0, h / (H*s), h*fy*(1-1/s)]])
        sample = cv.warpAffine(image, matrix, (W, H), flags=cv.INTER_LINEAR | cv.WARP_INVERSE_MAP,
                               borderMode=cv.BORDER_REFLECT_101)
        if samples == 1:
            return sample
        cv.accumulate(sample, total)
    return cv.convertScaleAbs(total, alpha=1 / samples)


def composite(front, back, mask):
    # The two shots meet only in the narrow antialiased rim of the aperture.
    return np.clip(front + (back.astype(np.float32) - front) * mask[..., None], 0, 255).astype('uint8')


def punch(front, back, phase):
    radius = smooth(phase, 0, 1) * .74 - .05
    return composite(front, back, smooth(radius - R, -.042, .042))


def portal(forest, river, t):
    # The clearing is just above the path. Track it as the forward dolly accelerates.
    u = float(ramp(t, 6.20, 7.80))
    travel = float(smooth(u, 0, 1))
    scale = 1.18 * (4.6 / 1.18) ** (travel ** 1.65)
    velocity = np.sin(np.pi * travel)
    focus = (.493, .52)
    sharp = push(forest, scale, focus)
    luma = cv.cvtColor(sharp, cv.COLOR_BGR2GRAY).astype(np.float32) / 255
    light = cv.GaussianBlur(luma, (0, 0), 5, sigmaY=12)
    # Long dark vertical structures are foreground occluders. Keep these solid
    # after the lit gaps have opened, then push them off the sides of the frame.
    vertical = cv.GaussianBlur(luma, (0, 0), 2, sigmaY=45)
    trunk = 1 - smooth(.65 * vertical + .35 * luma, .065, .18)
    # Project the dark cores vertically so a limb cannot turn into a floating
    # patch of shadow in the water as the portal crosses the forest floor.
    cores = 1 - smooth(vertical[410:530].mean(axis=0), .075, .17)
    cores *= smooth(np.abs(X[0]-.5), .08 + .15*travel, .18 + .16*travel)
    trunk = np.maximum(cores[None, :], trunk * (1 - smooth(t, 6.74, 6.99)))
    reach = np.hypot((X - .495) * .94, (Y - .49) * .53)
    opening = .83 * travel - .13 + .40 * (light - .29)
    depth = opening - reach - trunk * (.48 * (1 - smooth(t, 7.30, 7.64)))
    width = .42 + .58 * smooth(t, 6.77, 7.52)
    depth = np.minimum(depth, width*.46 - np.abs(X-.5) + .35*smooth(t,7.35,7.62))
    mask = smooth(depth, -.018, .018)
    mask = np.maximum(mask, smooth(t, 7.57, 7.74)).astype(np.float32)
    if t < 6.43:
        mask *= smooth(t, 6.20, 6.43)
    trees = push(forest, scale, focus, .29 * velocity)
    trees = cv.convertScaleAbs(trees, alpha=1 - .39*velocity)
    # Expand the river's perspective with the gap, keeping both banks in view.
    rh, rw = river.shape[:2]
    water = cv.remap(river, ((X-.5)/width+.5).astype('f')*rw, Y*rh, cv.INTER_LINEAR,
                     borderMode=cv.BORDER_REPLICATE)
    water = cv.convertScaleAbs(water, alpha=1+.24*velocity, beta=10*velocity)
    # Blur the matte along the same rays, without washing out the entire forest.
    matte = push(cv.cvtColor((mask*255).astype('uint8'), cv.COLOR_GRAY2BGR),
                 1., focus, .115*velocity)[:, :, 0].astype('f') / 255
    return composite(trees, water, matte)


def render():
    village = Shot("village-sunrise", 0, 3.38)
    forest = Shot("forest-climb", 3.12, 7.8)
    river = Shot("river-bend", 6.2, 11.67)
    first = push(village.read(0), 1, (.52,.61))
    for i in range(360):
        t = i / FPS
        if t < 3.38:
            dive = float(ramp(t, 2.55, 3.25))
            scale = 1 + .08*min(1,t/2.55) + 1.87*dive**2.5
            frame = push(village.read(t), scale, (.53,.62), .53*dive**3)
        if 3.12 <= t < 6.2:
            blur = 1 - smooth(t, 3.25, 3.95)
            s = 1. + .06*smooth(t, 3.12, 3.95) + .12*ramp(t, 3.95, 6.2)
            trees = push(forest.read(t), s, (.49,.54), .39*blur)
            frame = punch(frame, trees, (t-3.12)/.26) if t < 3.38 else trees
        elif 6.2 <= t < 7.8:
            frame = portal(forest.read(t), river.read(t), t)
        elif t >= 7.8:
            dive = float(ramp(t, 10.9, 11.52))
            if t < 11.67:
                frame = push(river.read(t), 1+2.85*dive**2.5, (.49,.59), .58*dive**3)
            if t >= 11.37:
                settle = 1 - smooth(t,11.52,359/FPS)
                home = push(first, 1+.17*settle, (.5,.5), .46*settle)
                frame = punch(frame, home, (t-11.37)/.30) if t < 11.67 else home
        yield frame
    for clip in [village, forest, river]:
        clip.cap.release()


def main():
    with tempfile.TemporaryDirectory(dir=VIDEO) as folder:
        path = Path(folder) / "hero-montage.mp4"
        command = ["ffmpeg", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
                   "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-an", "-c:v", "libx264",
                   "-threads", "4", "-preset", "fast", "-crf", "19", "-profile:v", "main",
                   "-level:v", "4.0", "-g", "15", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path)]
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            for frame in render():
                encoder.stdin.write(frame.tobytes())
        if encoder.returncode:
            raise RuntimeError(f"ffmpeg exited with {encoder.returncode}")
        path.replace(VIDEO / path.name)
    output = ROOT / "verification" / "flythrough"
    output.mkdir(exist_ok=True, parents=True)
    result = cv.VideoCapture(str(VIDEO / "hero-montage.mp4"))
    for index, label in PEAKS.items():
        result.set(cv.CAP_PROP_POS_FRAMES, index)
        ok, frame = result.read()
        if not ok or not cv.imwrite(str(output / f"{label}s.png"), frame):
            raise RuntimeError(f"Failed to extract frame {index}")
    result.release()


if __name__ == "__main__":
    main()
